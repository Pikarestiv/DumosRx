<?php

namespace Tests\Feature;

use App\Models\Product;
use App\Models\ProductAddon;
use App\Models\Store;
use App\Models\SystemConfig;
use App\Models\User;
use App\Services\Admin\PurgedUserRowSweeper;
use App\Services\Admin\TableAgreementService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;
use Tests\TestCase;

class ProductAddonsSyncTest extends TestCase
{
    use RefreshDatabase;

    private User $restaurantOwner;

    private Store $restaurantStore;

    protected function setUp(): void
    {
        parent::setUp();

        SystemConfig::setVal('subscription_plans', [
            'tiers' => [
                'free' => [
                    'features' => ['cloud_sync' => true],
                    'limits' => ['stores' => -1],
                ],
            ],
        ]);

        $this->restaurantOwner = $this->makeUser('store_owner');
        $this->restaurantStore = $this->makeStore($this->restaurantOwner, 'restaurant', 'Resto Main');
    }

    private function makeUser(string $role, ?Store $store = null): User
    {
        return User::create([
            'first_name' => 'Test',
            'last_name' => 'User',
            'email' => 'user-'.Str::uuid().'@dumosrx.com',
            'email_verified_at' => now(),
            'password' => bcrypt('password'),
            'role' => $role,
            'is_active' => true,
            'store_id' => $store?->id,
        ]);
    }

    private function makeStore(User $owner, string $storeType, string $name = 'Test Store'): Store
    {
        return Store::create([
            'user_id' => $owner->id,
            'name' => $name,
            'store_type' => $storeType,
            'store_slug' => Str::slug($name).'-'.Str::lower(Str::random(6)),
            'device_id' => 'DEV-'.Str::upper(Str::random(8)),
        ]);
    }

    private function makeProduct(Store $store, string $name, bool $isAddon = false): Product
    {
        return Product::create([
            'store_id' => $store->id,
            'user_id' => $store->user_id,
            'name' => $name,
            'selling_price' => 1500,
            'track_stock' => true,
            'is_available' => true,
            'is_addon' => $isAddon,
            '_version' => 1,
        ]);
    }

    private function makeAddonLink(Product $parent, Product $addon, ?float $priceOverride = 500.0, int $sortOrder = 0, int $version = 1): ProductAddon
    {
        return ProductAddon::create([
            'store_id' => $parent->store_id,
            'parent_product_id' => $parent->id,
            'addon_product_id' => $addon->id,
            'price_override' => $priceOverride !== null ? number_format($priceOverride, 2, '.', '') : null,
            'sort_order' => $sortOrder,
            '_version' => $version,
            '_synced' => false,
            '_deleted' => false,
        ]);
    }

    public function test_pharmacy_and_supermarket_stores_do_not_receive_product_addons_on_pull(): void
    {
        $pizza = $this->makeProduct($this->restaurantStore, 'Margherita');
        $cheese = $this->makeProduct($this->restaurantStore, 'Extra Cheese', true);
        $link = $this->makeAddonLink($pizza, $cheese);

        $pharmacyOwner = $this->makeUser('store_owner');
        $pharmacyStore = $this->makeStore($pharmacyOwner, 'pharmacy', 'City Pharmacy');

        $supermarketOwner = $this->makeUser('store_owner');
        $supermarketStore = $this->makeStore($supermarketOwner, 'supermarket', 'Fresh Mart');

        $superAdmin = $this->makeUser('super_admin');

        $pharmacyPull = $this->actingAs($pharmacyOwner)
            ->withHeader('X-Store-Id', $pharmacyStore->id)
            ->postJson('/api/v1/app/sync/pull', ['last_synced_at' => null]);
        $pharmacyPull->assertStatus(200);
        $this->assertArrayNotHasKey('product_addons', $pharmacyPull->json('changes'));

        $supermarketPull = $this->actingAs($supermarketOwner)
            ->withHeader('X-Store-Id', $supermarketStore->id)
            ->postJson('/api/v1/app/sync/pull', ['last_synced_at' => null]);
        $supermarketPull->assertStatus(200);
        $this->assertArrayNotHasKey('product_addons', $supermarketPull->json('changes'));

        $restoPull = $this->actingAs($this->restaurantOwner)
            ->withHeader('X-Store-Id', $this->restaurantStore->id)
            ->postJson('/api/v1/app/sync/pull', ['last_synced_at' => null]);
        $restoPull->assertStatus(200);
        $this->assertArrayHasKey('product_addons', $restoPull->json('changes'));
        $this->assertSame([$link->id], collect($restoPull->json('changes.product_addons'))->pluck('id')->all());

        $adminPull = $this->actingAs($superAdmin)
            ->postJson('/api/v1/app/sync/pull', ['last_synced_at' => null]);
        $adminPull->assertStatus(200);
        $this->assertArrayHasKey('product_addons', $adminPull->json('changes'));
        $this->assertContains($link->id, collect($adminPull->json('changes.product_addons'))->pluck('id')->all());
    }

