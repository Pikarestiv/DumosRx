<?php

namespace Tests\Feature;

use App\Models\Store;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

class SyncEndpointTest extends TestCase
{
    use RefreshDatabase;

    protected User $user;

    protected Store $store;

    protected function setUp(): void
    {
        parent::setUp();

        // sanitizeUserSyncPayload()'s manage_staff/role-privilege gate (see
        // Fix A) consults real Role/Permission rows via hasPermission(), the
        // same way CheckPermission middleware and StaffController's routes
        // do in production (seeded via DatabaseSeeder on every real
        // deployment) - without seeding here, every `users` table push in
        // this file would be wrongly rejected as lacking manage_staff.
        $this->seed(\Database\Seeders\RolesAndPermissionsSeeder::class);

        $this->user = User::create([
            'first_name' => 'Admin',
            'last_name' => 'User',
            'email' => 'admin@dumosrx.com',
            'password' => bcrypt('password'),
            'role' => 'admin',
        ]);

        $this->store = Store::create([
            'user_id' => $this->user->id,
            'name' => 'Test Store',
            'email' => 'store@dumosrx.com',
            'phone' => '1234567890',
            'address' => '123 Test St',
            'slug' => 'test-store',
            'device_id' => 'WEB-TEST',
        ]);

        $this->user->update(['store_id' => $this->store->id]);

        \App\Models\SystemConfig::setVal('subscription_plans', [
            'tiers' => [
                'free' => [
                    'features' => ['cloud_sync' => true],
                    'limits' => ['stores' => -1],
                ],
            ],
        ]);

        $this->withoutMiddleware();
    }

    public function test_push_sync_handles_inserts()
    {
        $payload = [
            'setup' => true,
            'changes' => [
                [
                    'table_name' => 'products',
                    'operation' => 'INSERT',
                    'record_id' => 'prod_123',
                    'payload' => [
                        'id' => 'prod_123',
                        'name' => 'Paracetamol',
                        'is_active' => true,
                        '_synced' => 0,
                    ],
                ],
            ],
        ];

        $response = $this->actingAs($this->user)->postJson('/api/v1/app/sync/push', $payload);

        if ($response->status() !== 200) {
            dump($response->json());
        }
        $response->assertStatus(200);
        $response->assertJson(['success' => true]);

        $this->assertDatabaseHas('products', [
            'id' => 'prod_123',
            'name' => 'Paracetamol',
            'user_id' => $this->user->id,
        ]);
    }

