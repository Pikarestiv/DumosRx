<?php

namespace Tests\Feature;

use App\Mail\SubscriptionExpiryReminderMail;
use App\Models\Store;
use App\Models\Subscription;
use App\Models\SystemConfig;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

class SubscriptionExpiryReminderMailTest extends TestCase
{
    use RefreshDatabase;

    private const END = '2027-01-20 23:30:00';

    protected function setUp(): void
    {
        parent::setUp();

        SystemConfig::setVal('subscription_plans', ['grace_period_days' => 3]);
        config(['app.client_app_url' => 'https://client.example.test', 'app.frontend_url' => 'https://www.example.test']);
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        parent::tearDown();
    }

    private function owner(bool $withManager = false): User
    {
        $manager = $withManager ? User::create([
            'first_name' => 'Ada', 'last_name' => 'Manager', 'email' => 'am-'.uniqid().'@dumosrx.test',
            'password' => 'hashed-not-used', 'role' => 'super_admin', 'phone' => '0803 123 4567',
        ]) : null;

        $user = User::create([
            'first_name' => 'Owner', 'last_name' => 'Test', 'email' => 'owner-'.uniqid().'@dumosrx.test',
            'password' => 'hashed-not-used', 'role' => 'store_owner', 'is_active' => true,
            'account_manager_id' => $manager?->id,
        ]);
        Store::create(['user_id' => $user->id, 'name' => 'Reminder Store', 'store_slug' => 'reminder-'.uniqid(), 'device_id' => 'WEB-'.uniqid()]);

        return $user;
    }

    private function mail(string $plan, bool $trial, int $daysLeft, bool $withManager = false): SubscriptionExpiryReminderMail
    {
        Carbon::setTestNow(Carbon::parse(self::END)->startOfDay()->subDays($daysLeft)->setTime(9, 0));
        $owner = $this->owner($withManager);
        $subscription = Subscription::create([
            'user_id' => $owner->id, 'plan_name' => $plan, 'status' => 'active', 'is_trial' => $trial,
            'start_date' => Carbon::parse(self::END)->subDays($trial ? 14 : 365), 'end_date' => Carbon::parse(self::END),
            'license_key' => 'LIC-'.uniqid(),
        ]);

        return new SubscriptionExpiryReminderMail($subscription, $owner, $daysLeft);
    }

    private function text(SubscriptionExpiryReminderMail $mail): string
    {
        return preg_replace('/\s+/', ' ', html_entity_decode(strip_tags($mail->render()), ENT_QUOTES));
    }

    public function test_every_variant_renders_without_placeholders_raw_values_or_relative_links(): void
    {
        foreach (['starter', 'pro', 'enterprise'] as $plan) {
            foreach ([false, true] as $trial) {
                foreach ([30, 14, 7, 3, 2, 1, 0, -1] as $daysLeft) {
                    foreach ([false, true] as $withManager) {
                        $label = "{$plan} trial=".var_export($trial, true)." days={$daysLeft} whatsapp=".var_export($withManager, true);
                        $html = $this->mail($plan, $trial, $daysLeft, $withManager)->render();

                        $this->assertStringNotContainsString('{{', $html, $label);
                        $this->assertStringNotContainsString('}}', $html, $label);
                        $this->assertDoesNotMatchRegularExpression('/\[[A-Z]/', $html, $label);
                        $this->assertDoesNotMatchRegularExpression('/\$[A-Za-z_]/', $html, $label);
                        $this->assertDoesNotMatchRegularExpression('/\b(null|undefined|Array|UTC)\b/', $html, $label);
                        $this->assertDoesNotMatchRegularExpression('/@(if|else|elseif|endif|foreach|endforeach|php|endphp|section|endsection|extends|yield|include)\b/', $html, $label);
                        $this->assertDoesNotMatchRegularExpression('/\d{2}:\d{2}/', strip_tags($html), $label);

                        preg_match_all('/(?:href|src)="([^"]*)"/', $html, $urls);
                        $this->assertNotEmpty($urls[1], $label);
                        foreach ($urls[1] as $url) {
                            $this->assertMatchesRegularExpression('#^https://[^\s/]+\.[^\s]+$#', $url, $label);
                        }
                        $this->assertSame($withManager, str_contains($html, 'https://wa.me/2348031234567'), $label);
                    }
                }
            }
        }
    }

    public function test_dates_are_the_utc_calendar_day_so_they_agree_with_the_subject(): void
    {
        $mail = $this->mail('pro', false, 1);

        $mail->assertHasSubject('Your DumosRx Pro subscription expires tomorrow');
        $this->assertStringContainsString('expires tomorrow, 20/01/2027.', $this->text($mail));
        $this->assertStringNotContainsString('21/01/2027', $this->text($mail));
    }

    public function test_grace_notice_names_the_grace_end_and_drops_the_future_tense_warning(): void
    {
        $mail = $this->mail('pro', false, -1);
        $text = $this->text($mail);

        $mail->assertHasSubject('Your DumosRx Pro subscription has expired');
        $this->assertStringContainsString('expired on 20/01/2027', $text);
        $this->assertStringContainsString('Pro features keep working until 23/01/2027. After that, your account moves to the Free plan.', $text);
        $this->assertStringNotContainsString('If it is not renewed', $text);
        $this->assertStringNotContainsString('grace period', $text);
        $this->assertStringContainsString('Cloud sync stops', $text);
    }

    public static function plans(): array
    {
        return [
            'starter' => ['starter', 'Starter', false],
            'pro' => ['pro', 'Pro', true],
            'enterprise' => ['enterprise', 'Enterprise', true],
        ];
    }

    #[DataProvider('plans')]
    public function test_the_list_of_what_stops_matches_the_plan(string $plan, string $planName, bool $hasStorefront): void
    {
        $text = $this->text($this->mail($plan, true, 3));

        $this->assertStringContainsString('If you do not choose a paid plan, your account moves to the Free plan after a short grace period. On the Free plan:', $text);
        $this->assertStringContainsString('Cloud sync stops', $text);
        $this->assertStringContainsString('Only one staff account stays active', $text);
        $this->assertStringContainsString('Procurement and Expenses', $text);
        $this->assertSame($hasStorefront, str_contains($text, 'Your online store, if you have one, is switched off.'));
        $this->assertSame($hasStorefront, str_contains($text, 'AI assistant'));
        $this->assertStringNotContainsString('stop applying', $text);
        $this->assertStringContainsString("{$planName} trial ends in 3 days, on 20/01/2027", $text);
    }

    public function test_an_unmapped_plan_falls_back_to_the_general_sentence(): void
    {
        $text = $this->text($this->mail('local', false, 3));

        $this->assertStringContainsString('Features and limits that are not part of the Free plan stop working.', $text);
        $this->assertStringNotContainsString('Cloud sync stops', $text);
    }
}