    public function test_multi_store_owner_pull_scopes_product_addons_by_store_header(): void
    {
        $secondResto = $this->makeStore($this->restaurantOwner, 'restaurant', 'Resto Annex');
        $pharmacySibling = $this->makeStore($this->restaurantOwner, 'pharmacy', 'Annex Pharmacy');

        $pizza1 = $this->makeProduct($this->restaurantStore, 'Pepperoni');
        $topping1 = $this->makeProduct($this->restaurantStore, 'Olives', true);
        $link1 = $this->makeAddonLink($pizza1, $topping1);

        $pizza2 = $this->makeProduct($secondResto, 'BBQ Chicken');
        $topping2 = $this->makeProduct($secondResto, 'Jalapenos', true);
        $link2 = $this->makeAddonLink($pizza2, $topping2);

        $pharmacyPull = $this->actingAs($this->restaurantOwner)
            ->withHeader('X-Store-Id', $pharmacySibling->id)
            ->postJson('/api/v1/app/sync/pull', ['last_synced_at' => null]);
        $pharmacyPull->assertStatus(200);
        $this->assertArrayNotHasKey('product_addons', $pharmacyPull->json('changes'));

        $resto1Pull = $this->actingAs($this->restaurantOwner)
            ->withHeader('X-Store-Id', $this->restaurantStore->id)
            ->postJson('/api/v1/app/sync/pull', ['last_synced_at' => null]);
        $resto1Pull->assertStatus(200);
        $this->assertSame([$link1->id], collect($resto1Pull->json('changes.product_addons'))->pluck('id')->all());
        $this->assertNotContains($link2->id, collect($resto1Pull->json('changes.product_addons'))->pluck('id')->all());
    }

    public function test_table_agreement_service_matches_pull_scoping_for_restaurant_and_non_restaurant_stores(): void
    {
        $agreement = app(TableAgreementService::class);

        $pharmacyOwner = $this->makeUser('store_owner');
        $pharmacyStore = $this->makeStore($pharmacyOwner, 'pharmacy', 'Rx Branch');

        $pharmacyReport = $agreement->record($pharmacyStore->id, 'DRX-PHARM-1', $pharmacyOwner->id, [
            'tables' => [
                ['t' => 'products', 'r' => 0, 'v' => 0, 'p' => 0],
                ['t' => 'product_addons', 'r' => 0, 'v' => 0, 'p' => 0],
            ],
        ]);
        $this->assertNull(collect($pharmacyReport->tables)->firstWhere('table', 'product_addons'));

        $pizza = $this->makeProduct($this->restaurantStore, 'Burger');
        $bacon = $this->makeProduct($this->restaurantStore, 'Bacon', true);
        $egg = $this->makeProduct($this->restaurantStore, 'Fried Egg', true);
        $this->makeAddonLink($pizza, $bacon, 600, 0, 1);
        $this->makeAddonLink($pizza, $egg, 400, 1, 2);

        $matchingReport = $agreement->record($this->restaurantStore->id, 'DRX-RESTO-1', $this->restaurantOwner->id, [
            'tables' => [
                ['t' => 'product_addons', 'r' => 2, 'v' => 3, 'p' => 0],
            ],
        ]);
        $row = collect($matchingReport->tables)->firstWhere('table', 'product_addons');
        $this->assertNotNull($row);
        $this->assertSame(2, $row['server_rows']);
        $this->assertSame(3, $row['server_version_sum']);
        $this->assertSame('agrees', $row['verdict']);

        $pullIds = $this->actingAs($this->restaurantOwner)
            ->withHeader('X-Store-Id', $this->restaurantStore->id)
            ->postJson('/api/v1/app/sync/pull', ['last_synced_at' => null])
            ->json('changes.product_addons');
        $this->assertCount($row['server_rows'], $pullIds);
    }

