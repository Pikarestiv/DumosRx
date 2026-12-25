<?php

namespace Tests\Feature;

use App\Mail\SubscriptionExpiryReminderMail;
use App\Models\Store;
use App\Models\Subscription;
use App\Models\SystemConfig;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Mail;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

class SendSubscriptionRemindersCommandTest extends TestCase
{
    use RefreshDatabase;

    private const GRACE_DAYS = 3;

    private const END = '2027-01-20 14:30:00';

    protected function setUp(): void
    {
        parent::setUp();

        SystemConfig::setVal('subscription_plans', ['grace_period_days' => self::GRACE_DAYS]);
        config(['app.client_app_url' => 'https://client.example.test', 'app.frontend_url' => 'https://www.example.test']);
        Carbon::setTestNow('2026-12-09 08:00:00');
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        parent::tearDown();
    }

    private function owner(array $storeAttributes = [], array $userAttributes = []): User
    {
        $user = User::create(array_merge([
            'first_name' => 'Owner', 'last_name' => 'Test',
            'email' => 'owner-'.uniqid().'@dumosrx.test', 'password' => 'hashed-not-used',
            'role' => 'store_owner', 'is_active' => true,
        ], $userAttributes));

        Store::create(array_merge([
            'user_id' => $user->id, 'name' => 'Reminder Store', 'store_slug' => 'reminder-'.uniqid(),
            'device_id' => 'WEB-'.uniqid(),
        ], $storeAttributes));

        return $user;
    }

    private function subscribe(User $user, int $termDays, bool $trial = false, array $attributes = []): Subscription
    {
        $end = Carbon::parse(self::END);

        return Subscription::create(array_merge([
            'user_id' => $user->id,
            'plan_name' => 'pro',
            'status' => 'active',
            'is_trial' => $trial,
            'start_date' => $end->copy()->subDays($termDays),
            'end_date' => $end,
            'license_key' => 'LIC-'.uniqid(),
        ], $attributes));
    }

    private function travelToDaysBefore(int $days): void
    {
        Carbon::setTestNow(Carbon::parse(self::END)->startOfDay()->subDays($days)->setTime(8, 0));
    }

    private function sentDaysLeft(): array
    {
        return Mail::sent(SubscriptionExpiryReminderMail::class)
            ->map(fn (SubscriptionExpiryReminderMail $mail) => $mail->daysLeft)
            ->all();
    }

    public static function cadences(): array
    {
        return [
            'yearly paid' => [365, false, [30, 14, 7, 3, 2, 1, -1]],
            'monthly paid' => [30, false, [7, 3, 2, 1, -1]],
            'thirty-day trial' => [30, true, [7, 3, 2, 1, -1]],
            'seven-day trial' => [7, true, [3, 2, 1, -1]],
            'fourteen-day trial' => [14, true, [3, 2, 1, -1]],
        ];
    }

    #[DataProvider('cadences')]
    public function test_daily_runs_send_each_milestone_once_and_the_single_expired_notice(int $termDays, bool $trial, array $expected): void
    {
        Mail::fake();
        $this->subscribe($this->owner(), $termDays, $trial);

        for ($daysBefore = 40; $daysBefore >= -(self::GRACE_DAYS + 3); $daysBefore--) {
            $this->travelToDaysBefore($daysBefore);
            $this->artisan('subscriptions:remind')->assertSuccessful();
            $this->artisan('subscriptions:remind')->assertSuccessful();
        }

        $this->assertSame($expected, $this->sentDaysLeft());
    }

    public function test_a_missed_week_sends_only_the_latest_milestone_not_a_burst(): void
    {
        Mail::fake();
        $this->subscribe($this->owner(), 365);

        $this->travelToDaysBefore(2);
        $this->artisan('subscriptions:remind')->assertSuccessful();

        Mail::assertSent(SubscriptionExpiryReminderMail::class, 1);
        $this->assertSame([2], $this->sentDaysLeft());
        $this->assertSame([2], DB::table('subscription_reminders')->pluck('milestone')->all());
    }

    public function test_extending_the_end_date_re_arms_the_reminders(): void
    {
        Mail::fake();
        $sub = $this->subscribe($this->owner(), 30);

        $this->travelToDaysBefore(3);
        $this->artisan('subscriptions:remind')->assertSuccessful();

        $sub->update(['end_date' => Carbon::parse(self::END)->addDays(30)]);
        $this->travelToDaysBefore(3 - 30);
        $this->artisan('subscriptions:remind')->assertSuccessful();

        $this->assertSame([3, 3], $this->sentDaysLeft());
    }

    public function test_a_renewed_subscription_stops_the_old_rows_reminders(): void
    {
        Mail::fake();
        $owner = $this->owner();
        $this->subscribe($owner, 30);
        $this->subscribe($owner, 30, false, ['start_date' => now(), 'end_date' => Carbon::parse(self::END)->addMonth()]);

        $this->travelToDaysBefore(3);
        $this->artisan('subscriptions:remind')->assertSuccessful();
        $this->travelToDaysBefore(-1);
        $this->artisan('subscriptions:remind')->assertSuccessful();

        Mail::assertNothingSent();
    }

    public function test_a_plan_scheduled_after_the_trial_stops_the_trials_reminders(): void
    {
        Mail::fake();
        $owner = $this->owner();
        $this->subscribe($owner, 14, true);
        $this->subscribe($owner, 30, false, [
            'status' => Subscription::SCHEDULED,
            'start_date' => Carbon::parse(self::END),
            'end_date' => Carbon::parse(self::END)->addMonth(),
        ]);

        $this->travelToDaysBefore(3);
        $this->artisan('subscriptions:remind')->assertSuccessful();

        Mail::assertNothingSent();
    }

