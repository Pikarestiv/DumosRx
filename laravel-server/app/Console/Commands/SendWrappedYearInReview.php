<?php

namespace App\Console\Commands;

use App\Mail\WrappedYearMail;
use App\Models\Store;
use App\Models\User;
use App\Services\Wrapped\WrappedRecipients;
use App\Services\Wrapped\WrappedStatsService;
use App\Support\CurrencyTotals;
use Illuminate\Console\Command;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;
use Throwable;

class SendWrappedYearInReview extends Command
{
    protected $signature = 'wrapped:send
        {--store=* : Only these store ids}
        {--user=* : Only these owner user ids}
        {--to= : Test mode: deliver only to this address}
        {--bcc= : Blind copy every real send to this address (default: config dumos.wrapped.bcc)}
        {--dry-run : Send nothing, print what would happen}
        {--all : Required to mail every qualifying owner}';

    protected $description = 'Emails store owners their DumosRx year in review.';

    /** @var array<int, array<int, string>> */
    private array $rows = [];

    /** @var array{sent: int, skipped: int, failed: int} */
    private array $counts = ['sent' => 0, 'skipped' => 0, 'failed' => 0];

    public function handle(WrappedStatsService $stats, WrappedRecipients $recipients): int
    {
        $this->rows = [];
        $this->counts = ['sent' => 0, 'skipped' => 0, 'failed' => 0];
        $storeIds = array_values(array_filter((array) $this->option('store')));
        $userIds = array_values(array_filter((array) $this->option('user')));
        $to = $this->option('to');
        $bcc = $this->option('bcc') ?: (config('dumos.wrapped.bcc') ?: null);
        $filtered = $storeIds !== [] || $userIds !== [];

        if ($error = $this->refusal($filtered, $to, $bcc)) {
            $this->error($error);

            return self::FAILURE;
        }

        $recipients->each($storeIds, $userIds, function (User $owner, Collection $stores) use ($stats, $recipients, $to, $bcc) {
            $this->handleOwner($owner, $stores, $stats, $recipients, $to, $bcc);
        });

        if ($filtered && $this->rows === []) {
            $filters = collect($storeIds)->map(fn ($id) => "--store={$id}")
                ->merge(collect($userIds)->map(fn ($id) => "--user={$id}"))
                ->implode(' ');
            $this->error("No owner matched {$filters}. Check the ids; nothing was sent.");

            return self::FAILURE;
        }

        if ($this->option('dry-run')) {
            $this->table(['Owner', 'Stores', 'Qualifies', 'Sales', 'Revenue', 'Skip reason'], $this->rows);
            $this->info('Dry run: nothing was sent.');
        }

        $sentLabel = $this->option('dry-run') ? 'Would send' : 'Sent';
        $this->info("{$sentLabel}: {$this->counts['sent']}, skipped: {$this->counts['skipped']}, failed: {$this->counts['failed']}.");
        if ($this->counts['failed'] > 0) {
            $this->warn('Re-run the same command to retry the failed owners; owners already mailed are skipped.');
        }

        return $this->counts['failed'] > 0 ? self::FAILURE : self::SUCCESS;
    }

    private function refusal(bool $filtered, ?string $to, ?string $bcc): ?string
    {
        if ($bcc !== null && ! filter_var($bcc, FILTER_VALIDATE_EMAIL)) {
            return "--bcc must be a valid email address, got \"{$bcc}\" (from --bcc or WRAPPED_BCC).";
        }

        if ($to !== null) {
            if (! filter_var($to, FILTER_VALIDATE_EMAIL)) {
                return "--to must be a valid email address, got \"{$to}\".";
            }
            if (! $filtered || $this->option('all')) {
                return '--to needs at least one --store or --user and cannot be combined with --all.';
            }
        }

        if (! $filtered && ! $this->option('all')) {
            return 'Refusing to send to everyone: pass --all to mail every qualifying owner, or narrow it with --store=ID or --user=ID.';
        }

        return null;
    }

    /**
     * @param  Collection<int, Store>  $stores
     */
    private function handleOwner(User $owner, Collection $stores, WrappedStatsService $stats, WrappedRecipients $recipients, ?string $to, ?string $bcc): void
    {
        $processed = array_sum($this->counts);
        if ($processed > 0 && $processed % 25 === 0) {
            $this->line("Processed {$processed} owners...");
        }

        [$demo, $real] = $stores->partition(fn (Store $store) => $store->is_demo);
        foreach ($demo as $store) {
            $this->warn("Skipping demo store {$store->name} ({$store->id}): demo stores are left out of the year in review.");
        }

        $reason = $to === null ? $recipients->ownerSkipReason($owner) : null;
        if ($reason === null && $real->isEmpty()) {
            $reason = 'demo store only';
        }
        $summary = $reason === null ? $stats->forOwner($owner, $real->values(), WrappedStatsService::YEAR) : null;
        if ($summary === null || $summary['stores'] === []) {
            $reason ??= 'no completed sales in '.WrappedStatsService::YEAR;
        }

        $this->rows[] = [
            "{$owner->first_name} {$owner->last_name} <{$owner->email}>",
            $stores->map(fn (Store $store) => $store->name.($store->is_demo ? ' (demo)' : ''))->implode(', '),
            $reason === null ? 'yes' : 'no',
            $summary ? number_format($summary['sales']) : '-',
            $summary && $summary['revenue'] ? collect($summary['revenue'])->map(fn ($amount, $currency) => CurrencyTotals::format($currency, $amount))->implode(', ') : '-',
            $reason ?? '',
        ];

        if ($reason !== null) {
            $this->counts['skipped']++;

            return;
        }

        if ($this->option('dry-run')) {
            $this->counts['sent']++;

            return;
        }

        $address = $to ?? $owner->email;
        try {
            $pending = Mail::to($address);
            if ($to === null && $bcc !== null) {
                $pending->bcc($bcc);
            }
            $pending->send(new WrappedYearMail($owner, $summary, WrappedStatsService::YEAR, $to !== null));
            $this->counts['sent']++;
            $this->info("Sent to {$address} for {$owner->email}.");
        } catch (Throwable $e) {
            $this->counts['failed']++;
            Log::error('Failed to send year-in-review email', [
                'user_id' => $owner->id,
                'email' => $address,
                'error' => $e->getMessage(),
            ]);
            $this->error("Failed to send to {$address}: {$e->getMessage()}");

            return;
        }

        if ($to === null) {
            $this->recordSent($owner, $recipients);
        }
    }

    private function recordSent(User $owner, WrappedRecipients $recipients): void
    {
        Log::info('Year-in-review email sent', ['user_id' => $owner->id, 'email' => $owner->email]);

        try {
            $recipients->markSent($owner);
        } catch (Throwable $e) {
            $this->warn("Sent to {$owner->email} but could not record it ({$e->getMessage()}); do not re-run for this owner.");
        }
    }
}