    public function test_push_rejects_cross_store_ownership_cross_branch_links_and_self_links(): void
    {
        $pizza = $this->makeProduct($this->restaurantStore, 'Pizza');
        $burger = $this->makeProduct($this->restaurantStore, 'Burger');
        $cheese = $this->makeProduct($this->restaurantStore, 'Cheese', true);
        $extraSauce = $this->makeProduct($this->restaurantStore, 'Extra Sauce', true);

        $branchB = $this->makeStore($this->restaurantOwner, 'restaurant', 'Branch B');
        $branchBAddon = $this->makeProduct($branchB, 'Branch B Topping', true);

        $victimOwner = $this->makeUser('store_owner');
        $victimStore = $this->makeStore($victimOwner, 'restaurant', 'Victim Bistro');
        $victimPizza = $this->makeProduct($victimStore, 'Victim Pizza');
        $victimAddon = $this->makeProduct($victimStore, 'Victim Topping', true);
        $victimLink = $this->makeAddonLink($victimPizza, $victimAddon, 500, 0, 1);

        $response = $this->actingAs($this->restaurantOwner)
            ->withHeader('X-Store-Id', $this->restaurantStore->id)
            ->postJson('/api/v1/app/sync/push', [
                'changes' => [
                    [
                        'table_name' => 'product_addons',
                        'operation' => 'INSERT',
                        'record_id' => (string) Str::uuid(),
                        'payload' => [
                            'parent_product_id' => $pizza->id,
                            'addon_product_id' => $victimAddon->id,
                            'sort_order' => 0,
                            '_version' => 1,
                        ],
                    ],
                    [
                        'table_name' => 'product_addons',
                        'operation' => 'INSERT',
                        'record_id' => (string) Str::uuid(),
                        'payload' => [
                            'parent_product_id' => $victimPizza->id,
                            'addon_product_id' => $cheese->id,
                            'sort_order' => 0,
                            '_version' => 1,
                        ],
                    ],
                    [
                        'table_name' => 'product_addons',
                        'operation' => 'INSERT',
                        'record_id' => (string) Str::uuid(),
                        'payload' => [
                            'parent_product_id' => $pizza->id,
                            'addon_product_id' => $branchBAddon->id,
                            'sort_order' => 0,
                            '_version' => 1,
                        ],
                    ],
                    [
                        'table_name' => 'product_addons',
                        'operation' => 'INSERT',
                        'record_id' => (string) Str::uuid(),
                        'payload' => [
                            'parent_product_id' => $pizza->id,
                            'addon_product_id' => $pizza->id,
                            'sort_order' => 0,
                            '_version' => 1,
                        ],
                    ],
                    [
                        'table_name' => 'product_addons',
                        'operation' => 'INSERT',
                        'record_id' => (string) Str::uuid(),
                        'payload' => [
                            'parent_product_id' => $cheese->id,
                            'addon_product_id' => $extraSauce->id,
                            'sort_order' => 0,
                            '_version' => 1,
                        ],
                    ],
                    [
                        'table_name' => 'product_addons',
                        'operation' => 'INSERT',
                        'record_id' => (string) Str::uuid(),
                        'payload' => [
                            'parent_product_id' => $pizza->id,
                            'addon_product_id' => $burger->id,
                            'sort_order' => 0,
                            '_version' => 1,
                        ],
                    ],
                    [
                        'table_name' => 'product_addons',
                        'operation' => 'UPDATE',
                        'record_id' => $victimLink->id,
                        'payload' => [
                            'price_override' => 10,
                            '_version' => 1,
                        ],
                    ],
                    [
                        'table_name' => 'product_addons',
                        'operation' => 'DELETE',
                        'record_id' => $victimLink->id,
                        'payload' => [],
                    ],
                ],
            ]);

        $response->assertStatus(200);
        $response->assertJsonPath('processed', 0);
        $response->assertJsonCount(8, 'failed');

        $reasons = collect($response->json('failed'))->pluck('reason')->all();
        $this->assertSame('forbidden', $reasons[0]);
        $this->assertSame('forbidden', $reasons[1]);
        $this->assertSame('forbidden', $reasons[2]);
        $this->assertContains($reasons[3], ['forbidden', 'invalid_product_addon']);
        $this->assertSame('forbidden', $reasons[4]);
        $this->assertSame('forbidden', $reasons[5]);
        $this->assertSame('forbidden', $reasons[6]);
        $this->assertSame('forbidden', $reasons[7]);

        $this->assertSame(1, ProductAddon::withTrashed()->count());
        $victimLink->refresh();
        $this->assertFalse($victimLink->trashed());
        $this->assertSame('500.00', $victimLink->price_override);

        // Repointing an owned link to a foreign addon or self-link is also rejected.
        $ownedLink = $this->makeAddonLink($pizza, $cheese, 500, 0, 1);
        $repointResponse = $this->actingAs($this->restaurantOwner)
            ->withHeader('X-Store-Id', $this->restaurantStore->id)
            ->postJson('/api/v1/app/sync/push', [
                'changes' => [
                    [
                        'table_name' => 'product_addons',
                        'operation' => 'UPDATE',
                        'record_id' => $ownedLink->id,
                        'payload' => [
                            'addon_product_id' => $victimAddon->id,
                            '_version' => 1,
                        ],
                    ],
                    [
                        'table_name' => 'product_addons',
                        'operation' => 'UPDATE',
                        'record_id' => $ownedLink->id,
                        'payload' => [
                            'addon_product_id' => $pizza->id,
                            '_version' => 1,
                        ],
                    ],
                ],
            ]);
        $repointResponse->assertStatus(200);
        $repointResponse->assertJsonCount(2, 'failed');
        $ownedLink->refresh();
        $this->assertSame($cheese->id, $ownedLink->addon_product_id);
    }

