<?php

namespace App\Mail;

use App\Http\Controllers\Api\AccountManagerController;
use App\Models\Subscription;
use App\Models\SystemConfig;
use App\Models\User;
use Illuminate\Bus\Queueable;
use Illuminate\Mail\Mailable;
use Illuminate\Mail\Mailables\Content;
use Illuminate\Mail\Mailables\Envelope;
use Illuminate\Queue\SerializesModels;

class SubscriptionExpiryReminderMail extends Mailable
{
    use Queueable, SerializesModels;

    private const CLOUD_SYNC = 'Cloud sync stops, so your data is no longer backed up online or shared between your devices.';

    private const STAFF = 'Only one staff account stays active. If you have more, the newer ones are switched off.';

    private const BACK_OFFICE = 'The Procurement and Expenses pages are locked.';

    private const STOREFRONT = 'Your online store, if you have one, is switched off.';

    private const PREMIUM_TOOLS = 'Advanced reports, the loyalty programme and the AI assistant are locked.';

    private const DAILY_SUMMARY = 'The end-of-day summary email stops.';

    public const LOST_ON_FREE = [
        'starter' => [self::CLOUD_SYNC, self::STAFF, self::BACK_OFFICE],
        'pro' => [self::CLOUD_SYNC, self::STAFF, self::STOREFRONT, self::BACK_OFFICE, self::PREMIUM_TOOLS, self::DAILY_SUMMARY],
        'enterprise' => [self::CLOUD_SYNC, self::STAFF, self::STOREFRONT, self::BACK_OFFICE, self::PREMIUM_TOOLS, self::DAILY_SUMMARY],
    ];

    public string $planName;

    public string $product;

    public bool $isTrial;

    public bool $expired;

    public string $expiresAt;

    public string $graceEndsAt;

    public string $billingUrl;

    public string $pricingUrl;

    public ?string $whatsappUrl;

    /** @var array<int, string> */
    public array $lostOnFree;

    public function __construct(public Subscription $subscription, public User $owner, public int $daysLeft)
    {
        $graceDays = (int) (SystemConfig::getVal('subscription_plans', [])['grace_period_days'] ?? 1);
        $end = $subscription->end_date->copy()->utc();

        $this->planName = ucfirst($subscription->plan_name);
        $this->isTrial = (bool) $subscription->is_trial;
        $this->product = $this->isTrial ? 'trial' : 'subscription';
        $this->expired = $end->lte(now());
        $this->expiresAt = $end->format('d/m/Y');
        $this->graceEndsAt = $this->isTrial ? $this->expiresAt : $end->copy()->addDays($graceDays)->format('d/m/Y');
        $this->billingUrl = rtrim((string) config('app.client_app_url'), '/').'/settings/billing';
        $this->pricingUrl = rtrim((string) config('app.frontend_url'), '/').'/#pricing';
        $this->whatsappUrl = self::whatsappLink(AccountManagerController::resolveFor($owner)?->phone);
        $this->lostOnFree = self::LOST_ON_FREE[strtolower((string) $subscription->plan_name)] ?? [];
    }

    public function envelope(): Envelope
    {
        $prefix = "Your DumosRx {$this->planName} {$this->product}";
        $verb = $this->isTrial ? 'ends' : 'expires';

        return new Envelope(subject: match (true) {
            $this->expired => $prefix.($this->isTrial ? ' has ended' : ' has expired'),
            $this->daysLeft <= 0 => "{$prefix} {$verb} today",
            $this->daysLeft === 1 => "{$prefix} {$verb} tomorrow",
            default => "{$prefix} {$verb} in {$this->daysLeft} days",
        });
    }

    public function content(): Content
    {
        return new Content(view: 'emails.subscription.expiry_reminder');
    }

    private static function whatsappLink(?string $phone): ?string
    {
        $digits = preg_replace('/\D/', '', (string) $phone);

        if ($digits === '') {
            return null;
        }

        return config('dumos.whatsapp_chat_base_url').(str_starts_with($digits, '0') ? '234'.substr($digits, 1) : $digits);
    }
}
