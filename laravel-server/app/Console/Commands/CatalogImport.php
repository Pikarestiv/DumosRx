<?php

namespace App\Console\Commands;

use App\Models\Catalog\CatalogImport as Import;
use App\Services\Catalog\CatalogImportService;
use Illuminate\Console\Command;

class CatalogImport extends Command
{
    protected $signature = 'catalog:import {source : suggestions|nafdac|undo} {--path= : Seed JSON path} {--import= : Import id to undo}';

    protected $description = 'Import the global product catalog from suggestions or NAFDAC, or undo an import';

    public function handle(CatalogImportService $service): int
    {
        if (app()->environment('production') && ! config('catalog.refresh_enabled')) {
            $this->error('Catalog imports are disabled in production (CATALOG_REFRESH_ENABLED is off).');

            return self::FAILURE;
        }

        switch ($this->argument('source')) {
            case 'suggestions':
                $import = $service->importSuggestions($this->option('path') ?: database_path('seeders/data/suggestions.json'));
                break;
            case 'nafdac':
                $import = $service->importNafdac();
                break;
            case 'undo':
                $import = Import::find($this->option('import'));
                if ($import === null) {
                    $this->error('Pass --import=<id> of an existing import.');

                    return self::FAILURE;
                }
                $service->undo($import);
                $this->info("Undid import {$import->id}.");

                return self::SUCCESS;
            default:
                $this->error('Source must be suggestions, nafdac or undo.');

                return self::FAILURE;
        }

        $this->info("Import {$import->id} created {$import->rows()->count()} records.");

        return self::SUCCESS;
    }
}