    public function test_push_deduplicates_same_and_different_uuids_and_reactivates_soft_deleted_links_marking_storefront_dirty(): void
    {
        $pizza = $this->makeProduct($this->restaurantStore, 'Burger');
        $cheese = $this->makeProduct($this->restaurantStore, 'Cheese', true);
        $this->restaurantStore->forceFill(['storefront_dirty_at' => null])->save();

        $clientUuid1 = (string) Str::uuid();
        $firstPush = $this->actingAs($this->restaurantOwner)
            ->withHeader('X-Store-Id', $this->restaurantStore->id)
            ->postJson('/api/v1/app/sync/push', [
                'changes' => [[
                    'table_name' => 'product_addons',
                    'operation' => 'INSERT',
                    'record_id' => $clientUuid1,
                    'payload' => [
                        'id' => $clientUuid1,
                        'parent_product_id' => $pizza->id,
                        'addon_product_id' => $cheese->id,
                        'price_override' => 500,
                        'sort_order' => 1,
                        '_version' => 1,
                    ],
                ]],
            ]);

        $firstPush->assertStatus(200);
        $firstPush->assertJsonPath('processed', 1);
        $firstPush->assertJsonCount(0, 'failed');

        // Re-push exact same UUID idempotently.
        $repeatSameUuid = $this->actingAs($this->restaurantOwner)
            ->withHeader('X-Store-Id', $this->restaurantStore->id)
            ->postJson('/api/v1/app/sync/push', [
                'changes' => [[
                    'table_name' => 'product_addons',
                    'operation' => 'INSERT',
                    'record_id' => $clientUuid1,
                    'payload' => [
                        'id' => $clientUuid1,
                        'parent_product_id' => $pizza->id,
                        'addon_product_id' => $cheese->id,
                        'price_override' => 500,
                        'sort_order' => 1,
                        '_version' => 1,
                    ],
                ]],
            ]);
        $repeatSameUuid->assertStatus(200);
        $repeatSameUuid->assertJsonCount(0, 'failed');
        $this->assertSame(1, ProductAddon::withTrashed()->count());

        // Push duplicate pair from another client UUID with updated override/sort.
        $clientUuid2 = (string) Str::uuid();
        $duplicateDifferentUuid = $this->actingAs($this->restaurantOwner)
            ->withHeader('X-Store-Id', $this->restaurantStore->id)
            ->postJson('/api/v1/app/sync/push', [
                'changes' => [[
                    'table_name' => 'product_addons',
                    'operation' => 'INSERT',
                    'record_id' => $clientUuid2,
                    'payload' => [
                        'id' => $clientUuid2,
                        'parent_product_id' => $pizza->id,
                        'addon_product_id' => $cheese->id,
                        'price_override' => 750,
                        'sort_order' => 2,
                        '_version' => 1,
                    ],
                ]],
            ]);
        $duplicateDifferentUuid->assertStatus(200);
        $duplicateDifferentUuid->assertJsonPath('processed', 1);
        $duplicateDifferentUuid->assertJsonCount(0, 'failed');
        $duplicateDifferentUuid->assertJsonPath("id_map.product_addons.{$clientUuid2}", $clientUuid1);

        $this->assertSame(1, ProductAddon::withTrashed()->count());
        $link = ProductAddon::findOrFail($clientUuid1);
        $this->assertSame('750.00', $link->price_override);
        $this->assertSame(2, $link->sort_order);

        // Soft-delete the link, clear storefront_dirty_at, and re-create via a new UUID.
        $link->delete();
        $this->restaurantStore->forceFill([
            'online_store_enabled' => true,
            'storefront_dirty_at' => null,
        ])->save();

        $clientUuid3 = (string) Str::uuid();
        $recreatePush = $this->actingAs($this->restaurantOwner)
            ->withHeader('X-Store-Id', $this->restaurantStore->id)
            ->postJson('/api/v1/app/sync/push', [
                'changes' => [[
                    'table_name' => 'product_addons',
                    'operation' => 'INSERT',
                    'record_id' => $clientUuid3,
                    'payload' => [
                        'id' => $clientUuid3,
                        'parent_product_id' => $pizza->id,
                        'addon_product_id' => $cheese->id,
                        'price_override' => 900,
                        'sort_order' => 3,
                        '_version' => 1,
                    ],
                ]],
            ]);
        $recreatePush->assertStatus(200);
        $recreatePush->assertJsonPath('processed', 1);
        $recreatePush->assertJsonCount(0, 'failed');
        $recreatePush->assertJsonPath("id_map.product_addons.{$clientUuid3}", $clientUuid1);

        $link->refresh();
        $this->assertFalse($link->trashed());
        $this->assertFalse((bool) $link->_deleted);
        $this->assertSame('900.00', $link->price_override);
        $this->assertSame(3, $link->sort_order);

        $this->restaurantStore->refresh();
        $this->assertNotNull($this->restaurantStore->storefront_dirty_at);
    }

