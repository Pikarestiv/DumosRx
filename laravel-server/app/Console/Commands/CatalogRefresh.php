<?php

namespace App\Console\Commands;

use App\Services\Catalog\CatalogObservationRefresher;
use App\Services\Catalog\CatalogRunService;
use Illuminate\Console\Command;

class CatalogRefresh extends Command
{
    protected $signature = 'catalog:refresh {--reconcile : Compare every product against its stored observation}';

    protected $description = 'Refresh read-only catalog observations from store products';

    public function handle(CatalogObservationRefresher $refresher, CatalogRunService $runs): int
    {
        if (! config('catalog.refresh_enabled')) {
            $this->error('Catalog refresh is disabled (CATALOG_REFRESH_ENABLED is off).');

            return self::FAILURE;
        }

        if ($runs->hasActiveRun(['refresh', 'reconcile'])) {
            $this->info('A catalog refresh is already running from the Catalog data panel; skipping.');

            return self::SUCCESS;
        }

        $stats = $refresher->refresh((bool) $this->option('reconcile'));
        $this->info("Stores: {$stats->stores}, upserted: {$stats->upserted}, tombstoned: {$stats->tombstoned}, failed: {$stats->failedStores}.");

        return $stats->failedStores > 0 ? self::FAILURE : self::SUCCESS;
    }
}
