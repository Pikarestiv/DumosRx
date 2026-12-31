<?php

namespace App\Console\Commands;

use App\Services\Catalog\CatalogMatchService;
use App\Services\Catalog\CatalogRunService;
use Illuminate\Console\Command;

class CatalogRebuild extends Command
{
    protected $signature = 'catalog:rebuild';

    protected $description = 'Rebuild all catalog matches from stored observations and decisions';

    public function handle(CatalogMatchService $matcher, CatalogRunService $runs): int
    {
        if (! config('catalog.refresh_enabled')) {
            $this->error('Catalog rebuild is disabled (CATALOG_REFRESH_ENABLED is off).');

            return self::FAILURE;
        }

        if ($runs->hasActiveRun(['rebuild'])) {
            $this->info('A catalog rebuild is already running from the Catalog data panel; skipping.');

            return self::SUCCESS;
        }

        $matcher->rebuild();
        $this->info('Catalog matches rebuilt.');

        return self::SUCCESS;
    }
}