    public function test_push_recovers_gracefully_from_concurrent_unique_constraint_violation(): void
    {
        $pizza = $this->makeProduct($this->restaurantStore, 'Taco');
        $guac = $this->makeProduct($this->restaurantStore, 'Guacamole', true);

        $winningId = (string) Str::uuid();
        $clientUuid = (string) Str::uuid();
        $raceInjected = false;
        $listenerActive = true;

        ProductAddon::creating(function (ProductAddon $candidate) use ($winningId, $pizza, $guac, &$raceInjected, &$listenerActive) {
            if (! $listenerActive) {
                return;
            }
            if (! $raceInjected && $candidate->parent_product_id === $pizza->id && $candidate->addon_product_id === $guac->id) {
                $raceInjected = true;
                DB::table('product_addons')->insert([
                    'id' => $winningId,
                    'store_id' => $pizza->store_id,
                    'parent_product_id' => $pizza->id,
                    'addon_product_id' => $guac->id,
                    'price_override' => '450.00',
                    'sort_order' => 0,
                    '_version' => 1,
                    '_synced' => 0,
                    '_deleted' => 0,
                    'created_at' => now(),
                    'updated_at' => now(),
                ]);
            }
        });

        try {
            $response = $this->actingAs($this->restaurantOwner)
                ->withHeader('X-Store-Id', $this->restaurantStore->id)
                ->postJson('/api/v1/app/sync/push', [
                    'changes' => [[
                        'table_name' => 'product_addons',
                        'operation' => 'INSERT',
                        'record_id' => $clientUuid,
                        'payload' => [
                            'id' => $clientUuid,
                            'parent_product_id' => $pizza->id,
                            'addon_product_id' => $guac->id,
                            'price_override' => 650,
                            'sort_order' => 4,
                            '_version' => 1,
                        ],
                    ]],
                ]);
        } finally {
            $listenerActive = false;
        }

        $response->assertStatus(200);
        $response->assertJsonPath('processed', 1);
        $response->assertJsonCount(0, 'failed');
        $response->assertJsonPath("id_map.product_addons.{$clientUuid}", $winningId);

        $this->assertSame(1, ProductAddon::withTrashed()->count());
        $winning = ProductAddon::findOrFail($winningId);
        $this->assertSame('650.00', $winning->price_override);
        $this->assertSame(4, $winning->sort_order);
    }

