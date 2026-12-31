<?php

namespace Tests\Feature\Catalog;

use App\Models\ActivityLog;
use App\Models\Catalog\CatalogAuditLog;
use App\Models\Store;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

class CatalogAuditMigrateLegacyTest extends TestCase
{
    use RefreshDatabase;

    private User $admin;

    /** @var list<ActivityLog> */
    private array $legacy;

    /** @var list<int> */
    private array $kept;

    protected function setUp(): void
    {
        parent::setUp();
        $this->admin = User::create(['first_name' => 'Ada', 'last_name' => 'Admin', 'email' => 'admin@dumosrx.com', 'password' => bcrypt('x'), 'role' => 'super_admin']);
        $store = Store::create(['user_id' => $this->admin->id, 'name' => 'Store A', 'store_slug' => 'store-a', 'device_id' => 'WEB-STORE-A']);
        $this->legacy = [
            $this->log('CATALOG_SAME', null, ['decision_id' => 'd-1', 'type' => 'same'], '2026-12-20 10:00:00'),
            $this->log('CATALOG_REVERT', null, ['decision_id' => 'd-1', 'type' => 'same', 'batch_id' => 'b-1'], '2026-12-21 11:30:00'),
        ];
        $this->kept = [
            $this->log('CATALOG_SAME', $store->id, ['type' => 'same'], '2026-12-20 10:00:00')->id,
            $this->log('LOGIN', null, null, '2026-12-20 10:00:00')->id,
            $this->log('catalog_same', null, null, '2026-12-20 10:00:00')->id,
            $this->log('XCATALOG_SAME', null, null, '2026-12-20 10:00:00')->id,
        ];
    }

    private function log(string $action, ?string $storeId, ?array $properties, string $at): ActivityLog
    {
        $log = ActivityLog::create(['user_id' => $this->admin->id, 'store_id' => $storeId, 'action' => $action, 'description' => 'Catalog decision', 'properties' => $properties]);
        DB::table('activity_logs')->where('id', $log->id)->update(['created_at' => $at, 'updated_at' => $at]);

        return $log;
    }

    private function activitySnapshot(): array
    {
        return DB::table('activity_logs')->orderBy('id')->get()->map(fn ($r) => (array) $r)->all();
    }

    public function test_dry_run_reports_the_count_and_writes_nothing(): void
    {
        $before = $this->activitySnapshot();

        $this->artisan('catalog:audit-migrate-legacy')
            ->expectsOutputToContain('2 legacy catalog activity rows')
            ->assertSuccessful();

        $this->assertSame($before, $this->activitySnapshot());
        $this->assertSame(0, CatalogAuditLog::count());
    }

    public function test_apply_moves_only_platform_catalog_rows_and_is_idempotent(): void
    {
        $this->artisan('catalog:audit-migrate-legacy', ['--apply' => true])->assertSuccessful();

        $this->assertEqualsCanonicalizing($this->kept, ActivityLog::pluck('id')->all());
        $moved = CatalogAuditLog::orderBy('created_at')->get();
        $this->assertSame([
            ['CATALOG_SAME', $this->admin->id, 'catalog_decision', 'd-1', null, ['decision_id' => 'd-1', 'type' => 'same'], '2026-12-20 10:00:00'],
            ['CATALOG_REVERT', $this->admin->id, 'catalog_decision', 'd-1', 'b-1', ['decision_id' => 'd-1', 'type' => 'same', 'batch_id' => 'b-1'], '2026-12-21 11:30:00'],
        ], $moved->map(fn ($r) => [$r->action, $r->actor_id, $r->subject_type, $r->subject_id, $r->batch_id, $r->properties, $r->created_at->toDateTimeString()])->all());

        $after = [$this->activitySnapshot(), CatalogAuditLog::orderBy('id')->get()->toArray()];
        $this->artisan('catalog:audit-migrate-legacy', ['--apply' => true])
            ->expectsOutputToContain('0 legacy catalog activity rows')
            ->assertSuccessful();
        $this->assertSame($after, [$this->activitySnapshot(), CatalogAuditLog::orderBy('id')->get()->toArray()]);
    }

    public function test_apply_rolls_back_when_a_copy_fails(): void
    {
        $before = $this->activitySnapshot();
        CatalogAuditLog::creating(function () {
            static $calls = 0;
            if (++$calls === 2) {
                throw new \RuntimeException('boom');
            }
        });

        try {
            $this->artisan('catalog:audit-migrate-legacy', ['--apply' => true])->run();
        } catch (\RuntimeException) {
        }

        $this->assertSame($before, $this->activitySnapshot());
        $this->assertSame(0, CatalogAuditLog::count());
    }
}
