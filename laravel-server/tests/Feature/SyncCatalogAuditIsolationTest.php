<?php

namespace Tests\Feature;

use App\Models\ActivityLog;
use App\Models\Store;
use App\Models\SystemConfig;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\Concerns\BuildsCatalogEntries;
use Tests\Concerns\MakesCatalogDecisions;
use Tests\TestCase;

class SyncCatalogAuditIsolationTest extends TestCase
{
    use BuildsCatalogEntries;
    use MakesCatalogDecisions;
    use RefreshDatabase;

    private User $owner;

    private User $staff;

    private Store $store;

    protected function setUp(): void
    {
        parent::setUp();
        $this->owner = User::create(['first_name' => 'Owner', 'last_name' => 'A', 'email' => 'owner@dumosrx.com', 'password' => bcrypt('x'), 'role' => 'store_owner']);
        $this->store = Store::create(['user_id' => $this->owner->id, 'name' => 'Store A', 'store_slug' => 'store-a', 'device_id' => 'WEB-STORE-A']);
        $this->staff = User::create(['first_name' => 'Staff', 'last_name' => 'A', 'email' => 'staff@dumosrx.com', 'password' => bcrypt('x'), 'role' => 'sales_staff', 'store_id' => $this->store->id]);
        SystemConfig::setVal('subscription_plans', ['tiers' => ['free' => ['features' => ['cloud_sync' => true], 'limits' => ['stores' => -1]]]]);
        $this->withoutMiddleware();
    }

    private function auditActions(User $as, array $lastSynced): array
    {
        $response = $this->actingAs($as)->withHeader('X-Store-Id', $this->store->id)
            ->postJson('/api/v1/app/sync/pull', ['last_synced' => $lastSynced]);
        $response->assertOk();

        return collect($response->json('changes.audit_logs'))->pluck('action')->sort()->values()->all();
    }

    public function test_store_devices_never_pull_platform_catalog_audit_rows(): void
    {
        $decision = $this->decisions()->ignore($this->key($this->observe('a')), $this->admin());
        $catalogRow = ActivityLog::where('action', 'CATALOG_IGNORE')->sole();
        $this->assertSame([null, $decision->id], [$catalogRow->store_id, $catalogRow->properties['decision_id']]);
        ActivityLog::create(['user_id' => $this->owner->id, 'store_id' => $this->store->id, 'action' => 'PRODUCT_UPDATED', 'description' => 'Store row']);

        foreach ([$this->owner, $this->staff] as $user) {
            foreach ([[], ['audit_logs' => now()->subHour()->toIso8601String()]] as $lastSynced) {
                $this->assertSame(['PRODUCT_UPDATED'], $this->auditActions($user, $lastSynced), "{$user->role} pull ".json_encode($lastSynced));
            }
        }
    }
}