    public static function skippedAccounts(): array
    {
        return [
            'free plan' => [['plan_name' => 'Free'], [], []],
            'cancelled' => [['status' => 'cancelled'], [], []],
            'suspended store' => [[], ['status' => 'suspended'], []],
            'demo store' => [[], ['is_demo' => true], []],
            'deactivated owner' => [[], [], ['is_active' => false]],
            'owner without email' => [[], [], ['email' => '']],
        ];
    }

    #[DataProvider('skippedAccounts')]
    public function test_ineligible_accounts_are_never_emailed(array $subscription, array $store, array $user): void
    {
        Mail::fake();
        $this->subscribe($this->owner($store, $user), 30, false, $subscription);

        $this->travelToDaysBefore(1);
        $this->artisan('subscriptions:remind')->assertSuccessful();

        Mail::assertNothingSent();
    }

    public function test_a_deleted_owner_is_never_emailed(): void
    {
        Mail::fake();
        $owner = $this->owner();
        $this->subscribe($owner, 30);
        $owner->delete();

        $this->travelToDaysBefore(1);
        $this->artisan('subscriptions:remind')->assertSuccessful();

        Mail::assertNothingSent();
    }

    public function test_nothing_is_sent_once_the_grace_window_has_ended(): void
    {
        Mail::fake();
        $this->subscribe($this->owner(), 30);

        $this->travelToDaysBefore(-(self::GRACE_DAYS + 1));
        $this->artisan('subscriptions:remind')->assertSuccessful();

        Mail::assertNothingSent();
    }

    public function test_one_failing_recipient_does_not_stop_the_others(): void
    {
        $this->subscribe($this->owner([], ['email' => 'not an address']), 30);
        $good = $this->owner();
        $this->subscribe($good, 30);

        $this->travelToDaysBefore(3);
        $this->artisan('subscriptions:remind')->assertSuccessful();

        $messages = app('mailer')->getSymfonyTransport()->messages();
        $this->assertCount(1, $messages);
        $this->assertSame($good->email, $messages[0]->getEnvelope()->getRecipients()[0]->getAddress());
        $this->assertSame(1, DB::table('subscription_reminders')->count());
    }

    public function test_dry_run_lists_recipients_without_sending_or_recording(): void
    {
        Mail::fake();
        $owner = $this->owner();
        $this->subscribe($owner, 30);

        $this->travelToDaysBefore(3);
        $this->artisan('subscriptions:remind --dry-run')
            ->expectsOutputToContain($owner->email)
            ->assertSuccessful();

        Mail::assertNothingSent();
        $this->assertSame(0, DB::table('subscription_reminders')->count());
    }

    public function test_paid_email_names_plan_date_and_configured_links(): void
    {
        $manager = User::create([
            'first_name' => 'Ada', 'last_name' => 'Manager', 'email' => 'am-'.uniqid().'@dumosrx.test',
            'password' => 'hashed-not-used', 'role' => 'super_admin', 'phone' => '0803 123 4567',
        ]);
        $owner = $this->owner([], ['account_manager_id' => $manager->id]);
        $this->travelToDaysBefore(1);

        $mail = new SubscriptionExpiryReminderMail($this->subscribe($owner, 30), $owner, 1);

        $mail->assertHasSubject('Your DumosRx Pro subscription expires tomorrow');
        $mail->assertSeeInHtml('20/01/2027');
        $mail->assertDontSeeInHtml('14:30');
        $mail->assertSeeInHtml('https://client.example.test/settings/billing', false);
        $mail->assertSeeInHtml('https://www.example.test/#pricing', false);
        $mail->assertSeeInHtml('https://wa.me/2348031234567', false);
        $mail->assertSeeInHtml('WhatsApp');
        $mail->assertDontSeeInHtml('trial');
        $mail->assertDontSeeInHtml('app.dumosrx.com');
    }

    public function test_whatsapp_line_is_omitted_without_an_account_manager_phone(): void
    {
        $owner = $this->owner();
        $this->travelToDaysBefore(2);

        $mail = new SubscriptionExpiryReminderMail($this->subscribe($owner, 7, true), $owner, 2);

        $mail->assertHasSubject('Your DumosRx Pro trial ends in 2 days');
        $mail->assertSeeInHtml('trial');
        $mail->assertDontSeeInHtml('WhatsApp');
    }

    public function test_expired_notice_mentions_the_grace_period(): void
    {
        $owner = $this->owner();
        $this->travelToDaysBefore(-1);

        $mail = new SubscriptionExpiryReminderMail($this->subscribe($owner, 30), $owner, -1);

        $mail->assertHasSubject('Your DumosRx Pro subscription has expired');
        $mail->assertSeeInHtml('23/01/2027');
        $mail->assertDontSeeInHtml('UTC');
    }

    public function test_a_trial_already_expired_by_the_nightly_job_still_gets_its_ended_notice(): void
    {
        Mail::fake();
        $this->subscribe($this->owner(), 14, true, ['status' => 'expired']);
        Carbon::setTestNow(Carbon::parse(self::END)->addHours(18));

        $this->artisan('subscriptions:remind')->assertSuccessful();

        $mail = Mail::sent(SubscriptionExpiryReminderMail::class)->first();
        $this->assertNotNull($mail);
        $text = $mail->render();
        $this->assertStringContainsString('now on the Free plan', $text);
        $this->assertStringNotContainsString('grace', $text);
    }
}
