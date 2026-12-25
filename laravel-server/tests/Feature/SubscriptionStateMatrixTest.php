<?php

namespace Tests\Feature;

use App\Mail\SubscriptionExpiryReminderMail;
use App\Models\Store;
use App\Models\Subscription;
use App\Models\SystemConfig;
use App\Models\User;
use App\Services\Admin\AdminStoreDetailService;
use App\Services\Admin\AdminSubscriptionLifecycleService;
use App\Services\SubscriptionService;
use App\Services\Sync\SyncGate;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Mail;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

class SubscriptionStateMatrixTest extends TestCase
{
    use RefreshDatabase;

    private const NOW = '2027-03-10 09:00:00';

    private const WINDOW_DAYS = 7;

    protected function setUp(): void
    {
        parent::setUp();

        Carbon::setTestNow(self::NOW);
        SystemConfig::setVal('subscription_plans', [
            'grace_period_days' => 1,
            'tiers' => [
                'pro' => ['features' => ['cloud_sync' => true], 'limits' => ['stores' => -1, 'staff' => -1, 'sync_interval' => 0]],
                'free' => ['features' => ['cloud_sync' => false], 'limits' => ['stores' => -1, 'staff' => -1, 'sync_interval' => 0]],
            ],
        ]);
        config(['app.client_app_url' => 'https://client.example.test', 'app.frontend_url' => 'https://www.example.test']);
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        parent::tearDown();
    }

    public static function states(): array
    {
        $row = fn (int $startDays, int $endHours, bool $trial = false, string $status = 'active', int $createdDays = 0) => compact('startDays', 'endHours', 'trial', 'status', 'createdDays');

        return [
            'live paid' => [[$row(-25, 5 * 24)], 0, 'pro', 'active', 'active', ['expiring'], true],
            'live trial' => [[$row(-5, 2 * 24, true)], 0, 'pro', 'trialing', 'active', ['trials'], true],
            'paid inside grace' => [[$row(-30, -12)], 0, 'pro', 'in_grace', 'active', ['expiring'], true],
            'paid past grace' => [[$row(-33, -3 * 24)], null, 'free', 'lapsed', 'expired', ['lapsed'], false],
            'ended trial' => [[$row(-7, -12, true)], null, 'free', 'lapsed', 'expired', ['lapsed'], true],
            'never subscribed' => [[], null, 'free', 'none', null, [], false],
            'expired row plus current row' => [
                [$row(-70, -40 * 24, false, 'expired', -70), $row(-10, 20 * 24, false, 'active', -10)],
                1, 'pro', 'active', 'active', [], false,
            ],
            'live trial with a plan queued behind it' => [
                [$row(-5, 2 * 24, true, 'active', -5), $row(2, 32 * 24, false, 'scheduled', -1)],
                0, 'pro', 'trialing', 'active', [], false,
            ],
            'queued plan past its start before the flip' => [
                [$row(-7, -24, true, 'active', -7), $row(-1, 29 * 24, false, 'scheduled', -3)],
                1, 'pro', 'active', 'active', [], false,
            ],
        ];
    }

    #[DataProvider('states')]
    public function test_every_surface_agrees_on_the_owner_state(
        array $rows,
        ?int $governing,
        string $plan,
        string $state,
        ?string $adminStatus,
        array $buckets,
        bool $reminds,
    ): void {
        Mail::fake();
        [$owner, $store] = $this->owner();
        $created = array_map(fn (array $row) => $this->subscribe($owner, $row), $rows);
        $subscriptions = app(SubscriptionService::class);
        $paidPlan = $plan !== 'free';

        $this->assertSame($governing === null ? null : $created[$governing]->id, $subscriptions->resolveEffectiveSubscription($owner)?->id);
        $this->assertSame($plan, $subscriptions->resolveEffectivePlan($owner));
        $this->assertSame($state, $subscriptions->subscriptionState($owner));
        $this->assertSame($paidPlan, $subscriptions->hasFeature($owner, 'cloud_sync'));
        $this->assertSame($paidPlan, $this->syncAllowed($owner));
        $this->assertSame($adminStatus, app(AdminStoreDetailService::class)->getStoreDetail($store->id)['subscription']['status'] ?? null);
        $this->assertEqualsCanonicalizing($buckets, $this->bucketsContaining($owner));

        $this->artisan('subscriptions:remind')->assertSuccessful();
        $this->assertSame($reminds, Mail::sent(SubscriptionExpiryReminderMail::class)->isNotEmpty());
    }

    private function owner(): array
    {
        $owner = User::create([
            'first_name' => 'Owner', 'last_name' => 'Matrix',
            'email' => 'matrix-'.uniqid().'@dumosrx.test', 'password' => 'hashed-not-used',
            'role' => 'store_owner', 'is_active' => true,
        ]);
        $store = Store::create([
            'user_id' => $owner->id, 'name' => 'Matrix Store', 'store_slug' => 'matrix-'.uniqid(),
            'device_id' => 'WEB-'.uniqid(), 'last_sync_at' => now()->subDay(),
        ]);

        return [$owner, $store];
    }

    private function subscribe(User $owner, array $row): Subscription
    {
        $subscription = Subscription::create([
            'user_id' => $owner->id,
            'plan_name' => 'pro',
            'status' => $row['status'],
            'is_trial' => $row['trial'],
            'start_date' => now()->addDays($row['startDays']),
            'end_date' => now()->addHours($row['endHours']),
            'license_key' => 'LIC-'.uniqid(),
        ]);
        $subscription->forceFill(['created_at' => now()->addDays($row['createdDays'])])->save();

        return $subscription;
    }

    private function syncAllowed(User $owner): bool
    {
        $request = Request::create('/api/v1/app/sync/push', 'POST');
        $request->setUserResolver(fn () => $owner);

        return app(SyncGate::class)->validateSync($request)['valid'];
    }

    private function bucketsContaining(User $owner): array
    {
        $lifecycle = app(AdminSubscriptionLifecycleService::class);
        $lists = [
            'trials' => $lifecycle->trialsEnding(self::WINDOW_DAYS),
            'expiring' => $lifecycle->expiringSoon(self::WINDOW_DAYS),
            'lapsed' => $lifecycle->lapsed(),
        ];

        return array_keys(array_filter($lists, fn (array $list) => in_array($owner->id, array_column($list['data'], 'user_id'), true)));
    }
}
