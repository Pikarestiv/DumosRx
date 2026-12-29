<?php

namespace Tests\Feature\Admin;

use App\Models\Role;
use App\Models\Store;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Mail;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\Attributes\Test;
use Tests\TestCase;

class AdminUserListQueryTest extends TestCase
{
    use RefreshDatabase;

    private User $superAdmin;

    protected function setUp(): void
    {
        parent::setUp();

        $this->travelTo(now()->setDate(2026, 12, 20)->setTime(12, 0));
        $this->superAdmin = $this->makeUser('super_admin', ['email' => 'super@dumosrx.com']);

        $this->withoutMiddleware([
            \App\Http\Middleware\CheckAccountStatus::class,
            \App\Http\Middleware\EnsureEmailIsVerified::class,
            \Illuminate\Routing\Middleware\ThrottleRequests::class,
        ]);
    }

    private function makeUser(string $role, array $attributes = []): User
    {
        return User::create(array_merge([
            'first_name' => 'User', 'last_name' => uniqid(), 'email' => uniqid('u').'@dumosrx.com',
            'password' => bcrypt('password'), 'role' => $role,
        ], $attributes));
    }

    private function makeOwner(string $storeName, array $attributes = []): User
    {
        $owner = $this->makeUser('store_owner', $attributes);
        Store::create(['user_id' => $owner->id, 'name' => $storeName, 'device_id' => uniqid('DRX-')]);

        return $owner;
    }

    private function listIds(string $query): array
    {
        return collect($this->actingAs($this->superAdmin)->getJson("/api/v1/admin/users?{$query}")->assertOk()->json('data'))
            ->pluck('id')->all();
    }

    public static function phoneTerms(): array
    {
        return [
            'leading 0' => ['08031234567'],
            'with +234' => ['+2348031234567'],
            'with 234, no plus' => ['2348031234567'],
            'national digits only' => ['8031234567'],
            'spaced like a card' => ['0803 123 4567'],
        ];
    }

    #[Test]
    #[DataProvider('phoneTerms')]
    public function search_finds_an_owner_by_phone_in_any_common_form(string $term): void
    {
        $owner = $this->makeOwner('Ifeanyi Pharmacy', ['phone' => '+234 803 123 4567']);
        $this->makeOwner('Other Pharmacy', ['phone' => '08099999999']);

        $this->assertSame([$owner->id], $this->listIds('account_type=owners&search='.urlencode($term)));
    }

    #[Test]
    public function search_finds_an_owner_by_store_name_but_not_by_an_archived_store_name(): void
    {
        $owner = $this->makeOwner('Ifeanyi Pharmacy');
        $archivedOwner = $this->makeOwner('Closed Pharmacy');
        $archivedOwner->stores()->first()->delete();

        $this->assertSame([$owner->id], $this->listIds('search=Ifeanyi+Pharm'));
        $this->assertSame([], $this->listIds('search=Closed+Pharm'));
    }

    #[Test]
    public function a_short_number_is_not_treated_as_a_phone(): void
    {
        $this->makeOwner('Ifeanyi Pharmacy', ['phone' => '08031234567']);

        $this->assertSame([], $this->listIds('account_type=owners&search=803'));
    }

    #[Test]
    public function signed_in_never_and_stale_30d_split_on_the_30_day_boundary(): void
    {
        $never = $this->makeOwner('A', ['last_login_at' => null]);
        $exactly30 = $this->makeOwner('B', ['last_login_at' => now()->subDays(30)]);
        $over30 = $this->makeOwner('C', ['last_login_at' => now()->subDays(30)->subMinute()]);
        $yesterday = $this->makeOwner('D', ['last_login_at' => now()->subDay()]);

        $this->assertSame([$never->id], $this->listIds('account_type=owners&signed_in=never'));
        $this->assertSame([$over30->id], $this->listIds('account_type=owners&signed_in=stale_30d'));
        $this->assertEqualsCanonicalizing(
            [$never->id, $exactly30->id, $over30->id, $yesterday->id],
            $this->listIds('account_type=owners'),
        );
    }

    #[Test]
    public function an_unknown_signed_in_value_is_refused(): void
    {
        $this->actingAs($this->superAdmin)->getJson('/api/v1/admin/users?signed_in=sometimes')->assertStatus(422);
    }

    #[Test]
    public function an_owner_whose_only_store_is_archived_is_not_listed_under_the_platform_team(): void
    {
        $owner = $this->makeOwner('Closed Pharmacy');
        $owner->stores()->first()->delete();
        $custom = Role::create(['name' => 'Support desk', 'slug' => 'support_desk', 'is_system' => false]);
        $support = $this->makeUser('support_desk', ['role_id' => $custom->id]);
        $agent = $this->makeUser('agent');

        $ids = $this->listIds('account_type=platform');

        $this->assertNotContains($owner->id, $ids);
        $this->assertEqualsCanonicalizing([$this->superAdmin->id, $support->id, $agent->id], $ids);
    }

    #[Test]
    public function bulk_notify_reaches_exactly_the_users_the_list_shows_for_the_same_filters(): void
    {
        Mail::fake();
        $this->makeOwner('Ifeanyi Pharmacy', ['phone' => '08031234567', 'last_login_at' => null]);
        $this->makeOwner('Ifeanyi Annex', ['last_login_at' => null]);
        $this->makeOwner('Ifeanyi Old', ['last_login_at' => now()->subDays(40)]);
        $this->makeOwner('Elsewhere', ['last_login_at' => null]);
        $closed = $this->makeOwner('Ifeanyi Closed', ['last_login_at' => null]);
        $closed->stores()->first()->delete();

        $filters = ['account_type' => 'owners', 'search' => 'Ifeanyi', 'signed_in' => 'never'];
        $listTotal = $this->actingAs($this->superAdmin)->getJson('/api/v1/admin/users?'.http_build_query($filters))->json('meta.total');

        $sent = $this->actingAs($this->superAdmin)->postJson('/api/v1/admin/users/bulk-notify', [
            'title' => 'Hello', 'message' => 'Please sign in', 'filters' => $filters,
        ])->assertOk()->json('count');

        $this->assertSame(2, $listTotal);
        $this->assertSame($listTotal, $sent);
    }

    #[Test]
    public function per_page_defaults_to_ten_for_old_bundles_and_is_capped_at_fifty(): void
    {
        $this->actingAs($this->superAdmin)->getJson('/api/v1/admin/users')->assertJsonPath('meta.per_page', 10);
        $this->actingAs($this->superAdmin)->getJson('/api/v1/admin/users?per_page=50')->assertJsonPath('meta.per_page', 50);
        $this->actingAs($this->superAdmin)->getJson('/api/v1/admin/users?per_page=500')->assertJsonPath('meta.per_page', 50);
    }
}
