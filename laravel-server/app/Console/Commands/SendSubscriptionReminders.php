<?php

namespace App\Console\Commands;

use App\Mail\SubscriptionExpiryReminderMail;
use App\Models\Subscription;
use App\Models\SystemConfig;
use App\Support\SubscriptionReminderCadence;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;

class SendSubscriptionReminders extends Command
{
    protected $signature = 'subscriptions:remind {--dry-run : List who would be emailed without sending}';

    protected $description = 'Email store owners whose subscription or trial is about to expire, or has just entered its grace period';

    public function handle(): int
    {
        $now = now();
        $graceDays = (int) (SystemConfig::getVal('subscription_plans', [])['grace_period_days'] ?? 1);
        $maxLead = max(array_merge(...array_values(SubscriptionReminderCadence::DAYS_BEFORE_END)));
        $dryRun = (bool) $this->option('dry-run');
        $sent = 0;

        Subscription::query()
            ->with('user')
            ->where(fn ($q) => $q->where('status', 'active')->orWhere(fn ($q) => $q->where('is_trial', true)->where('status', 'expired')))
            ->whereRaw('LOWER(plan_name) != ?', ['free'])
            ->where('end_date', '>', $now->copy()->subDays($graceDays))
            ->where('end_date', '<=', $now->copy()->addDays($maxLead + 1))
            ->whereHas('user', fn ($user) => $user->where('is_active', true)->whereNotNull('email')->where('email', '!=', '')
                ->whereHas('stores', fn ($store) => $store->where('is_demo', false)->notSuspended())
                ->whereDoesntHave('stores', fn ($store) => $store->where('is_demo', true)))
            ->chunkById(200, function ($subscriptions) use ($now, $graceDays, $dryRun, &$sent) {
                foreach ($subscriptions as $subscription) {
                    $milestone = SubscriptionReminderCadence::dueMilestone($subscription, $now, $graceDays);

                    if ($milestone === null || $this->alreadyRenewed($subscription)) {
                        continue;
                    }

                    $sent += $this->deliver($subscription, $milestone, $dryRun) ? 1 : 0;
                }
            });

        $this->info(($dryRun ? 'Dry run: would send ' : 'Sent ')."{$sent} subscription reminder(s).");

        return self::SUCCESS;
    }

    private function alreadyRenewed(Subscription $subscription): bool
    {
        return Subscription::where('user_id', $subscription->user_id)
            ->where('id', '!=', $subscription->id)
            ->whereIn('status', ['active', Subscription::SCHEDULED])
            ->where('end_date', '>', $subscription->end_date)
            ->exists();
    }

    private function deliver(Subscription $subscription, int $milestone, bool $dryRun): bool
    {
        $key = ['subscription_id' => $subscription->id, 'milestone' => $milestone, 'end_date' => $subscription->end_date];
        $owner = $subscription->user;
        $daysLeft = SubscriptionReminderCadence::daysLeft($subscription, now());

        if ($dryRun) {
            if (DB::table('subscription_reminders')->where($key)->exists()) {
                return false;
            }
            $this->line("Would email {$owner->email}: {$subscription->plan_name} ".($subscription->is_trial ? 'trial' : 'subscription')." milestone {$milestone}, days left {$daysLeft}");

            return true;
        }

        if (DB::table('subscription_reminders')->insertOrIgnore($key + ['sent_at' => now()]) === 0) {
            return false;
        }

        try {
            Mail::to($owner->email)->send(new SubscriptionExpiryReminderMail($subscription, $owner, $daysLeft));
            $this->info("Sent subscription reminder (milestone {$milestone}) to {$owner->email}");

            return true;
        } catch (\Throwable $e) {
            DB::table('subscription_reminders')->where($key)->delete();
            Log::error("Failed to send subscription reminder to {$owner->email}: ".$e->getMessage());

            return false;
        }
    }
}
