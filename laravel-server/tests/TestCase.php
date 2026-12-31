<?php

namespace Tests;

use App\Support\SchemaTables;
use Illuminate\Foundation\Testing\TestCase as BaseTestCase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

abstract class TestCase extends BaseTestCase
{
    protected function setUp(): void
    {
        parent::setUp();

        if (app()->environment('production') || env('APP_ENV') === 'production') {
            throw new \RuntimeException('SAFETY VIOLATION: Automated tests cannot execute in a production environment.');
        }

        if (config('database.default') === 'sqlite' && config('database.connections.sqlite.database') !== ':memory:') {
            throw new \RuntimeException('SAFETY VIOLATION: SQLite database must be :memory: during tests.');
        }
    }

    protected function deleteCommittedStore(string $storeId): void
    {
        foreach (SchemaTables::names() as $table) {
            if (! in_array($table, ['stores', 'users'], true) && Schema::hasColumn($table, 'store_id')) {
                DB::table($table)->where('store_id', $storeId)->delete();
            }
        }

        DB::table('stores')->where('id', $storeId)->delete();
    }
}
