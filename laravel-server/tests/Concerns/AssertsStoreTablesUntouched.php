<?php

namespace Tests\Concerns;

use App\Http\Controllers\Api\App\SyncController;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

trait AssertsStoreTablesUntouched
{
    /**
     * @return list<string>
     */
    protected function guardedStoreTables(): array
    {
        $sync = app(SyncController::class);

        $physical = collect([...SyncController::PULL_TABLES, 'product_addons', 'stores'])
            ->map(fn (string $name) => ($model = $sync->getModelForTable($name)) ? (new $model)->getTable() : $name)
            ->unique()
            ->filter(fn (string $table) => Schema::hasTable($table));

        return $physical->values()->all();
    }

    protected function assertStoreTablesUntouched(callable $action): void
    {
        $before = $this->storeTableFingerprints();

        $action();

        $this->assertSame($before, $this->storeTableFingerprints(), 'A store table was modified.');
    }

    /**
     * @return array<string, string>
     */
    private function storeTableFingerprints(): array
    {
        $fingerprints = [];

        foreach ($this->guardedStoreTables() as $table) {
            $query = DB::table($table);
            $key = collect(Schema::getColumns($table))->pluck('name')->first(fn ($c) => $c === 'id');
            $rows = ($key ? $query->orderBy($key) : $query)->get()
                ->map(fn ($row) => serialize((array) $row))
                ->sort()
                ->values();
            $fingerprints[$table] = md5($rows->implode("\n"));
        }

        return $fingerprints;
    }
}
