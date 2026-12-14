<?php

namespace App\Console\Commands;

use App\Services\Catalog\NafdacCatalogImportService;
use Illuminate\Console\Command;

class ImportNafdacCatalog extends Command
{
    protected $signature = 'catalog:import-nafdac {path? : Path to the Greenbook JSON export}';

    protected $description = 'Import or refresh the NAFDAC Greenbook reference catalog from JSON';

    public function handle(NafdacCatalogImportService $importer): int
    {
        $path = $this->argument('path');
        if (! is_string($path) || $path === '') {
            $matches = glob(base_path('../refs/untracked/nafdac_greenbook_*.json')) ?: [];
            rsort($matches);
            $path = $matches[0] ?? '';
        }

        if ($path === '' || ! is_file($path)) {
            $this->error('Greenbook JSON file not found. Pass an explicit path.');

            return self::FAILURE;
        }

        $raw = file_get_contents($path);
        $decoded = is_string($raw) ? json_decode($raw, true) : null;
        if (! is_array($decoded)) {
            $this->error("Invalid JSON in {$path}");

            return self::FAILURE;
        }

        $result = $importer->importRecords($decoded);
        $this->info("Imported {$result['imported']} NAFDAC records ({$result['unchanged']} unchanged, {$result['skipped']} skipped), version {$result['version']}.");

        return self::SUCCESS;
    }
}