    public function test_push_sync_handles_updates()
    {
        // First create a product
        $productId = 'prod_456';
        DB::table('products')->insert([
            'id' => $productId,
            'user_id' => $this->user->id,
            'name' => 'Aspirin',
            '_version' => 1,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $payload = [
            'setup' => true,
            'changes' => [
                [
                    'table_name' => 'products',
                    'operation' => 'UPDATE',
                    'record_id' => $productId,
                    'payload' => [
                        'id' => $productId,
                        'name' => 'Aspirin Forte', // Changed
                        // The real client (see base-helpers.ts's update() fix
                        // for _known-bugs.md #11) sends its UNCHANGED base
                        // version here, not an incremented one — this is the
                        // server's cue that the edit was made against its
                        // current known state. The server assigns the new
                        // version itself (asserted below).
                        '_version' => 1,
                        '_synced' => 0,
                    ],
                ],
            ],
        ];

        $response = $this->actingAs($this->user)->postJson('/api/v1/app/sync/push', $payload);

        $response->assertStatus(200);
        $response->assertJson(['success' => true]);

        $this->assertDatabaseHas('products', [
            'id' => $productId,
            'name' => 'Aspirin Forte',
            'user_id' => $this->user->id,
        ]);

        // Assert _version was incremented
        $product = DB::table('products')->where('id', $productId)->first();
        $this->assertGreaterThan(1, $product->_version);
    }

    public function test_push_sync_handles_conflict_resolution()
    {
        // Double edit scenario: Online has newer data than incoming offline sync
        $productId = 'prod_conflict';
        DB::table('products')->insert([
            'id' => $productId,
            'user_id' => $this->user->id,
            'name' => 'Online Newer Aspirin',
            '_version' => 3,
            'created_at' => now()->subDays(2),
            'updated_at' => now(), // Just updated online
        ]);

        $payload = [
            'setup' => true,
            'changes' => [
                [
                    'table_name' => 'products',
                    'operation' => 'UPDATE',
                    'record_id' => $productId,
                    'payload' => [
                        'id' => $productId,
                        'name' => 'Offline Older Aspirin',
                        '_version' => 2,
                        '_synced' => 0,
                        'updated_at' => now()->subDay()->toDateTimeString(), // Older update timestamp
                    ],
                ],
            ],
        ];

        $response = $this->actingAs($this->user)->postJson('/api/v1/app/sync/push', $payload);

        $response->assertStatus(200);

        // Assert the online name was NOT overwritten by the older offline sync
        $this->assertDatabaseHas('products', [
            'id' => $productId,
            'name' => 'Online Newer Aspirin',
        ]);
    }

    public function test_push_sync_handles_soft_deletes()
    {
        $productId = 'prod_delete_me';
        DB::table('products')->insert([
            'id' => $productId,
            'user_id' => $this->user->id,
            'name' => 'To Be Deleted',
            '_version' => 1,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $payload = [
            'setup' => true,
            'changes' => [
                [
                    'table_name' => 'products',
                    'operation' => 'UPDATE',
                    'record_id' => $productId,
                    'payload' => [
                        'id' => $productId,
                        'name' => 'To Be Deleted',
                        '_deleted' => 1, // Soft delete flag
                        '_synced' => 0,
                        'updated_at' => now()->toDateTimeString(),
                    ],
                ],
            ],
        ];

        $response = $this->actingAs($this->user)->postJson('/api/v1/app/sync/push', $payload);
        $response->assertStatus(200);

        // Assert the record exists but is soft deleted (deleted_at is not null)
        $product = \App\Models\Product::withTrashed()->find($productId);
        $this->assertNotNull($product->deleted_at);
    }

    public function test_push_sync_reconciles_inventory_deductions()
    {
        DB::table('products')->insert([
            'id' => 'prod_123',
            'user_id' => $this->user->id,
            'name' => 'Paracetamol',
            '_version' => 1,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        // Start with 100 on the server
        $batchId = 'batch_123';
        DB::table('stock_batches')->insert([
            'id' => $batchId,
            'user_id' => $this->user->id,
            'product_id' => 'prod_123',
            'quantity' => 80, // Someone sold 20 online!
            'cost_price' => 50.00,
            'expiry_date' => now()->addYear()->toDateString(),
            'batch_number' => 'B001',
            '_version' => 2,
            'created_at' => now()->subDay(),
            'updated_at' => now(),
        ]);

        // The offline device started with 100. It sold 10 offline, so it sends 90.
        // It should NOT overwrite the 80 to 90. It should reconcile it:
        // Delta = 90 (client) - 100 (client's assumed previous stock) = -10.
        // Or if the backend correctly processes it, it should result in 70 (80 online - 10 offline).

        $payload = [
            'setup' => true,
            'changes' => [
                [
                    'table_name' => 'stock_movements',
                    'operation' => 'INSERT',
                    'record_id' => 'mov_123',
                    'payload' => [
                        'id' => 'mov_123',
                        'stock_batch_id' => $batchId,
                        'product_id' => 'prod_123',
                        'movement_type' => 'sale',
                        'quantity' => -10, // The delta!
                        'performed_by' => $this->user->id,
                        'created_at' => now()->toDateTimeString(),
                        'updated_at' => now()->toDateTimeString(),
                    ],
                ],
                [
                    'table_name' => 'stock_batches',
                    'operation' => 'UPDATE',
                    'record_id' => $batchId,
                    'payload' => [
                        'id' => $batchId,
                        'quantity' => 90, // Offline device sold 10 from 100
                        '_version' => 1, // Client thinks it's still version 1 before this edit
                        'updated_at' => now()->toDateTimeString(),
                    ],
                ],
            ],
        ];

        $response = $this->actingAs($this->user)->postJson('/api/v1/app/sync/push', $payload);
        $response->assertStatus(200);

        // Assert the stock was correctly reconciled to 70
        $this->assertDatabaseHas('stock_batches', [
            'id' => $batchId,
            'quantity' => 70, // 80 - 10 = 70
        ]);
    }

    /**
     * Regression: an oversell (selling more than a batch's on-hand
     * quantity, e.g. from a stale on-screen stock count) floors the local
     * batch at 0 (see deductFromBatch() in the client's
     * lib/db/queries/inventory.ts — "the batch's own running balance
     * should never be written negative"). Before this fix, this server-side
     * increment('quantity', delta) applied the same movement's raw,
     * unfloored delta, computing a negative quantity here while the
     * selling device's local batch stayed floored at 0 — a permanent
     * per-device divergence, since pull() never trusts a pulled quantity
     * snapshot to reconcile it back. See docs/KNOWN_BUGS.md.
     */
    public function test_push_sync_floors_stock_batch_quantity_at_zero_on_oversell()
    {
        DB::table('products')->insert([
            'id' => 'prod_oversell',
            'user_id' => $this->user->id,
            'name' => 'Amoxicillin',
            '_version' => 1,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $batchId = 'batch_oversell';
        DB::table('stock_batches')->insert([
            'id' => $batchId,
            'user_id' => $this->user->id,
            'product_id' => 'prod_oversell',
            'quantity' => 2,
            'cost_price' => 50.00,
            'expiry_date' => now()->addYear()->toDateString(),
            'batch_number' => 'B-OVERSELL',
            '_version' => 1,
            'created_at' => now()->subDay(),
            'updated_at' => now(),
        ]);

        // Cashier sold 5 from a batch that only had 2 left.
        $payload = [
            'setup' => true,
            'changes' => [
                [
                    'table_name' => 'stock_movements',
                    'operation' => 'INSERT',
                    'record_id' => 'mov_oversell',
                    'payload' => [
                        'id' => 'mov_oversell',
                        'stock_batch_id' => $batchId,
                        'product_id' => 'prod_oversell',
                        'movement_type' => 'sale',
                        'quantity' => -5,
                        'performed_by' => $this->user->id,
                        'created_at' => now()->toDateTimeString(),
                        'updated_at' => now()->toDateTimeString(),
                    ],
                ],
            ],
        ];

        $response = $this->actingAs($this->user)->postJson('/api/v1/app/sync/push', $payload);
        $response->assertStatus(200);

        // Floored at 0, not -3 (2 - 5).
        $this->assertDatabaseHas('stock_batches', [
            'id' => $batchId,
            'quantity' => 0,
        ]);
    }

    /**
     * A batch created and immediately partially sold before its first-ever
     * sync (e.g. procurement receiving + a POS sale, both offline) pushes a
     * stock_batches INSERT with an already-net quantity AND the matching
     * sale movement in the same payload. The server must not trust the
     * INSERT's quantity (it would already reflect the sale) while also
     * applying the movement's delta on top — that's the exact double-count
     * the original bug caused, just triggered by first-sync instead of by
     * a version conflict.
     */
    public function test_push_sync_reconciles_new_batch_created_and_sold_in_same_push()
    {
        DB::table('products')->insert([
            'id' => 'prod_456',
            'user_id' => $this->user->id,
            'name' => 'Amoxicillin',
            '_version' => 1,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $batchId = 'batch_456';
        $payload = [
            'setup' => true,
            'changes' => [
                [
                    'table_name' => 'stock_batches',
                    'operation' => 'INSERT',
                    'record_id' => $batchId,
                    'payload' => [
                        'id' => $batchId,
                        'product_id' => 'prod_456',
                        // Client's local value already nets out the 10 sold below —
                        // received 100, sold 10, so it pushes 90.
                        'quantity' => 90,
                        'cost_price' => 20.00,
                        'batch_number' => 'B002',
                        'expiry_date' => now()->addYear()->toDateString(),
                        '_version' => 1,
                        'created_at' => now()->toDateTimeString(),
                        'updated_at' => now()->toDateTimeString(),
                    ],
                ],
                [
                    // The opening receipt — establishes the true starting quantity.
                    'table_name' => 'stock_movements',
                    'operation' => 'INSERT',
                    'record_id' => 'mov_456_a',
                    'payload' => [
                        'id' => 'mov_456_a',
                        'stock_batch_id' => $batchId,
                        'product_id' => 'prod_456',
                        'movement_type' => 'purchase',
                        'quantity' => 100,
                        'performed_by' => $this->user->id,
                        'created_at' => now()->toDateTimeString(),
                        'updated_at' => now()->toDateTimeString(),
                    ],
                ],
                [
                    // The offline sale against that same batch.
                    'table_name' => 'stock_movements',
                    'operation' => 'INSERT',
                    'record_id' => 'mov_456_b',
                    'payload' => [
                        'id' => 'mov_456_b',
                        'stock_batch_id' => $batchId,
                        'product_id' => 'prod_456',
                        'movement_type' => 'sale',
                        'quantity' => -10,
                        'performed_by' => $this->user->id,
                        'created_at' => now()->toDateTimeString(),
                        'updated_at' => now()->toDateTimeString(),
                    ],
                ],
            ],
        ];

        $response = $this->actingAs($this->user)->postJson('/api/v1/app/sync/push', $payload);
        $response->assertStatus(200);

        // 0 (new batch default) + 100 (opening) - 10 (sale) = 90 — matches what
        // the client expected, but derived from movements, not trusted directly.
        $this->assertDatabaseHas('stock_batches', [
            'id' => $batchId,
            'quantity' => 90,
        ]);
    }

    /**
     * Offline clients retry pushes after network failures without knowing
     * whether the server already applied them. A retried movement must not
     * apply its delta a second time — the existing "convert INSERT to
     * UPDATE when the record already exists" logic should make this safe
     * for free, since the delta is only accumulated in the INSERT branch.
     */
    public function test_push_sync_does_not_double_apply_delta_on_retried_movement()
    {
        DB::table('products')->insert([
            'id' => 'prod_999',
            'user_id' => $this->user->id,
            'name' => 'Vitamin C',
            '_version' => 1,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $batchId = 'batch_999';
        $payload = [
            'setup' => true,
            'changes' => [
                [
                    'table_name' => 'stock_batches',
                    'operation' => 'INSERT',
                    'record_id' => $batchId,
                    'payload' => [
                        'id' => $batchId,
                        'product_id' => 'prod_999',
                        'quantity' => 100,
                        'cost_price' => 5.00,
                        'batch_number' => 'B004',
                        'expiry_date' => now()->addYear()->toDateString(),
                        '_version' => 1,
                        'created_at' => now()->toDateTimeString(),
                        'updated_at' => now()->toDateTimeString(),
                    ],
                ],
                [
                    'table_name' => 'stock_movements',
                    'operation' => 'INSERT',
                    'record_id' => 'mov_999',
                    'payload' => [
                        'id' => 'mov_999',
                        'stock_batch_id' => $batchId,
                        'product_id' => 'prod_999',
                        'movement_type' => 'purchase',
                        'quantity' => 100,
                        'performed_by' => $this->user->id,
                        'created_at' => now()->toDateTimeString(),
                        'updated_at' => now()->toDateTimeString(),
                    ],
                ],
            ],
        ];

        // First push: the network call succeeds server-side...
        $first = $this->actingAs($this->user)->postJson('/api/v1/app/sync/push', $payload);
        $first->assertStatus(200);

        // ...but the client never got the response (e.g. connection dropped)
        // and retries the exact same payload.
        $second = $this->actingAs($this->user)->postJson('/api/v1/app/sync/push', $payload);
        $second->assertStatus(200);

        $this->assertDatabaseHas('stock_batches', [
            'id' => $batchId,
            'quantity' => 100, // NOT 200
        ]);
    }

    /**
     * Regression: $stockBatchDeltas used to be applied after the main
     * per-change loop with no savepoint of its own, guarded only by the
     * outer transaction's try/catch. An exception on ONE delta (a deadlock,
     * a constraint violation) rolled back the ENTIRE push — since nested
     * DB::commit() only releases a savepoint rather than truly committing
     * until the outermost level, that undid every OTHER change already
     * "committed" in the same batch too, not just the one behind the
     * failing delta. Each delta now gets its own savepoint, so a failure on
     * one doesn't touch the rest.
     *
     * A BEFORE UPDATE trigger simulates a genuine DB-level failure (a
     * deadlock/constraint violation) for one specific batch, deterministically
     * and without needing a real concurrent connection.
     */
    public function test_push_sync_isolates_a_failing_stock_batch_delta_from_the_rest_of_the_push()
    {
        DB::table('products')->insert([
            'id' => 'prod_isolate',
            'user_id' => $this->user->id,
            'name' => 'Isolation Test Product',
            '_version' => 1,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $goodBatchId = 'batch_isolate_good';
        $badBatchId = 'batch_isolate_bad';
        foreach ([$goodBatchId, $badBatchId] as $id) {
            DB::table('stock_batches')->insert([
                'id' => $id,
                'user_id' => $this->user->id,
                'product_id' => 'prod_isolate',
                'quantity' => 50,
                'cost_price' => 10.00,
                'expiry_date' => now()->addYear()->toDateString(),
                'batch_number' => 'B-'.$id,
                '_version' => 1,
                'created_at' => now()->subDay(),
                'updated_at' => now(),
            ]);
        }

        // Simulates a real DB-level failure (deadlock/constraint violation)
        // for the "bad" batch only.
        DB::unprepared(
            "CREATE TRIGGER isolate_bad_batch_failure BEFORE UPDATE ON stock_batches
             WHEN NEW.id = '{$badBatchId}'
             BEGIN SELECT RAISE(ABORT, 'simulated delta failure'); END;"
        );

        $payload = [
            'setup' => true,
            'changes' => [
                // A completely unrelated change in the same push, so we can
                // confirm it survives the bad delta's failure.
                [
                    'table_name' => 'products',
                    'operation' => 'UPDATE',
                    'record_id' => 'prod_isolate',
                    'payload' => [
                        'id' => 'prod_isolate',
                        'name' => 'Isolation Test Product (Renamed)',
                        '_version' => 1,
                    ],
                ],
                [
                    'table_name' => 'stock_movements',
                    'operation' => 'INSERT',
                    'record_id' => 'mov_isolate_good',
                    'payload' => [
                        'id' => 'mov_isolate_good',
                        'stock_batch_id' => $goodBatchId,
                        'product_id' => 'prod_isolate',
                        'movement_type' => 'sale',
                        'quantity' => -10,
                        'performed_by' => $this->user->id,
                        'created_at' => now()->toDateTimeString(),
                        'updated_at' => now()->toDateTimeString(),
                    ],
                ],
                [
                    'table_name' => 'stock_movements',
                    'operation' => 'INSERT',
                    'record_id' => 'mov_isolate_bad',
                    'payload' => [
                        'id' => 'mov_isolate_bad',
                        'stock_batch_id' => $badBatchId,
                        'product_id' => 'prod_isolate',
                        'movement_type' => 'sale',
                        'quantity' => -10,
                        'performed_by' => $this->user->id,
                        'created_at' => now()->toDateTimeString(),
                        'updated_at' => now()->toDateTimeString(),
                    ],
                ],
            ],
        ];

        $response = $this->actingAs($this->user)->postJson('/api/v1/app/sync/push', $payload);

        DB::unprepared('DROP TRIGGER isolate_bad_batch_failure');

        // 200, not 500 - the bad delta is reported as a failure, not a
        // fatal error for the whole request.
        $response->assertStatus(200);
        $response->assertJson(['success' => true]);

        $failedTables = collect($response->json('failed'))->pluck('table_name')->all();
        $this->assertContains('stock_batches', $failedTables);

        // The good batch's delta and the unrelated product rename both
        // survived the bad batch's delta failure - proof the rollback was
        // scoped to just that one delta, not the whole push.
        $this->assertDatabaseHas('stock_batches', [
            'id' => $goodBatchId,
            'quantity' => 40, // 50 - 10
        ]);
        $this->assertDatabaseHas('products', [
            'id' => 'prod_isolate',
            'name' => 'Isolation Test Product (Renamed)',
        ]);
        // The bad batch itself is untouched by its own failed delta.
        $this->assertDatabaseHas('stock_batches', [
            'id' => $badBatchId,
            'quantity' => 50,
        ]);
    }

    /**
     * Clients are not guaranteed to order a new batch's INSERT before its
     * movement in the same payload. Applying deltas in a deferred pass after
     * the whole payload is processed (rather than inline, as changes are
     * seen) must make this order-independent.
     */
    public function test_push_sync_reconciles_new_batch_when_movement_precedes_batch_insert()
    {
        DB::table('products')->insert([
            'id' => 'prod_789',
            'user_id' => $this->user->id,
            'name' => 'Ibuprofen',
            '_version' => 1,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $batchId = 'batch_789';
        $payload = [
            'setup' => true,
            'changes' => [
                [
                    // Movement arrives BEFORE the batch it references even exists.
                    'table_name' => 'stock_movements',
                    'operation' => 'INSERT',
                    'record_id' => 'mov_789_a',
                    'payload' => [
                        'id' => 'mov_789_a',
                        'stock_batch_id' => $batchId,
                        'product_id' => 'prod_789',
                        'movement_type' => 'purchase',
                        'quantity' => 50,
                        'performed_by' => $this->user->id,
                        'created_at' => now()->toDateTimeString(),
                        'updated_at' => now()->toDateTimeString(),
                    ],
                ],
                [
                    'table_name' => 'stock_batches',
                    'operation' => 'INSERT',
                    'record_id' => $batchId,
                    'payload' => [
                        'id' => $batchId,
                        'product_id' => 'prod_789',
                        'quantity' => 50,
                        'cost_price' => 15.00,
                        'batch_number' => 'B003',
                        'expiry_date' => now()->addYear()->toDateString(),
                        '_version' => 1,
                        'created_at' => now()->toDateTimeString(),
                        'updated_at' => now()->toDateTimeString(),
                    ],
                ],
            ],
        ];

        $response = $this->actingAs($this->user)->postJson('/api/v1/app/sync/push', $payload);
        $response->assertStatus(200);

        $this->assertDatabaseHas('stock_batches', [
            'id' => $batchId,
            'quantity' => 50,
        ]);
    }

    public function test_push_sync_handles_expense_inserts_with_notes()
    {
        $expenseId = 'exp_123';
        $payload = [
            'setup' => true,
            'changes' => [
                [
                    'table_name' => 'expenses',
                    'operation' => 'INSERT',
                    'record_id' => $expenseId,
                    'payload' => [
                        'id' => $expenseId,
                        'user_id' => $this->user->id,
                        'category' => 'Marketing',
                        'description' => 'Facebook Ads',
                        'amount' => 5000.00,
                        'date' => now()->toDateString(),
                        'payment_method' => 'Card',
                        'notes' => 'Campaign Q3',
                        'created_at' => now()->toDateTimeString(),
                        'updated_at' => now()->toDateTimeString(),
                    ],
                ],
            ],
        ];

        $response = $this->actingAs($this->user)->postJson('/api/v1/app/sync/push', $payload);

        if ($response->status() !== 200) {
            dump($response->json());
        }
        $response->assertStatus(200);
        $response->assertJson(['success' => true]);

        $this->assertDatabaseHas('expenses', [
            'id' => $expenseId,
            'user_id' => $this->user->id,
            'category' => 'Marketing',
            'amount' => 5000.00,
            'notes' => 'Campaign Q3',
        ]);
    }

    /**
     * Regression test: createSale() on the client never set performed_by on
     * the stock_movements row it inserts (harmless locally — that column is
     * nullable there — but a required FK with no default on the cloud DB),
     * so every sale's movement silently failed this INSERT and sat stuck in
     * _sync_queue forever. Every other stock_movements fixture in this file
     * hand-includes performed_by, which is exactly why this never got
     * caught — none of them matched what the client actually sends. This
     * one deliberately omits it, matching real createSale() output, to
     * assert the server's fallback (inject from the authenticated user)
     * actually works. Asserting only `success: true` at the top level
     * (as the other tests here do) would NOT have caught the original bug —
     * per-item failures land in the `failed` array while `success` stays
     * true, so this also asserts that array is empty.
     */
    public function test_push_sync_backfills_performed_by_on_stock_movements_when_missing()
    {
        DB::table('products')->insert([
            'id' => 'prod_perf',
            'user_id' => $this->user->id,
            'name' => 'Paracetamol',
            '_version' => 1,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        DB::table('stock_batches')->insert([
            'id' => 'batch_perf',
            'user_id' => $this->user->id,
            'product_id' => 'prod_perf',
            'quantity' => 100,
            'cost_price' => 50.00,
            'expiry_date' => now()->addYear()->toDateString(),
            'batch_number' => 'B001',
            '_version' => 1,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $movementId = 'mov_perf';
        $payload = [
            'setup' => true,
            'changes' => [
                [
                    'table_name' => 'stock_movements',
                    'operation' => 'INSERT',
                    'record_id' => $movementId,
                    'payload' => [
                        'id' => $movementId,
                        'stock_batch_id' => 'batch_perf',
                        'product_id' => 'prod_perf',
                        'movement_type' => 'sale',
                        'quantity' => -1,
                        // Deliberately no 'performed_by' — this is the bug.
                        'created_at' => now()->toDateTimeString(),
                        'updated_at' => now()->toDateTimeString(),
                    ],
                ],
            ],
        ];

        $response = $this->actingAs($this->user)->postJson('/api/v1/app/sync/push', $payload);

        $response->assertStatus(200);
        $response->assertJson(['success' => true]);
        $response->assertJsonCount(0, 'failed');

        $this->assertDatabaseHas('stock_movements', [
            'id' => $movementId,
            'performed_by' => $this->user->id,
        ]);
    }

    /**
     * Regression test: local staff accounts are explicitly allowed to have
     * no email ("Optional for local staff" in the web staff form), so
     * $payload['email'] is then simply absent from the push — but the
     * duplicate-account check accessed it unguarded and crashed with
     * "Undefined array key" instead of skipping the check.
     */
    public function test_push_sync_handles_user_insert_without_email()
    {
        $newUserId = (string) \Illuminate\Support\Str::uuid();
        $payload = [
            'setup' => true,
            'changes' => [
                [
                    'table_name' => 'users',
                    'operation' => 'INSERT',
                    'record_id' => $newUserId,
                    'payload' => [
                        'id' => $newUserId,
                        'first_name' => 'Demo',
                        'last_name' => 'Cashier',
                        'username' => 'demo_cashier',
                        'pin' => '1234',
                        'role' => 'sales_staff',
                        'store_id' => $this->store->id,
                        // Deliberately no 'email' — this is the bug.
                        'created_at' => now()->toDateTimeString(),
                        'updated_at' => now()->toDateTimeString(),
                    ],
                ],
            ],
        ];

        $response = $this->actingAs($this->user)->postJson('/api/v1/app/sync/push', $payload);

        $response->assertStatus(200);
        $response->assertJson(['success' => true]);
        $response->assertJsonCount(0, 'failed');

        $this->assertDatabaseHas('users', [
            'id' => $newUserId,
            'username' => 'demo_cashier',
            'email' => null,
        ]);
    }

    /**
     * Regression test for docs/KNOWN_BUGS.md A-189: a pushed category that
     * carries a store_id must NOT be merged into a same-named NULL-store
     * row. pull() scopes categories with whereIn('store_id', ...), which
     * never matches NULL, so a product remapped onto an unowned category
     * renders "Uncategorized" on every device forever, unfixable by any
     * resync. Production reached this state with ~5,000 products.
     */
    public function test_push_does_not_merge_a_store_scoped_category_into_a_null_store_row()
    {
        $orphan = \App\Models\Category::create(['name' => 'Antimalarials']);
        $this->assertNull($orphan->fresh()->store_id);

        $localCategoryId = (string) \Illuminate\Support\Str::uuid();
        $payload = [
            'setup' => true,
            'changes' => [
                [
                    'table_name' => 'categories',
                    'operation' => 'INSERT',
                    'record_id' => $localCategoryId,
                    'payload' => [
                        'id' => $localCategoryId,
                        'name' => 'Antimalarials',
                        'store_id' => $this->store->id,
                        '_synced' => 0,
                    ],
                ],
            ],
        ];

        $response = $this->actingAs($this->user)->postJson('/api/v1/app/sync/push', $payload);

        $response->assertStatus(200);

        $this->assertDatabaseHas('categories', [
            'id' => $localCategoryId,
            'name' => 'Antimalarials',
            'store_id' => $this->store->id,
        ]);
        $this->assertNull(\App\Models\Category::find($orphan->id)->store_id);
        $this->assertSame(2, \App\Models\Category::where('name', 'Antimalarials')->count());
    }

    /**
     * Regression test: when a pushed category's name collides with one that
     * already exists, the INSERT is silently skipped and the id remap used
     * to only live in $idMap's in-request memory (see push()'s duplicate-name
     * handling) — never reaching the client, which left any product pushed
     * in a later request permanently unable to satisfy its category_id
     * foreign key. The response must report the remap via id_map so the
     * client can fix up its own local rows immediately.
     */
    public function test_push_sync_reports_id_map_for_duplicate_category_name()
    {
        // Category uses HasUuids, which assigns its own id on creation
        // regardless of what's passed in — read the real id back afterward
        // rather than assuming an explicitly-passed one sticks.
        // store_id is not fillable on Category, and push() backfills the
        // caller's store onto the payload before the collision check, so the
        // pre-existing row has to carry the same store for this to be a real
        // duplicate rather than the cross-store merge A-189 forbids.
        $existingCategory = new \App\Models\Category;
        $existingCategory->name = 'DRUGS';
        $existingCategory->user_id = $this->user->id;
        $existingCategory->store_id = $this->store->id;
        $existingCategory->save();
        $existingCategoryId = $existingCategory->id;

        $localCategoryId = (string) \Illuminate\Support\Str::uuid();
        $payload = [
            'setup' => true,
            'changes' => [
                [
                    'table_name' => 'categories',
                    'operation' => 'INSERT',
                    'record_id' => $localCategoryId,
                    'payload' => [
                        'id' => $localCategoryId,
                        'name' => 'DRUGS',
                        '_synced' => 0,
                    ],
                ],
            ],
        ];

        $response = $this->actingAs($this->user)->postJson('/api/v1/app/sync/push', $payload);

        $response->assertStatus(200);
        $response->assertJson([
            'success' => true,
            'id_map' => [
                'categories' => [
                    $localCategoryId => $existingCategoryId,
                ],
            ],
        ]);

        // No second row was created for the colliding name.
        $this->assertDatabaseMissing('categories', ['id' => $localCategoryId]);
        $this->assertDatabaseCount('categories', 1);
    }

    /**
     * Regression test for a real report: the client's local SQLite schema
     * has always had purchase_orders.type (see client/lib/db/schema.ts), but
     * no server migration ever added it here, so every purchase order push
     * failed with "Unknown column 'type'" (SQLSTATE 42S22) — confirmed via a
     * real sync failure log predating this fix.
     */
    public function test_push_sync_handles_purchase_order_insert_with_type_column()
    {
        $supplierId = (string) \Illuminate\Support\Str::uuid();
        DB::table('suppliers')->insert([
            'id' => $supplierId,
            'user_id' => $this->user->id,
            'name' => 'Test Supplier',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $poId = (string) \Illuminate\Support\Str::uuid();
        $payload = [
            'setup' => true,
            'changes' => [
                [
                    'table_name' => 'purchase_orders',
                    'operation' => 'INSERT',
                    'record_id' => $poId,
                    'payload' => [
                        'id' => $poId,
                        'order_number' => 'PO-TEST-001',
                        'supplier_id' => $supplierId,
                        'status' => 'pending',
                        'type' => 'standard',
                        'payment_status' => 'unpaid',
                        'amount_paid' => 0,
                        'total_amount' => 78000,
                        'ordered_by' => $this->user->id,
                        'order_date' => now()->toDateTimeString(),
                        '_synced' => 0,
                    ],
                ],
            ],
        ];

        $response = $this->actingAs($this->user)->postJson('/api/v1/app/sync/push', $payload);

        $response->assertStatus(200);
        $response->assertJsonCount(0, 'failed');

        $this->assertDatabaseHas('purchase_orders', [
            'id' => $poId,
            'order_number' => 'PO-TEST-001',
            'type' => 'standard',
        ]);
    }

    /**
     * Regression test for a real report: the client's local SQLite schema
     * has always allowed purchase_orders.supplier_id to be null (see
     * client/lib/db/schema.ts), and the app permits creating a purchase
     * order before a supplier is picked. The server's column was NOT NULL,
     * so any such purchase order failed to sync with "Column supplier_id
     * cannot be null" (SQLSTATE 23000) — confirmed via a real sync failure
     * log for a purchase order created without a supplier.
     */
    public function test_push_sync_handles_purchase_order_insert_without_supplier()
    {
        $poId = (string) \Illuminate\Support\Str::uuid();
        $payload = [
            'setup' => true,
            'changes' => [
                [
                    'table_name' => 'purchase_orders',
                    'operation' => 'INSERT',
                    'record_id' => $poId,
                    'payload' => [
                        'id' => $poId,
                        'order_number' => 'PO-TEST-002',
                        'supplier_id' => null,
                        'status' => 'pending',
                        'type' => 'standard',
                        'payment_status' => 'unpaid',
                        'amount_paid' => 0,
                        'total_amount' => 78000,
                        'ordered_by' => $this->user->id,
                        'order_date' => now()->toDateTimeString(),
                        '_synced' => 0,
                    ],
                ],
            ],
        ];

        $response = $this->actingAs($this->user)->postJson('/api/v1/app/sync/push', $payload);

        $response->assertStatus(200);
        $response->assertJsonCount(0, 'failed');

        $this->assertDatabaseHas('purchase_orders', [
            'id' => $poId,
            'order_number' => 'PO-TEST-002',
            'supplier_id' => null,
        ]);
    }

    /**
     * Regression test found via a critical review of the client's sync
     * engine: pull() capped every table, including 'stores', at
     * ->limit(500). The client's pull.ts prunes any local store absent from
     * the 'stores' response on the assumption that it's always a complete,
     * unfiltered snapshot (see the comment there) — true for every other
     * table's row count in practice, but an owner with more than 500 stores
     * would have gotten a silently truncated list, making stores past the
     * cutoff indistinguishable from ones that were actually deleted.
     */
    /**
     * Regression test for _known-bugs.md #11 — the confirmed live data-loss
     * bug: two devices, each making exactly ONE edit from the same shared,
     * already-synced ancestor row, will always compute the identical next
     * `_version` (pure arithmetic on the same starting number under the old
     * client behavior this test payload deliberately still models via a
     * pre-fix-style base version, matching what MACA GUMMIES's real
     * reproduction saw server-side: both devices' payload carrying the SAME
     * version as the server's current one). The old `<` check only rejected
     * a strictly-older payload and silently fell through to an updated_at
     * comparison on equality — exactly this shape — letting Session B's
     * later-clock push silently overwrite Session A's already-confirmed
     * server write with zero error or signal. This proves the strict-
     * equality fix: the second push claiming the same base version the first
     * one already consumed is now rejected as a genuine conflict, and the
     * first device's value survives untouched.
     */
    public function test_push_sync_rejects_second_device_pushing_same_base_version_as_conflict()
    {
        $productId = 'prod_maca_gummies';
        DB::table('products')->insert([
            'id' => $productId,
            'user_id' => $this->user->id,
            'name' => 'Maca Gummies',
            'selling_price' => 999,
            '_version' => 2, // Common ancestor version both devices started from.
            'created_at' => now()->subDays(3),
            'updated_at' => now()->subDays(3),
        ]);

        // Session A: online, edits 999 -> 1500, pushes first. Sends the
        // unchanged base version (2), per the fixed client contract.
        $sessionAPayload = [
            'setup' => true,
            'changes' => [
                [
                    'table_name' => 'products',
                    'operation' => 'UPDATE',
                    'record_id' => $productId,
                    'payload' => [
                        'id' => $productId,
                        'selling_price' => 1500,
                        '_version' => 2,
                        '_synced' => 0,
                        'updated_at' => now()->toDateTimeString(),
                    ],
                ],
            ],
        ];

        $responseA = $this->actingAs($this->user)->postJson('/api/v1/app/sync/push', $sessionAPayload);
        $responseA->assertStatus(200);
        $responseA->assertJsonCount(0, 'failed');

        $afterA = DB::table('products')->where('id', $productId)->first();
        $this->assertEquals('1500.00', $afterA->selling_price);
        $this->assertEquals(3, $afterA->_version); // Server-assigned: 2 + 1.
        // The server hands the new authoritative version back so the client
        // can apply it locally immediately.
        $responseA->assertJson([
            'versions' => ['products' => [$productId => 3]],
        ]);

        // Session B: restored from a backup taken BEFORE Session A's edit,
        // never pulled — independently edits the same field to 777, from the
        // same ancestor version (2) Session A started from. This is the
        // guaranteed collision: both devices compute _version 2 as "the
        // version this edit is based on," and by the time B's push arrives,
        // the server's actual current version is already 3 (Session A's).
        $sessionBPayload = [
            'setup' => true,
            'changes' => [
                [
                    'table_name' => 'products',
                    'operation' => 'UPDATE',
                    'record_id' => $productId,
                    'payload' => [
                        'id' => $productId,
                        'selling_price' => 777,
                        '_version' => 2,
                        '_synced' => 0,
                        // A LATER wall-clock timestamp than Session A's edit —
                        // exactly what let the old updated_at fallback pick
                        // B as the "winner" despite being based on stale data.
                        'updated_at' => now()->addMinute()->toDateTimeString(),
                    ],
                ],
            ],
        ];

        $responseB = $this->actingAs($this->user)->postJson('/api/v1/app/sync/push', $sessionBPayload);
        $responseB->assertStatus(200);

        // Rejected as a genuine conflict, not silently accepted.
        $responseB->assertJsonCount(1, 'failed');
        $responseB->assertJson([
            'failed' => [
                [
                    'table_name' => 'products',
                    'record_id' => $productId,
                    'reason' => 'version_conflict',
                ],
            ],
        ]);

        // Session A's already-confirmed write survives untouched — the core
        // data-loss assertion this bug was filed for.
        $final = DB::table('products')->where('id', $productId)->first();
        $this->assertEquals('1500.00', $final->selling_price);
        $this->assertEquals(3, $final->_version);
    }

    /**
     * Confirms the fix doesn't break the far more common, non-conflicting
     * case: one device making two sequential edits, each correctly based on
     * the version the previous push left behind (which is exactly what the
     * client now does — see push.ts's `versions` handling applying the
     * server's returned version to the local row immediately after each
     * accepted push).
     */
    public function test_push_sync_accepts_sequential_same_device_edits()
    {
        $productId = 'prod_sequential';
        DB::table('products')->insert([
            'id' => $productId,
            'user_id' => $this->user->id,
            'name' => 'Panadol',
            'selling_price' => 500,
            '_version' => 1,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        // First edit: based on version 1.
        $first = $this->actingAs($this->user)->postJson('/api/v1/app/sync/push', [
            'setup' => true,
            'changes' => [[
                'table_name' => 'products',
                'operation' => 'UPDATE',
                'record_id' => $productId,
                'payload' => [
                    'id' => $productId,
                    'selling_price' => 600,
                    '_version' => 1,
                    '_synced' => 0,
                    'updated_at' => now()->toDateTimeString(),
                ],
            ]],
        ]);
        $first->assertStatus(200);
        $first->assertJsonCount(0, 'failed');
        $first->assertJson(['versions' => ['products' => [$productId => 2]]]);

        // Second edit: the client applied the server's returned version (2)
        // to its local row after the first push, so this one correctly
        // targets version 2 — the normal, expected sequential-edit shape.
        $second = $this->actingAs($this->user)->postJson('/api/v1/app/sync/push', [
            'setup' => true,
            'changes' => [[
                'table_name' => 'products',
                'operation' => 'UPDATE',
                'record_id' => $productId,
                'payload' => [
                    'id' => $productId,
                    'selling_price' => 700,
                    '_version' => 2,
                    '_synced' => 0,
                    'updated_at' => now()->addMinute()->toDateTimeString(),
                ],
            ]],
        ]);
        $second->assertStatus(200);
        $second->assertJsonCount(0, 'failed');
        $second->assertJson(['versions' => ['products' => [$productId => 3]]]);

        $final = DB::table('products')->where('id', $productId)->first();
        $this->assertEquals('700.00', $final->selling_price);
        $this->assertEquals(3, $final->_version);
    }

    /**
     * stock_batches is deliberately exempt from the strict version-conflict
     * check added for _known-bugs.md #11: two different terminals/devices
     * concurrently selling from the same batch is normal, everyday store
     * operation, not a rare edge case, and both pushes carry the same base
     * _version by the same guaranteed-collision arithmetic as any other
     * two-device edit on this table. Rejecting the second one would be a
     * constant false alarm — the table's only real, version-sensitive
     * field (quantity) is stripped from this UPDATE and never applied from
     * it at all; the true quantity comes from separate, never-version-
     * checked stock_movements deltas. This proves both terminals' updates
     * are accepted, not rejected.
     */
    public function test_push_sync_exempts_stock_batches_from_version_conflict_check()
    {
        DB::table('products')->insert([
            'id' => 'prod_multi_terminal',
            'user_id' => $this->user->id,
            'name' => 'Ibuprofen',
            '_version' => 1,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $batchId = 'batch_multi_terminal';
        DB::table('stock_batches')->insert([
            'id' => $batchId,
            'user_id' => $this->user->id,
            'product_id' => 'prod_multi_terminal',
            'quantity' => 100,
            'cost_price' => 10.00,
            'expiry_date' => now()->addYear()->toDateString(),
            'batch_number' => 'B-MULTI',
            '_version' => 2, // Common ancestor both terminals started from.
            'created_at' => now()->subDay(),
            'updated_at' => now()->subDay(),
        ]);

        // Terminal 1 sells 5 units, pushes first.
        $terminal1 = $this->actingAs($this->user)->postJson('/api/v1/app/sync/push', [
            'setup' => true,
            'changes' => [
                [
                    'table_name' => 'stock_batches',
                    'operation' => 'UPDATE',
                    'record_id' => $batchId,
                    'payload' => [
                        'id' => $batchId,
                        'quantity' => 95, // Stripped server-side either way.
                        '_version' => 2,
                        '_synced' => 0,
                        'updated_at' => now()->toDateTimeString(),
                    ],
                ],
                [
                    'table_name' => 'stock_movements',
                    'operation' => 'INSERT',
                    'record_id' => 'mov_terminal1',
                    'payload' => [
                        'id' => 'mov_terminal1',
                        'stock_batch_id' => $batchId,
                        'product_id' => 'prod_multi_terminal',
                        'movement_type' => 'sale',
                        'quantity' => -5,
                        'performed_by' => $this->user->id,
                        'created_at' => now()->toDateTimeString(),
                        'updated_at' => now()->toDateTimeString(),
                    ],
                ],
            ],
        ]);
        $terminal1->assertStatus(200);
        $terminal1->assertJsonCount(0, 'failed');

        // Terminal 2, a different device, independently sells 3 units around
        // the same time — also based on the same ancestor version (2), never
        // having pulled Terminal 1's push yet.
        $terminal2 = $this->actingAs($this->user)->postJson('/api/v1/app/sync/push', [
            'setup' => true,
            'changes' => [
                [
                    'table_name' => 'stock_batches',
                    'operation' => 'UPDATE',
                    'record_id' => $batchId,
                    'payload' => [
                        'id' => $batchId,
                        'quantity' => 97,
                        '_version' => 2,
                        '_synced' => 0,
                        'updated_at' => now()->addSeconds(30)->toDateTimeString(),
                    ],
                ],
                [
                    'table_name' => 'stock_movements',
                    'operation' => 'INSERT',
                    'record_id' => 'mov_terminal2',
                    'payload' => [
                        'id' => 'mov_terminal2',
                        'stock_batch_id' => $batchId,
                        'product_id' => 'prod_multi_terminal',
                        'movement_type' => 'sale',
                        'quantity' => -3,
                        'performed_by' => $this->user->id,
                        'created_at' => now()->toDateTimeString(),
                        'updated_at' => now()->toDateTimeString(),
                    ],
                ],
            ],
        ]);
        $terminal2->assertStatus(200);

        // Not a false-alarm conflict — both terminals' updates are accepted.
        $terminal2->assertJsonCount(0, 'failed');

        // Both sales' deltas applied: 100 - 5 - 3 = 92, not one clobbering
        // the other and not either being lost.
        $this->assertDatabaseHas('stock_batches', [
            'id' => $batchId,
            'quantity' => 92,
        ]);
    }

    /**
     * Regression test for a review finding on the stock_batches exemption
     * above: it must NOT extend to fields other than quantity. The
     * stock-audit cost-correction flow (lib/db/queries/inventory.ts's
     * reconcileStockAudit, ~line 518) really does push a stock_batches
     * UPDATE that only touches cost_price — a genuine two-manager conflict
     * on that field must still be caught by the normal strict-equality
     * check, or this table's exemption would silently reintroduce the exact
     * class of data loss _known-bugs.md #11 was filed for, just relocated
     * to a different column.
     */
    public function test_push_sync_does_not_exempt_stock_batches_non_quantity_field_from_conflict_check()
    {
        DB::table('products')->insert([
            'id' => 'prod_cost_correction',
            'user_id' => $this->user->id,
            'name' => 'Amoxicillin',
            '_version' => 1,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $batchId = 'batch_cost_correction';
        DB::table('stock_batches')->insert([
            'id' => $batchId,
            'user_id' => $this->user->id,
            'product_id' => 'prod_cost_correction',
            'quantity' => 50,
            'cost_price' => 10.00,
            'expiry_date' => now()->addYear()->toDateString(),
            'batch_number' => 'B-COST',
            '_version' => 2, // Common ancestor both managers started from.
            'created_at' => now()->subDay(),
            'updated_at' => now()->subDay(),
        ]);

        // Manager 1's stock-audit cost correction: cost_price only, no
        // quantity field at all — pushes first.
        $manager1 = $this->actingAs($this->user)->postJson('/api/v1/app/sync/push', [
            'setup' => true,
            'changes' => [[
                'table_name' => 'stock_batches',
                'operation' => 'UPDATE',
                'record_id' => $batchId,
                'payload' => [
                    'id' => $batchId,
                    'cost_price' => 12.50,
                    '_version' => 2,
                    '_synced' => 0,
                    'updated_at' => now()->toDateTimeString(),
                ],
            ]],
        ]);
        $manager1->assertStatus(200);
        $manager1->assertJsonCount(0, 'failed');

        $afterManager1 = DB::table('stock_batches')->where('id', $batchId)->first();
        $this->assertEquals('12.50', $afterManager1->cost_price);
        $this->assertEquals(3, $afterManager1->_version); // Bumped, NOT exempt.

        // Manager 2, independently, also corrects cost_price from the same
        // ancestor version (2) — never having pulled Manager 1's push yet.
        $manager2 = $this->actingAs($this->user)->postJson('/api/v1/app/sync/push', [
            'setup' => true,
            'changes' => [[
                'table_name' => 'stock_batches',
                'operation' => 'UPDATE',
                'record_id' => $batchId,
                'payload' => [
                    'id' => $batchId,
                    'cost_price' => 9.75,
                    '_version' => 2,
                    '_synced' => 0,
                    'updated_at' => now()->addMinute()->toDateTimeString(),
                ],
            ]],
        ]);
        $manager2->assertStatus(200);

        // Rejected as a genuine conflict — NOT silently accepted the way a
        // quantity-only update would be.
        $manager2->assertJsonCount(1, 'failed');
        $manager2->assertJson([
            'failed' => [[
                'table_name' => 'stock_batches',
                'record_id' => $batchId,
                'reason' => 'version_conflict',
            ]],
        ]);

        // Manager 1's already-confirmed cost_price survives untouched.
        $final = DB::table('stock_batches')->where('id', $batchId)->first();
        $this->assertEquals('12.50', $final->cost_price);
        $this->assertEquals(3, $final->_version);
    }

    /**
     * A sale must not invalidate someone else's cost correction. Quantity-only
     * updates are accepted unconditionally, so bumping the row's _version for
     * them only served to make every other device's base version stale — and
     * quantity is never pulled, so that staleness said nothing about the cost
     * the other device was editing. The owner enters cost prices on her
     * laptop while the counter till keeps selling, so her correction arrived
     * carrying a pre-sale version and was rejected as a conflict; the client
     * then dropped the queued edit and re-pulled the old cost over it. See
     * docs/KNOWN_BUGS.md A-271 and laravel-server/AGENTS.md.
     */
    public function test_push_sync_keeps_a_cost_correction_valid_after_another_device_sells()
    {
        DB::table('products')->insert([
            'id' => 'prod_cost_after_sale',
            'user_id' => $this->user->id,
            'name' => 'Paracetamol',
            '_version' => 1,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $batchId = 'batch_cost_after_sale';
        DB::table('stock_batches')->insert([
            'id' => $batchId,
            'user_id' => $this->user->id,
            'product_id' => 'prod_cost_after_sale',
            'quantity' => 40,
            'cost_price' => 10.00,
            'expiry_date' => now()->addYear()->toDateString(),
            'batch_number' => 'B-AFTER-SALE',
            '_version' => 2, // What both devices last pulled.
            'created_at' => now()->subDay(),
            'updated_at' => now()->subDay(),
        ]);

        // The counter till sells 4 units: a quantity-only update, accepted
        // unconditionally, which must leave the row's version alone.
        $till = $this->actingAs($this->user)->postJson('/api/v1/app/sync/push', [
            'setup' => true,
            'changes' => [[
                'table_name' => 'stock_batches',
                'operation' => 'UPDATE',
                'record_id' => $batchId,
                'payload' => [
                    'id' => $batchId,
                    'quantity' => 36,
                    '_version' => 2,
                    '_synced' => 0,
                    'updated_at' => now()->toDateTimeString(),
                ],
            ]],
        ]);
        $till->assertStatus(200);
        $till->assertJsonCount(0, 'failed');
        $this->assertEquals(2, DB::table('stock_batches')->where('id', $batchId)->value('_version'));

        // The owner's laptop corrects the cost from the version it last
        // pulled, which the sale above has not changed.
        $laptop = $this->actingAs($this->user)->postJson('/api/v1/app/sync/push', [
            'setup' => true,
            'changes' => [[
                'table_name' => 'stock_batches',
                'operation' => 'UPDATE',
                'record_id' => $batchId,
                'payload' => [
                    'id' => $batchId,
                    'cost_price' => 12.50,
                    '_version' => 2,
                    '_synced' => 0,
                    'updated_at' => now()->addMinute()->toDateTimeString(),
                ],
            ]],
        ]);
        $laptop->assertStatus(200);
        $laptop->assertJsonCount(0, 'failed');

        // The correction landed, and only a cost edit bumps the version.
        $final = DB::table('stock_batches')->where('id', $batchId)->first();
        $this->assertEquals('12.50', $final->cost_price);
        $this->assertEquals(3, $final->_version);
    }

    /**
     * The `stores` response is scoped to the AUTHENTICATED IDENTITY, not to
     * the account: a user carrying a store_id (every staff account) gets a
     * one-store list by design. The client's prune in
     * client/lib/db/sync-engine/pull.ts treats an absent store as confirmed
     * gone, so it must never run against this shape of response — pinned
     * here because that client-side guard is derived from this rule.
     */
    public function test_pull_sync_stores_snapshot_is_narrowed_to_a_staff_users_own_store()
    {
        $secondStore = Store::create([
            'user_id' => $this->user->id,
            'name' => 'Second Store',
            'email' => 'second@dumosrx.com',
            'phone' => '1234567890',
            'address' => '456 Test St',
            'slug' => 'second-store',
            'device_id' => 'WEB-TEST-2',
        ]);

        $staff = User::create([
            'first_name' => 'Cashier',
            'last_name' => 'User',
            'email' => 'cashier@dumosrx.com',
            'password' => bcrypt('password'),
            'role' => 'sales_staff',
            'store_id' => $this->store->id,
        ]);

        $response = $this->actingAs($staff)->postJson('/api/v1/app/sync/pull', [
            'last_synced' => [],
        ]);

        $response->assertStatus(200);
        $ids = array_column($response->json('changes.stores'), 'id');
        $this->assertEquals([$this->store->id], $ids);
        $this->assertNotContains($secondStore->id, $ids);
    }

    public function test_pull_sync_returns_more_than_500_stores()
    {
        // A user with no store_id set is treated as the "pure owner" whose
        // 'stores' query resolves every store they own (see pull()'s
        // 'stores' => whereIn(..., $user->store_id ? $storeIds : Store::
        // where('user_id', $ownerId)->...) branch) — unlike $this->user from
        // setUp(), which already has store_id set to its own primary store
        // and would instead be narrowed to just that one store, a separate,
        // pre-existing scoping nuance unrelated to this fix.
        $owner = User::create([
            'first_name' => 'Multi',
            'last_name' => 'Owner',
            'email' => 'multi-owner@dumosrx.com',
            'password' => bcrypt('password'),
            'role' => 'admin',
        ]);

        for ($i = 0; $i < 502; $i++) {
            DB::table('stores')->insert([
                'id' => (string) \Illuminate\Support\Str::uuid(),
                'user_id' => $owner->id,
                'name' => "Store {$i}",
                'email' => "store{$i}@dumosrx.com",
                'phone' => '1234567890',
                'address' => '123 Test St',
                'store_slug' => "store-{$i}",
                'device_id' => "WEB-TEST-{$i}",
                'created_at' => now(),
                'updated_at' => now(),
            ]);
        }

        $response = $this->actingAs($owner)->postJson('/api/v1/app/sync/pull', [
            'last_synced' => [],
        ]);

        $response->assertStatus(200);
        $this->assertCount(502, $response->json('changes.stores'));
    }

    public function test_push_sync_reports_id_map_for_duplicate_supplier_name()
    {
        $existingSupplier = new \App\Models\Supplier;
        $existingSupplier->name = 'MedPlus Distributors';
        $existingSupplier->user_id = $this->user->id;
        $existingSupplier->store_id = $this->store->id;
        $existingSupplier->save();
        $existingSupplierId = $existingSupplier->id;

        $localSupplierId = (string) \Illuminate\Support\Str::uuid();
        $response = $this->actingAs($this->user)->postJson('/api/v1/app/sync/push', [
            'setup' => true,
            'changes' => [
                [
                    'table_name' => 'suppliers',
                    'operation' => 'INSERT',
                    'record_id' => $localSupplierId,
                    'payload' => [
                        'id' => $localSupplierId,
                        'name' => 'MedPlus Distributors',
                        '_synced' => 0,
                    ],
                ],
            ],
        ]);

        $response->assertStatus(200);
        $response->assertJson([
            'success' => true,
            'id_map' => [
                'suppliers' => [
                    $localSupplierId => $existingSupplierId,
                ],
            ],
        ]);
        $this->assertDatabaseMissing('suppliers', ['id' => $localSupplierId]);
        $this->assertDatabaseCount('suppliers', 1);
    }

    public function test_push_sync_reports_id_map_for_duplicate_username_in_same_store()
    {
        $existingStaff = User::create([
            'first_name' => 'Existing', 'last_name' => 'Staff',
            'username' => 'cashier1',
            'store_id' => $this->store->id,
            'password' => bcrypt('pin1234'),
            'role' => 'sales_staff',
        ]);

        $localUserId = (string) \Illuminate\Support\Str::uuid();
        $response = $this->actingAs($this->user)->postJson('/api/v1/app/sync/push', [
            'setup' => true,
            'changes' => [
                [
                    'table_name' => 'users',
                    'operation' => 'INSERT',
                    'record_id' => $localUserId,
                    'payload' => [
                        'id' => $localUserId,
                        'username' => 'cashier1',
                        'store_id' => $this->store->id,
                        'first_name' => 'New',
                        'last_name' => 'Staff',
                        'pin' => '5678',
                        '_synced' => 0,
                    ],
                ],
            ],
        ]);

        $response->assertStatus(200);
        // Pretended to succeed (matches the id_map-collision pattern used for
        // categories/suppliers above) rather than surfacing in `failed`, so
        // the client's local row gets remapped onto the pre-existing staff
        // account instead of retrying a doomed insert forever.
        $this->assertDatabaseMissing('users', ['id' => $localUserId]);
        $this->assertDatabaseHas('users', ['id' => $existingStaff->id, 'username' => 'cashier1']);
        // Characterization: unlike categories/suppliers, the users collision
        // path records the remap only in push()'s in-request $idMap (used to
        // rewrite foreign keys later in the SAME request) and deliberately
        // does NOT report it back in the response's id_map.
        $this->assertSame([], $response->json('id_map'));
    }

    public function test_push_sync_overrides_insert_to_update_for_a_record_that_already_exists()
    {
        // A device retrying a queued INSERT after the row already landed
        // server-side (e.g. from an earlier attempt that actually succeeded
        // but whose success response never made it back) must not crash on
        // a duplicate-key error - it should fall through to an UPDATE.
        $productId = 'prod_retry_insert';
        DB::table('products')->insert([
            'id' => $productId,
            'user_id' => $this->user->id,
            'name' => 'Original Name',
            '_version' => 1,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $response = $this->actingAs($this->user)->postJson('/api/v1/app/sync/push', [
            'setup' => true,
            'changes' => [
                [
                    'table_name' => 'products',
                    'operation' => 'INSERT',
                    'record_id' => $productId,
                    'payload' => [
                        'id' => $productId,
                        'name' => 'Retried Insert Name',
                        '_synced' => 0,
                    ],
                ],
            ],
        ]);

        $response->assertStatus(200);
        $response->assertJsonCount(0, 'failed');
        $this->assertDatabaseHas('products', [
            'id' => $productId,
            'name' => 'Retried Insert Name',
        ]);
        $this->assertDatabaseCount('products', 1);
    }

    public function test_push_sync_maps_sales_user_id_to_cashier_id()
    {
        $saleId = (string) \Illuminate\Support\Str::uuid();
        $response = $this->actingAs($this->user)->postJson('/api/v1/app/sync/push', [
            'setup' => true,
            'changes' => [
                [
                    'table_name' => 'sales',
                    'operation' => 'INSERT',
                    'record_id' => $saleId,
                    'payload' => [
                        'id' => $saleId,
                        'user_id' => $this->user->id,
                        'total_amount' => 5000,
                        'amount_paid' => 5000,
                        'payment_method' => 'cash',
                        '_synced' => 0,
                    ],
                ],
            ],
        ]);

        $response->assertStatus(200);
        $response->assertJsonCount(0, 'failed');
        $this->assertDatabaseHas('sales', [
            'id' => $saleId,
            'cashier_id' => $this->user->id,
        ]);
    }

    public function test_push_sync_maps_purchase_order_item_client_fields_to_server_columns()
    {
        $supplierId = (string) \Illuminate\Support\Str::uuid();
        DB::table('suppliers')->insert([
            'id' => $supplierId,
            'user_id' => $this->user->id,
            'name' => 'Item Mapping Supplier',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $poId = (string) \Illuminate\Support\Str::uuid();
        DB::table('purchase_orders')->insert([
            'id' => $poId,
            'ordered_by' => $this->user->id,
            'supplier_id' => $supplierId,
            'order_number' => 'PO-ITEM-MAP',
            'status' => 'pending',
            'payment_status' => 'unpaid',
            'order_date' => now()->toDateString(),
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $productId = 'prod_po_item_map';
        DB::table('products')->insert([
            'id' => $productId,
            'user_id' => $this->user->id,
            'name' => 'Mapped Product',
            '_version' => 1,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $itemId = (string) \Illuminate\Support\Str::uuid();
        $response = $this->actingAs($this->user)->postJson('/api/v1/app/sync/push', [
            'setup' => true,
            'changes' => [
                [
                    'table_name' => 'purchase_order_items',
                    'operation' => 'INSERT',
                    'record_id' => $itemId,
                    'payload' => [
                        'id' => $itemId,
                        'po_id' => $poId,
                        'product_id' => $productId,
                        'bulk_quantity' => 5,
                        'units_per_bulk' => 10,
                        'unit_cost' => 100,
                        'subtotal' => 5000,
                        '_synced' => 0,
                    ],
                ],
            ],
        ]);

        if ($response->status() !== 200) {
            dump($response->json());
        }
        $response->assertStatus(200);
        $response->assertJsonCount(0, 'failed');
        $this->assertDatabaseHas('purchase_order_items', [
            'id' => $itemId,
            'purchase_order_id' => $poId,
            'quantity_ordered' => 50, // 5 bulk * 10 units_per_bulk
            'total_cost' => 5000,
        ]);
    }

    // SyncPayloadMapper::map() runs before normalizePushPayload() on the
    // same $payload; quantity_ordered is safe from double-scaling only
    // because normalizePushPayload() unconditionally recomputes it from the
    // still-raw bulk_quantity, rather than building on any value the mapper
    // set. quantity_received has no such recompute — it must be scaled by
    // units_per_bulk exactly once across the two steps, not twice.
    public function test_push_sync_scales_purchase_order_item_quantity_received_by_units_per_bulk_exactly_once()
    {
        $supplierId = (string) \Illuminate\Support\Str::uuid();
        DB::table('suppliers')->insert([
            'id' => $supplierId,
            'user_id' => $this->user->id,
            'name' => 'Partial Receipt Supplier',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $poId = (string) \Illuminate\Support\Str::uuid();
        DB::table('purchase_orders')->insert([
            'id' => $poId,
            'ordered_by' => $this->user->id,
            'supplier_id' => $supplierId,
            'order_number' => 'PO-PARTIAL-RECEIPT',
            'status' => 'pending',
            'payment_status' => 'unpaid',
            'order_date' => now()->toDateString(),
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $productId = 'prod_partial_receipt';
        DB::table('products')->insert([
            'id' => $productId,
            'user_id' => $this->user->id,
            'name' => 'Partially Received Product',
            '_version' => 1,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $itemId = (string) \Illuminate\Support\Str::uuid();
        $response = $this->actingAs($this->user)->postJson('/api/v1/app/sync/push', [
            'setup' => true,
            'changes' => [
                [
                    'table_name' => 'purchase_order_items',
                    'operation' => 'INSERT',
                    'record_id' => $itemId,
                    'payload' => [
                        'id' => $itemId,
                        'po_id' => $poId,
                        'product_id' => $productId,
                        'bulk_quantity' => 10,
                        'units_per_bulk' => 5,
                        'quantity_received' => 6, // 6 of 10 bulk units received
                        'unit_cost' => 100,
                        'subtotal' => 5000,
                        '_synced' => 0,
                    ],
                ],
            ],
        ]);

        $response->assertStatus(200);
        $response->assertJsonCount(0, 'failed');
        $this->assertDatabaseHas('purchase_order_items', [
            'id' => $itemId,
            'purchase_order_id' => $poId,
            'quantity_ordered' => 50, // 10 bulk * 5 units_per_bulk
            'quantity_received' => 30, // 6 bulk * 5 units_per_bulk, scaled once
        ]);
    }

    // push()'s "stale_timestamp" fallback branch (compares updated_at when
    // either side has no _version) IS reachable, contrary to an earlier note
    // here that called it dead code: $modelVersion can indeed never be null
    // (every _version column is `integer default(1)` NOT NULL), but the guard
    // is `$payloadVersion !== null && $modelVersion !== null` — and a payload
    // may simply omit _version. The two tests below characterize both
    // outcomes of that branch; see resolveUpdateConflict()'s docblock in
    // SyncController.php for why the branch must stay.

    public function test_push_sync_rejects_an_older_update_with_no_version_via_the_timestamp_fallback()
    {
        $productId = 'prod_stale_ts';
        DB::table('products')->insert([
            'id' => $productId,
            'user_id' => $this->user->id,
            'name' => 'Server Newer',
            '_version' => 1,
            'created_at' => now()->subDays(2),
            'updated_at' => now(),
        ]);

        $response = $this->actingAs($this->user)->postJson('/api/v1/app/sync/push', [
            'setup' => true,
            'changes' => [
                [
                    'id' => 77,
                    'table_name' => 'products',
                    'operation' => 'UPDATE',
                    'record_id' => $productId,
                    'payload' => [
                        'id' => $productId,
                        'name' => 'Client Older',
                        // No _version at all — forces the timestamp fallback.
                        'updated_at' => now()->subDay()->toDateTimeString(),
                        '_synced' => 0,
                    ],
                ],
            ],
        ]);

        $response->assertStatus(200);
        $response->assertJsonCount(1, 'failed');
        $this->assertSame('stale_timestamp', $response->json('failed.0.reason'));
        $this->assertSame(77, $response->json('failed.0.id'));
        $this->assertSame($productId, $response->json('failed.0.record_id'));
        $this->assertDatabaseHas('products', ['id' => $productId, 'name' => 'Server Newer']);
        // No server-assigned version is reported for a rejected change.
        $this->assertSame([], $response->json('versions'));
    }

    public function test_push_sync_accepts_a_newer_update_with_no_version_via_the_timestamp_fallback()
    {
        $productId = 'prod_fresh_ts';
        DB::table('products')->insert([
            'id' => $productId,
            'user_id' => $this->user->id,
            'name' => 'Server Older',
            '_version' => 4,
            'created_at' => now()->subDays(2),
            'updated_at' => now()->subDay(),
        ]);

        $response = $this->actingAs($this->user)->postJson('/api/v1/app/sync/push', [
            'setup' => true,
            'changes' => [
                [
                    'table_name' => 'products',
                    'operation' => 'UPDATE',
                    'record_id' => $productId,
                    'payload' => [
                        'id' => $productId,
                        'name' => 'Client Newer',
                        'updated_at' => now()->toDateTimeString(),
                        '_synced' => 0,
                    ],
                ],
            ],
        ]);

        $response->assertStatus(200);
        $response->assertJsonCount(0, 'failed');
        $this->assertDatabaseHas('products', ['id' => $productId, 'name' => 'Client Newer']);
        // The legacy path assigns no new version, so nothing is reported back
        // and the stored _version is left exactly as it was.
        $this->assertSame([], $response->json('versions'));
        $this->assertSame(4, (int) DB::table('products')->where('id', $productId)->value('_version'));
    }

    public function test_push_sync_maps_audit_log_fields_and_falls_back_to_the_caller_for_an_unknown_user()
    {
        $unknownUserId = (string) \Illuminate\Support\Str::uuid();

        $response = $this->actingAs($this->user)->postJson('/api/v1/app/sync/push', [
            'setup' => true,
            'changes' => [
                [
                    'table_name' => 'audit_logs',
                    'operation' => 'INSERT',
                    'record_id' => 'local_log_1',
                    'payload' => [
                        'id' => 'local_log_1',
                        'user_id' => $unknownUserId,
                        'action' => 'create_sale',
                        'table_name' => 'sales',
                        'record_id' => 'sale_9',
                        'details' => 'sold 2 items',
                        '_synced' => 0,
                    ],
                ],
            ],
        ]);

        $response->assertStatus(200);
        $response->assertJsonCount(0, 'failed');

        $log = DB::table('activity_logs')->latest('id')->first();
        $this->assertSame($this->user->id, $log->user_id);
        $this->assertSame('create_sale', $log->action);
        $this->assertSame('Action: create_sale on sales', $log->description);
        $properties = json_decode($log->properties, true);
        $this->assertSame('local_log_1', $properties['client_id']);
        $this->assertSame('sales', $properties['table_name']);
        $this->assertSame('sale_9', $properties['record_id']);
        $this->assertSame('sold 2 items', $properties['details']);
    }

    public function test_a_pushed_audit_row_keeps_a_soft_deleted_actor_rather_than_reattributing_it(): void
    {
        // The default User scope excludes trashed rows, so exists() was false
        // for a soft-deleted actor and the row was rewritten to the sync
        // token's owner. For an on-till admin repair that named the STORE
        // OWNER as having run it. See docs/FIXED_BUGS.md A-201.
        $actor = \App\Models\User::create([
            'first_name' => 'Gone',
            'last_name' => 'Admin',
            'email' => 'gone-'.uniqid().'@dumosrx.com',
            'password' => bcrypt('password'),
            'role' => 'platform_admin',
        ]);
        $actorId = $actor->id;
        $actor->delete();

        $response = $this->actingAs($this->user)->postJson('/api/v1/app/sync/push', [
            'setup' => true,
            'changes' => [
                [
                    'table_name' => 'audit_logs',
                    'operation' => 'INSERT',
                    'record_id' => 'local_log_trashed',
                    'payload' => [
                        'id' => 'local_log_trashed',
                        'user_id' => $actorId,
                        'action' => 'ADMIN_TILL_OVERRIDE_CLOCK_LOCKOUT',
                        'table_name' => 'admin_till_sessions',
                        'record_id' => 'sess-1',
                        'details' => '{"admin_email":"gone@dumosrx.com"}',
                        '_synced' => 0,
                    ],
                ],
            ],
        ]);

        $response->assertStatus(200)->assertJsonCount(0, 'failed');

        $log = DB::table('activity_logs')
            ->where('action', 'ADMIN_TILL_OVERRIDE_CLOCK_LOCKOUT')
            ->first();
        $this->assertNotNull($log, 'the audit row should have been inserted');
        $this->assertSame($actorId, $log->user_id);
        $this->assertNotSame($this->user->id, $log->user_id);
    }

    /**
     * push() derives first_name/last_name from a users payload's `name` and
     * now also strips the untranslated `name` key before writing — the
     * server's users table has no `name` column, so leaving it in the
     * payload used to fail the INSERT on that column (see git history for
     * the prior characterization test this replaces). Today's client never
     * sends `name` for users (see test_push_sync_handles_user_insert_without_email),
     * so this only ever affected hand-built/legacy payloads, but it's a real
     * path a hand-built or older-client payload could still hit.
     */
    public function test_push_sync_derives_first_last_name_and_strips_the_unmapped_name_column()
    {
        $userId = (string) \Illuminate\Support\Str::uuid();

        $response = $this->actingAs($this->user)->postJson('/api/v1/app/sync/push', [
            'setup' => true,
            'changes' => [
                [
                    'table_name' => 'users',
                    'operation' => 'INSERT',
                    'record_id' => $userId,
                    'payload' => [
                        'id' => $userId,
                        'name' => 'Ada Lovelace Byron',
                        'username' => 'ada',
                        // A real seeded role slug (see RolesAndPermissionsSeeder) —
                        // this test is about name-splitting, not role handling, but
                        // sanitizeUserSyncPayload() now rejects any role outside the
                        // recognized staff-role allow-list.
                        'role' => 'sales_staff',
                        'pin' => '4321',
                        '_synced' => 0,
                    ],
                ],
            ],
        ]);

        $response->assertStatus(200);
        $response->assertJsonCount(0, 'failed');
        $this->assertDatabaseHas('users', [
            'id' => $userId,
            'first_name' => 'Ada',
            'last_name' => 'Lovelace Byron',
            'username' => 'ada',
        ]);
    }

    public function test_push_sync_generates_a_stable_device_id_when_store_insert_omits_one()
    {
        $storeId = (string) \Illuminate\Support\Str::uuid();
        $response = $this->actingAs($this->user)->postJson('/api/v1/app/sync/push', [
            'setup' => true,
            'changes' => [
                [
                    'table_name' => 'stores',
                    'operation' => 'INSERT',
                    'record_id' => $storeId,
                    'payload' => [
                        'id' => $storeId,
                        'name' => 'Second Register',
                        'user_id' => $this->user->id,
                        '_synced' => 0,
                        // No device_id sent, and no X-Device-Id header either.
                    ],
                ],
            ],
        ]);

        $response->assertStatus(200);
        $response->assertJsonCount(0, 'failed');
        $store = DB::table('stores')->where('id', $storeId)->first();
        $this->assertNotEmpty($store->device_id);
        $this->assertSame("web-client-{$storeId}", $store->device_id);
    }

    public function test_push_sync_store_update_keeps_its_own_device_id_when_the_pushing_device_belongs_to_another_branch()
    {
        $first = \App\Models\Store::create([
            'user_id' => $this->user->id, 'name' => 'Main Branch', 'store_type' => 'pharmacy',
            'store_slug' => 'main-'.\Illuminate\Support\Str::lower(\Illuminate\Support\Str::random(6)), 'device_id' => 'DRX-MAINDEVICE',
        ]);
        $second = \App\Models\Store::create([
            'user_id' => $this->user->id, 'name' => 'Second Branch', 'store_type' => 'general',
            'store_slug' => 'second-'.\Illuminate\Support\Str::lower(\Illuminate\Support\Str::random(6)), 'device_id' => 'WEB-SECONDBRANCH',
        ]);

        $response = $this->actingAs($this->user)->withHeader('X-Device-Id', $first->device_id)
            ->postJson('/api/v1/app/sync/push', [
                'changes' => [[
                    'table_name' => 'stores',
                    'operation' => 'UPDATE',
                    'record_id' => $second->id,
                    'payload' => ['store_type' => 'restaurant', '_version' => 1],
                ]],
            ]);

        $response->assertStatus(200);
        $response->assertJsonCount(0, 'failed');
        $second->refresh();
        $this->assertSame('restaurant', $second->store_type);
        $this->assertSame('WEB-SECONDBRANCH', $second->device_id);
    }

    public function test_push_sync_silently_skips_an_unknown_table_without_failing_the_batch()
    {
        $response = $this->actingAs($this->user)->postJson('/api/v1/app/sync/push', [
            'setup' => true,
            'changes' => [
                [
                    'id' => 1,
                    'table_name' => 'products',
                    'operation' => 'INSERT',
                    'record_id' => 'prod_after_unknown',
                    'payload' => [
                        'id' => 'prod_after_unknown',
                        'name' => 'Comes After Unknown Table',
                        '_synced' => 0,
                    ],
                ],
                [
                    'id' => 2,
                    'table_name' => 'some_table_that_does_not_exist',
                    'operation' => 'INSERT',
                    'record_id' => 'whatever',
                    'payload' => ['id' => 'whatever'],
                ],
            ],
        ]);

        $response->assertStatus(200);
        // Not reported as a failure (see getModelForTable()'s doc comment on
        // the four tables that used to be silently dropped this same way) -
        // an unrecognized table is a server-side gap, not a client error,
        // but it also must not block the rest of the batch from processing.
        $response->assertJsonCount(0, 'failed');
        $this->assertDatabaseHas('products', ['id' => 'prod_after_unknown']);
    }

    public function test_push_sync_handles_delete_operation()
    {
        $productId = 'prod_to_hard_delete';
        DB::table('products')->insert([
            'id' => $productId,
            'user_id' => $this->user->id,
            'name' => 'Will Be Deleted',
            '_version' => 1,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $response = $this->actingAs($this->user)->postJson('/api/v1/app/sync/push', [
            'setup' => true,
            'changes' => [
                [
                    'table_name' => 'products',
                    'operation' => 'DELETE',
                    'record_id' => $productId,
                    // The real client (base-helpers.ts's hardDelete()) always
                    // sends { id } here, never a literal null, even though
                    // this endpoint's own OA doc marks payload nullable. A
                    // genuinely null payload currently crashes push() -
                    // foreach() over null in the payload-mapping stage, which
                    // runs unconditionally before the operation switch even
                    // checks for DELETE - but since no real caller sends
                    // null, this test intentionally matches actual client
                    // behavior rather than the broader (currently unused)
                    // contract the OA doc allows.
                    'payload' => ['id' => $productId],
                ],
            ],
        ]);

        $response->assertStatus(200);
        $response->assertJsonCount(0, 'failed');
        // Products are soft-deletable, so DELETE goes through Eloquent's
        // delete() (a soft delete), not a raw row removal.
        $this->assertSoftDeleted('products', ['id' => $productId]);
    }

    /**
     * Regression test for the sync-push privilege-escalation bug: forceFill()
     * on the UPDATE branch applied a users payload with no column allow-list
     * at all, and authorizeChangeTarget() always permits a caller's own user
     * id — so any authenticated staff/owner could push
     * {"role":"super_admin"} against their own record_id and grant
     * themselves platform-wide access.
     *
     * sanitizeUserSyncPayload() now closes this via a true allow-list: a
     * self-edit (recordId === caller's own id) may only touch a fixed safe
     * self-service field set that never includes `role` at all (see Fix A),
     * so the field is silently dropped from the payload rather than the
     * whole change being rejected - either way the DB-level guarantee is
     * the same: a self-edit sync push can never change the caller's own
     * role.
     */
    public function test_push_sync_rejects_self_promotion_to_super_admin_via_update()
    {
        $response = $this->actingAs($this->user)->postJson('/api/v1/app/sync/push', [
            'setup' => true,
            'changes' => [
                [
                    'table_name' => 'users',
                    'operation' => 'UPDATE',
                    'record_id' => $this->user->id,
                    'payload' => [
                        'id' => $this->user->id,
                        'role' => 'super_admin',
                    ],
                ],
            ],
        ]);

        $response->assertStatus(200);
        $response->assertJsonCount(0, 'failed');
        $this->assertDatabaseHas('users', [
            'id' => $this->user->id,
            'role' => 'admin',
        ]);
    }

    /**
     * Same bug, via the INSERT path: INSERT had no ownership check at all
     * (the record doesn't exist yet to check ownership of), so a payload
     * could mint a brand-new super_admin user outright.
     */
    public function test_push_sync_rejects_inserting_a_new_super_admin_user()
    {
        $newUserId = (string) \Illuminate\Support\Str::uuid();

        $response = $this->actingAs($this->user)->postJson('/api/v1/app/sync/push', [
            'setup' => true,
            'changes' => [
                [
                    'table_name' => 'users',
                    'operation' => 'INSERT',
                    'record_id' => $newUserId,
                    'payload' => [
                        'id' => $newUserId,
                        'first_name' => 'Evil',
                        'last_name' => 'Admin',
                        'username' => 'evil_admin',
                        'pin' => '9999',
                        'role' => 'super_admin',
                    ],
                ],
            ],
        ]);

        $response->assertStatus(200);
        $response->assertJsonCount(1, 'failed');
        $this->assertDatabaseMissing('users', ['id' => $newUserId]);
    }

    /**
     * Same bug, via a raw role_id pointing at the super_admin Role row:
     * hasRole()/hasPermission() both consult the role_id relation, not just
     * the `role` string column, so setting role_id alone (leaving `role`
     * untouched) would otherwise still grant platform-wide access.
     */
    public function test_push_sync_strips_role_id_from_users_payload()
    {
        $superAdminRole = \App\Models\Role::firstOrCreate(
            ['slug' => 'super_admin'],
            ['name' => 'Super Admin']
        );

        $response = $this->actingAs($this->user)->postJson('/api/v1/app/sync/push', [
            'setup' => true,
            'changes' => [
                [
                    'table_name' => 'users',
                    'operation' => 'UPDATE',
                    'record_id' => $this->user->id,
                    'payload' => [
                        'id' => $this->user->id,
                        'role_id' => $superAdminRole->id,
                    ],
                ],
            ],
        ]);

        $response->assertStatus(200);
        $response->assertJsonCount(0, 'failed');
        $this->assertDatabaseHas('users', [
            'id' => $this->user->id,
            'role_id' => null,
        ]);
    }

    /**
     * Same bug, planting a staff account into another tenant's store via an
     * explicit store_id the caller doesn't own.
     */
    public function test_push_sync_rejects_inserting_a_user_into_another_stores_store_id()
    {
        $otherOwner = User::create([
            'first_name' => 'Other', 'last_name' => 'Owner',
            'email' => 'other-owner@dumosrx.com', 'password' => bcrypt('password'),
            'role' => 'admin',
        ]);
        $otherStore = Store::create([
            'user_id' => $otherOwner->id,
            'name' => 'Other Store',
            'store_slug' => 'other-store',
            'device_id' => 'WEB-OTHER',
        ]);

        $newUserId = (string) \Illuminate\Support\Str::uuid();

        $response = $this->actingAs($this->user)->postJson('/api/v1/app/sync/push', [
            'setup' => true,
            'changes' => [
                [
                    'table_name' => 'users',
                    'operation' => 'INSERT',
                    'record_id' => $newUserId,
                    'payload' => [
                        'id' => $newUserId,
                        'first_name' => 'Planted',
                        'last_name' => 'Staff',
                        'username' => 'planted_staff',
                        'pin' => '1234',
                        'role' => 'sales_staff',
                        'store_id' => $otherStore->id,
                    ],
                ],
            ],
        ]);

        $response->assertStatus(200);
        $response->assertJsonCount(1, 'failed');
        $this->assertDatabaseMissing('users', ['id' => $newUserId]);
    }

    /**
     * Regression test for the Fix-A deny-list gap: sanitizeUserSyncPayload()
     * used to only constrain `role`/`store_id` values, leaving every other
     * users column (email/password/pin/etc) freely settable via forceFill()
     * on ANY record the caller's ownership scope covers -
     * resolveAllowedOwnershipScope() deliberately includes the store
     * owner's own id in a staff device's allowed-user-ids so staff can PULL
     * the owner's profile row, which also meant a cashier could PUSH
     * {"email":..., "password":...} against the owner's record_id and take
     * over the billing account. A caller editing a record that isn't their
     * own must now hold manage_staff before any field change is permitted
     * at all - a plain cashier never does, so the whole change is rejected.
     */
    public function test_push_sync_rejects_cashier_editing_owners_email_and_password()
    {
        $cashier = User::create([
            'first_name' => 'Cashier', 'last_name' => 'Staff',
            'username' => 'cashier_attacker',
            'email' => 'cashier@dumosrx.com',
            'store_id' => $this->store->id,
            'password' => bcrypt('pin1234'),
            'role' => 'sales_staff',
        ]);

        $response = $this->actingAs($cashier)->postJson('/api/v1/app/sync/push', [
            'setup' => true,
            'changes' => [
                [
                    'table_name' => 'users',
                    'operation' => 'UPDATE',
                    'record_id' => $this->user->id,
                    'payload' => [
                        'id' => $this->user->id,
                        'email' => 'attacker@x.com',
                        'password' => 'hunter2',
                    ],
                ],
            ],
        ]);

        $response->assertStatus(200);
        $response->assertJsonCount(1, 'failed');
        $this->assertDatabaseHas('users', [
            'id' => $this->user->id,
            'email' => $this->user->email,
        ]);
        $this->assertTrue(\Illuminate\Support\Facades\Hash::check('password', $this->user->fresh()->password));
    }

    /**
     * Regression test for the other Fix-A exploit: $allowedRoles used to
     * permit 'admin' for ANY record regardless of the caller's own
     * privilege level, so a sales_staff cashier could push {"role":"admin"}
     * against their OWN record_id, gain manage_staff, and from there reset
     * the owner's password via PUT /staff/{owner id} (visibleStaffQuery()
     * deliberately includes the owner's own row) - bypassing
     * StaffController's hardening entirely. Self-edits now never touch
     * `role` at all (it's simply not in the self-service allow-list), so
     * the field is dropped and the caller's role never changes.
     */
    public function test_push_sync_rejects_cashier_self_promotion_to_admin()
    {
        $cashier = User::create([
            'first_name' => 'Cashier', 'last_name' => 'Staff',
            'username' => 'cashier_self_promote',
            'email' => 'cashier2@dumosrx.com',
            'store_id' => $this->store->id,
            'password' => bcrypt('pin1234'),
            'role' => 'sales_staff',
        ]);

        $response = $this->actingAs($cashier)->postJson('/api/v1/app/sync/push', [
            'setup' => true,
            'changes' => [
                [
                    'table_name' => 'users',
                    'operation' => 'UPDATE',
                    'record_id' => $cashier->id,
                    'payload' => [
                        'id' => $cashier->id,
                        'role' => 'admin',
                    ],
                ],
            ],
        ]);

        $response->assertStatus(200);
        $this->assertDatabaseHas('users', [
            'id' => $cashier->id,
            'role' => 'sales_staff',
        ]);
        $this->assertFalse($cashier->fresh()->hasPermission('manage_staff'));
    }

    /**
     * Fix A also caps a manage_staff-holding caller's own privilege: they
     * may only grant a role whose permission set is a subset of their own
     * current one, never a lateral-or-up role with MORE permissions. An
     * 'auditor' (manage_inventory, view_reports only - no manage_staff) has
     * no business editing other users at all, but even a role with
     * manage_staff and a narrower permission set than 'admin' must not be
     * able to hand out 'admin'. Exercised here via 'specialist' (a subset
     * of admin's permissions, no manage_staff) attempting to grant 'admin'
     * to another staff record it does NOT own manage_staff for in the first
     * place - the manage_staff gate alone already rejects this, so this
     * documents that expectation rather than reaching the role-privilege
     * comparison itself.
     */
    public function test_push_sync_rejects_role_grant_from_caller_without_manage_staff()
    {
        $specialist = User::create([
            'first_name' => 'Specialist', 'last_name' => 'Staff',
            'username' => 'specialist_staff',
            'email' => 'specialist@dumosrx.com',
            'store_id' => $this->store->id,
            'password' => bcrypt('pin1234'),
            'role' => 'specialist',
        ]);
        $otherStaff = User::create([
            'first_name' => 'Other', 'last_name' => 'Staff',
            'username' => 'other_staff',
            'email' => 'other-staff@dumosrx.com',
            'store_id' => $this->store->id,
            'password' => bcrypt('pin1234'),
            'role' => 'sales_staff',
        ]);

        $response = $this->actingAs($specialist)->postJson('/api/v1/app/sync/push', [
            'setup' => true,
            'changes' => [
                [
                    'table_name' => 'users',
                    'operation' => 'UPDATE',
                    'record_id' => $otherStaff->id,
                    'payload' => [
                        'id' => $otherStaff->id,
                        'role' => 'admin',
                    ],
                ],
            ],
        ]);

        $response->assertStatus(200);
        $response->assertJsonCount(1, 'failed');
        $this->assertDatabaseHas('users', [
            'id' => $otherStaff->id,
            'role' => 'sales_staff',
        ]);
    }

    public function test_push_sync_handles_user_soft_delete_and_restore()
    {
        $staff = User::create([
            'first_name' => 'John',
            'last_name' => 'Doe',
            'username' => 'johndoe',
            'email' => 'johndoe@dumosrx.com',
            'store_id' => $this->store->id,
            'password' => bcrypt('password'),
            'role' => 'sales_staff',
            'is_active' => true,
            '_version' => 1,
        ]);

        // 1. Owner pushes a DELETE operation for this staff member
        $deleteResponse = $this->actingAs($this->user)->postJson('/api/v1/app/sync/push', [
            'setup' => true,
            'changes' => [
                [
                    'table_name' => 'users',
                    'operation' => 'DELETE',
                    'record_id' => $staff->id,
                    'payload' => ['id' => $staff->id],
                ],
            ],
        ]);

        $deleteResponse->assertStatus(200);
        $deleteResponse->assertJsonCount(0, 'failed');

        $staffAfterDelete = User::withTrashed()->find($staff->id);
        $this->assertTrue($staffAfterDelete->trashed());
        $this->assertStringContainsString('johndoe_del_', $staffAfterDelete->username);
        $this->assertStringContainsString('johndoe@dumosrx.com_del_', $staffAfterDelete->email);

        $pullAfterDelete = $this->actingAs($this->user)->postJson('/api/v1/app/sync/pull', [
            'last_synced' => [],
        ]);
        $pullAfterDelete->assertOk();
        $pulledUsers = collect($pullAfterDelete->json('changes.users'));
        $pulledStaff = $pulledUsers->firstWhere('id', $staff->id);
        $this->assertNotNull($pulledStaff, 'Soft-deleted staff member must be included in pull sync');
        $this->assertSame(1, $pulledStaff['_deleted']);

        $serverVersion = $staffAfterDelete->_version;

        // 2. Owner pushes an UPDATE operation to restore the staff member
        $restoreResponse = $this->actingAs($this->user)->postJson('/api/v1/app/sync/push', [
            'setup' => true,
            'changes' => [
                [
                    'table_name' => 'users',
                    'operation' => 'UPDATE',
                    'record_id' => $staff->id,
                    'payload' => [
                        'id' => $staff->id,
                        '_deleted' => 0,
                        'is_active' => 0,
                        'username' => 'johndoe',
                        'email' => 'johndoe@dumosrx.com',
                        '_version' => $serverVersion,
                    ],
                ],
            ],
        ]);

        $restoreResponse->assertStatus(200);
        $restoreResponse->assertJsonCount(0, 'failed');

        $staffAfterRestore = User::find($staff->id);
        $this->assertNotNull($staffAfterRestore);
        $this->assertFalse($staffAfterRestore->trashed());
        $this->assertFalse((bool) $staffAfterRestore->is_active);
        $this->assertEquals('johndoe', $staffAfterRestore->username);
        $this->assertEquals('johndoe@dumosrx.com', $staffAfterRestore->email);
    }

    public function test_push_sync_accepts_damage_stock_movement_with_null_stock_batch_id()
    {
        $productId = (string) \Illuminate\Support\Str::uuid();
        $movementId = (string) \Illuminate\Support\Str::uuid();

        DB::table('products')->insert([
            'id' => $productId,
            'store_id' => $this->store->id,
            'user_id' => $this->user->id,
            'name' => 'Spot Sourced Medicine',
            '_version' => 1,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $payload = [
            'changes' => [
                [
                    'table_name' => 'stock_movements',
                    'operation' => 'INSERT',
                    'record_id' => $movementId,
                    'payload' => [
                        'id' => $movementId,
                        'product_id' => $productId,
                        'stock_batch_id' => null,
                        'movement_type' => 'adjustment',
                        'quantity' => -1,
                        'unit_cost' => 4500.00,
                        'total_cost' => 4500.00,
                        'reason' => 'Damage — Customer return discarded: Broken',
                        'performed_by' => $this->user->id,
                        'store_id' => $this->store->id,
                        '_version' => 1,
                    ],
                ],
            ],
        ];

        $response = $this->actingAs($this->user)->postJson('/api/v1/app/sync/push', $payload);
        $response->assertStatus(200);
        $response->assertJsonCount(0, 'failed');

        $movement = DB::table('stock_movements')->where('id', $movementId)->first();
        $this->assertNotNull($movement);
        $this->assertNull($movement->stock_batch_id);
        $this->assertEquals(-1, $movement->quantity);
        $this->assertEquals('4500.00', $movement->unit_cost);
        $this->assertEquals('Damage — Customer return discarded: Broken', $movement->reason);
    }

    public function test_pull_sync_unpacks_audit_log_table_name_record_id_and_details()
    {
        $auditId = (string) \Illuminate\Support\Str::uuid();
        $productId = (string) \Illuminate\Support\Str::uuid();
        $detailsJson = json_encode(['name' => 'Amoxicillin 500mg', 'selling_price' => 1200]);

        $push = $this->actingAs($this->user)->postJson('/api/v1/app/sync/push', [
            'changes' => [
                [
                    'table_name' => 'audit_logs',
                    'operation' => 'INSERT',
                    'record_id' => $auditId,
                    'payload' => [
                        'id' => $auditId,
                        'user_id' => $this->user->id,
                        'store_id' => $this->store->id,
                        'action' => 'UPDATE',
                        'table_name' => 'products',
                        'record_id' => $productId,
                        'details' => $detailsJson,
                        'created_at' => now()->toIso8601String(),
                    ],
                ],
            ],
        ]);
        $push->assertStatus(200)->assertJsonCount(0, 'failed');

        \App\Models\ActivityLog::create([
            'user_id' => $this->user->id,
            'store_id' => $this->store->id,
            'action' => 'TILL_RELINK_CODE_ISSUED',
            'description' => 'Issued till re-link code for Front Till',
            'properties' => ['device_id' => 'DRX-123'],
        ]);

        $pull = $this->actingAs($this->user)->postJson('/api/v1/app/sync/pull', []);
        $pull->assertStatus(200);

        $pulledLogs = collect($pull->json('changes.audit_logs'));
        $clientRow = $pulledLogs->firstWhere('record_id', $productId);
        $this->assertNotNull($clientRow);
        $this->assertSame($auditId, $clientRow['id']);
        $this->assertSame('products', $clientRow['table_name']);
        $this->assertSame($productId, $clientRow['record_id']);
        $this->assertSame($detailsJson, $clientRow['details']);

        $serverRow = $pulledLogs->firstWhere('action', 'TILL_RELINK_CODE_ISSUED');
        $this->assertNotNull($serverRow);
        $decoded = json_decode($serverRow['details'], true);
        $this->assertSame('Issued till re-link code for Front Till', $decoded['description']);
        $this->assertSame('DRX-123', $decoded['device_id']);
    }
}
