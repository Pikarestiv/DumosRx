<?php

namespace Tests\Concerns;

use App\Models\Catalog\CatalogDecision;
use App\Models\User;
use App\Services\Catalog\CatalogDecisionService;
use InvalidArgumentException;

trait MakesCatalogDecisions
{
    use AssertsStoreTablesUntouched;

    private ?User $admin = null;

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
