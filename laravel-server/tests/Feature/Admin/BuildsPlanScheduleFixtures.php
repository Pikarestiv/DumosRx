<?php

namespace Tests\Feature\Admin;

use App\Models\Store;
use App\Models\Subscription;
use App\Models\User;
use App\Services\SubscriptionService;
use Illuminate\Database\Query\Builder;
use Illuminate\Database\Query\Grammars\SQLiteGrammar;
use Illuminate\Support\Facades\DB;

trait BuildsPlanScheduleFixtures
{
    protected User $superAdmin;

    protected function setUpPlanScheduleFixtures(): void
    {
        $this->freezeSecond();

        $this->superAdmin = User::create([
            'first_name' => 'Super',
            'last_name' => 'Admin',
            'email' => 'super@dumosrx.com',
            'password' => bcrypt('password'),
            'role' => 'super_admin',
        ]);

        $this->withoutMiddleware([
            \App\Http\Middleware\CheckAccountStatus::class,
            \App\Http\Middleware\EnsureEmailIsVerified::class,
            \Illuminate\Routing\Middleware\ThrottleRequests::class,
        ]);
    }

    /** @return array{0: User, 1: Store} */
    protected function makeStoreOwner(): array
    {
        $owner = User::create([
            'first_name' => 'Owner',
            'last_name' => uniqid(),
            'email' => 'owner-'.uniqid().'@dumosrx.com',
            'password' => bcrypt('password'),
            'role' => 'store_owner',
        ]);

        $store = Store::create([
            'user_id' => $owner->id,
            'name' => 'Test Pharmacy',
            'device_id' => 'TEST-'.uniqid(),
        ]);

        return [$owner, $store];
    }

    protected function subscribe(User $owner, array $attributes = []): Subscription
    {
        return Subscription::create(array_merge([
            'user_id' => $owner->id,
            'plan_name' => 'pro',
            'status' => 'active',
            'is_trial' => false,
            'start_date' => now()->subDays(2),
            'end_date' => now()->addMonth(),
            'license_key' => 'DRX-'.uniqid(),
        ], $attributes));
    }

    protected function plan(User $owner): string
    {
        return app(SubscriptionService::class)->resolveEffectivePlan($owner->fresh());
    }

    protected function logQueriesWithLocksVisible(): void
    {
        DB::connection()->setQueryGrammar(new class(DB::connection()) extends SQLiteGrammar
        {
            protected function compileLock(Builder $query, $value)
            {
                return $value === true ? '/* for update */' : '';
            }
        });
        DB::enableQueryLog();
    }

    protected function assertOwnerLockedBefore(callable $isCheck): void
    {
        $sql = collect(DB::getQueryLog())->pluck('query');
        $lock = $sql->search(fn ($q) => str_contains($q, 'from "users"') && str_contains($q, '/* for update */'));
        $check = $sql->search($isCheck);
        $this->assertIsInt($lock);
        $this->assertIsInt($check);
        $this->assertLessThan($check, $lock);
    }
}
