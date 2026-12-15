<?php

namespace App\Console\Commands;

use App\Services\Catalog\NafdacCatalogImportService;
use App\Models\NafdacProduct;
use Illuminate\Console\Command;

class ImportNafdacCatalog extends Command
{
    protected $signature = 'catalog:import-nafdac
        {path? : Path to the Greenbook JSON export}
        {--full : Mark every product missing from the file Withdrawn}
        {--force : Allow --full when the file holds under 80% of the current catalog}';

    protected $description = 'Import or refresh the NAFDAC Greenbook reference catalog from JSON';

    public function handle(NafdacCatalogImportService $importer): int
    {
        $path = $this->argument('path');
        if (! is_string($path) || $path === '') {
            $matches = glob(base_path('../refs/untracked/nafdac_greenbook_*.json')) ?: [];
            rsort($matches);
            $path = $matches[0] ?? '';
        }

        if ($path === '' || ! is_file($path) || ! is_readable($path)) {
            $this->error('Greenbook JSON file not found or not readable. Pass an explicit path.');

            return self::FAILURE;
        }

        $raw = file_get_contents($path);
        if (! is_string($raw)) {
            $this->error("Failed to read {$path}");

            return self::FAILURE;
        }

        $decoded = json_decode($raw, true);
        unset($raw);

        if (! is_array($decoded) || ($decoded !== [] && ! array_is_list($decoded))) {
            $this->error("Invalid JSON list in {$path}");

            return self::FAILURE;
        }

        $markMissingWithdrawn = (bool) $this->option('full');
        $existing = NafdacProduct::where('status', '!=', 'Withdrawn')->count();
        if ($markMissingWithdrawn && ! $this->option('force') && count($decoded) < $existing * 0.8) {
            $this->error('File has '.count($decoded)." records against {$existing} active products; --full would withdraw too many. Re-run with --force if intended.");

            return self::FAILURE;
        }

        $result = $importer->importRecords($decoded, $markMissingWithdrawn);
        $this->info("Imported {$result['imported']} NAFDAC records ({$result['unchanged']} unchanged, {$result['skipped']} skipped), version {$result['version']}.");

        return self::SUCCESS;
    }
}
