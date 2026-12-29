<?php

namespace App\Console\Commands;

use App\Services\Catalog\CatalogRetailDryRun as RetailDryRun;
use Illuminate\Console\Command;

class CatalogRetailDryRun extends Command
{
    protected $signature = 'catalog:retail-dry-run {--limit=25 : Sample rows per outcome} {--json : Print the result as JSON}';

    protected $description = 'Read-only report of which possible catalog matches the retail matching pathway would group (never groups anything)';

    public function handle(RetailDryRun $dryRun): int
    {
        $limit = max(0, (int) $this->option('limit'));
        $result = $dryRun->run($limit);

        if ($this->option('json')) {
            $this->line((string) json_encode($result, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));

            return self::SUCCESS;
        }

        $this->info('Catalog retail matching dry run (read-only, nothing is grouped).');
        $this->table(['Measure', 'Count'], [
            ['Total possible', $result['total_possible']],
            ['Eligible (retail-shaped)', $result['eligible']],
            ['Would group', $result['would_group']],
            ['Would stay possible', $result['would_stay_possible']],
        ]);
        $this->table(['Stays possible because', 'Count'], array_map(fn (string $reason, int $count) => [$reason, $count], array_keys($result['reasons']), $result['reasons']));
        foreach ($result['samples'] as $outcome => $rows) {
            if ($rows !== []) {
                $this->line("Samples: {$outcome}");
                $this->table(['Store', 'Observation', 'Candidate family'], array_map(fn (array $row) => [$row['store_name'] ?? '-', $row['observation_name'] ?? '-', $row['candidate_family_name'] ?? '-'], $rows));
            }
        }

        return self::SUCCESS;
    }
}