    public function test_purged_user_row_sweeper_removes_product_addons_for_deleted_parent_or_addon_product(): void
    {
        Schema::disableForeignKeyConstraints();

        try {
            $purgedOwner = $this->makeUser('store_owner');
            $purgedStore = $this->makeStore($purgedOwner, 'restaurant', 'Purged Bistro');

            $keptOwner = $this->makeUser('store_owner');
            $keptStore = $this->makeStore($keptOwner, 'restaurant', 'Kept Bistro');

            $purgedParent = $this->makeProduct($purgedStore, 'Purged Pizza');
            $purgedAddon = $this->makeProduct($purgedStore, 'Purged Cheese', true);
            $keptParent = $this->makeProduct($keptStore, 'Kept Burger');
            $keptAddon = $this->makeProduct($keptStore, 'Kept Sauce', true);

            $linkByParent = $this->makeAddonLink($purgedParent, $keptAddon);
            $linkByAddon = $this->makeAddonLink($keptParent, $purgedAddon);
            $unrelatedLink = $this->makeAddonLink($keptParent, $keptAddon);

            $removed = [];
            app(PurgedUserRowSweeper::class)->sweep([$purgedOwner->id], true, [], [], $removed);

            $this->assertFalse(DB::table('product_addons')->where('id', $linkByParent->id)->exists());
            $this->assertFalse(DB::table('product_addons')->where('id', $linkByAddon->id)->exists());
            $this->assertTrue(DB::table('product_addons')->where('id', $unrelatedLink->id)->exists());
            $this->assertSame(2, $removed['product_addons'] ?? 0);
        } finally {
            Schema::enableForeignKeyConstraints();
        }
    }

