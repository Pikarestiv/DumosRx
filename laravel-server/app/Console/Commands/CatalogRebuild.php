<?php

namespace App\Console\Commands;

use App\Services\Catalog\CatalogMatchService;
use Illuminate\Console\Command;

class CatalogRebuild extends Command
{
    protected $signature = 'catalog:rebuild';

    protected $description = 'Rebuild all catalog matches from stored observations and decisions';

    public function handle(CatalogMatchService $matcher): int
    {
        if (! config('catalog.refresh_enabled')) {
            $this->error('Catalog rebuild is disabled (CATALOG_REFRESH_ENABLED is off).');

            return self::FAILURE;
        }

        $matcher->rebuild();
        $this->info('Catalog matches rebuilt.');

        return self::SUCCESS;
    }
}
