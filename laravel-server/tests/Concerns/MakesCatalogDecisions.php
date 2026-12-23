<?php

namespace Tests\Concerns;

use App\Models\Catalog\CatalogDecision;
use App\Models\User;
use App\Services\Catalog\CatalogDecisionService;
use Illuminate\Support\Facades\DB;
use InvalidArgumentException;

trait MakesCatalogDecisions
{
    use AssertsStoreTablesUntouched {
        guardedStoreTables as allGuardedStoreTables;
        assertStoreTablesUntouched as assertOtherStoreTablesUntouched;
    }

    private ?User $admin = null;

    protected function guardedStoreTables(): array
    {
        return array_values(array_diff($this->allGuardedStoreTables(), ['activity_logs']));
    }

    protected function assertStoreTablesUntouched(callable $action): void
    {
        $before = $this->activityRows();

        $this->assertOtherStoreTablesUntouched($action);

        $after = $this->activityRows();
        $this->assertSame($before, array_intersect_key($after, $before), 'An existing activity_logs row was modified.');
        foreach (array_diff_key($after, $before) as $row) {
            $this->assertNull($row['store_id'], 'Catalog activity rows must be platform scoped.');
            $this->assertStringStartsWith('CATALOG_', $row['action']);
        }
    }

    /** @return array<string, array<string, mixed>> */
    private function activityRows(): array
    {
        return DB::table('activity_logs')->get()->mapWithKeys(fn ($row) => [(string) $row->id => (array) $row])->all();
    }

    protected function admin(): string
    {
        $this->admin ??= User::create(['first_name' => 'Ada', 'last_name' => 'Admin', 'email' => 'catalog-admin@dumosrx.com', 'password' => bcrypt('x'), 'role' => 'super_admin']);

        return $this->admin->id;
    }

    protected function decisions(): CatalogDecisionService
    {
        return app(CatalogDecisionService::class);
    }

    protected function assertRejected(callable $operation): void
    {
        $before = CatalogDecision::orderBy('id')->get()->toArray();
        try {
            $operation();
            $this->fail('Expected the operation to be rejected.');
        } catch (InvalidArgumentException) {
            $this->assertSame($before, CatalogDecision::orderBy('id')->get()->toArray());
        }
    }
}