    public function test_store_can_delete_product_addon_link_after_unmarking_is_addon_or_leaving_restaurant(): void
    {
        $pizza = $this->makeProduct($this->restaurantStore, 'Margherita');
        $cheese = $this->makeProduct($this->restaurantStore, 'Extra Cheese', true);
        $link = $this->makeAddonLink($pizza, $cheese);

        $cheese->update(['is_addon' => false]);
        $this->restaurantStore->update(['store_type' => 'fashion']);

        $response = $this->actingAs($this->restaurantOwner)
            ->withHeader('X-Store-Id', $this->restaurantStore->id)
            ->postJson('/api/v1/app/sync/push', [
                'changes' => [[
                    'table_name' => 'product_addons',
                    'operation' => 'DELETE',
                    'record_id' => $link->id,
                    'payload' => ['_version' => 1],
                ]],
            ]);

        $response->assertStatus(200);
        $response->assertJsonPath('processed', 1);
        $response->assertJsonCount(0, 'failed');
        $this->assertTrue(ProductAddon::withTrashed()->findOrFail($link->id)->trashed());
    }

    public function test_multi_store_product_addons_insert_derives_parent_store_id_and_rejects_mismatched_store_id(): void
    {
        $secondStore = $this->makeStore($this->restaurantOwner, 'restaurant', 'Second Kitchen');
        $pizza = $this->makeProduct($this->restaurantStore, 'Margherita');
        $cheese = $this->makeProduct($this->restaurantStore, 'Extra Cheese', true);

        $derivedId = (string) Str::uuid();
        $okRes = $this->actingAs($this->restaurantOwner)
            ->withHeader('X-Store-Id', $secondStore->id)
            ->postJson('/api/v1/app/sync/push', [
                'changes' => [[
                    'table_name' => 'product_addons',
                    'operation' => 'INSERT',
                    'record_id' => $derivedId,
                    'payload' => [
                        'id' => $derivedId,
                        'parent_product_id' => $pizza->id,
                        'addon_product_id' => $cheese->id,
                        'sort_order' => 1,
                        '_version' => 1,
                    ],
                ]],
            ]);

        $okRes->assertStatus(200);
        $okRes->assertJsonPath('processed', 1);
        $this->assertSame($this->restaurantStore->id, ProductAddon::findOrFail($derivedId)->store_id);

        $badId = (string) Str::uuid();
        $badRes = $this->actingAs($this->restaurantOwner)
            ->withHeader('X-Store-Id', $secondStore->id)
            ->postJson('/api/v1/app/sync/push', [
                'changes' => [[
                    'table_name' => 'product_addons',
                    'operation' => 'INSERT',
                    'record_id' => $badId,
                    'payload' => [
                        'id' => $badId,
                        'store_id' => $secondStore->id,
                        'parent_product_id' => $pizza->id,
                        'addon_product_id' => $cheese->id,
                        '_version' => 1,
                    ],
                ]],
            ]);

        $badRes->assertStatus(200);
        $badRes->assertJsonPath('processed', 0);
        $badRes->assertJsonCount(1, 'failed');
        $this->assertNull(ProductAddon::withTrashed()->find($badId));
    }

    public function test_update_revives_soft_deleted_product_addon_even_when_payload_omits_deleted_flag(): void
    {
        $pizza = $this->makeProduct($this->restaurantStore, 'Margherita');
        $cheese = $this->makeProduct($this->restaurantStore, 'Extra Cheese', true);
        $link = $this->makeAddonLink($pizza, $cheese, 500.0, 0, 1);
        $link->forceFill(['_deleted' => true])->save();
        $link->delete();

        $res = $this->actingAs($this->restaurantOwner)
            ->withHeader('X-Store-Id', $this->restaurantStore->id)
            ->postJson('/api/v1/app/sync/push', [
                'changes' => [[
                    'table_name' => 'product_addons',
                    'operation' => 'UPDATE',
                    'record_id' => $link->id,
                    'payload' => [
                        'price_override' => 700,
                        'sort_order' => 2,
                        '_version' => 1,
                    ],
                ]],
            ]);

        $res->assertStatus(200);
        $res->assertJsonPath('processed', 1);
        $revived = ProductAddon::withTrashed()->findOrFail($link->id);
        $this->assertFalse($revived->trashed());
        $this->assertFalse((bool) $revived->_deleted);
        $this->assertSame('700.00', $revived->price_override);
    }
}
