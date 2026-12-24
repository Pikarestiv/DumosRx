<?php

namespace App\Console\Commands;

use App\Models\Catalog\CatalogAuditLog;
use App\Services\Catalog\CatalogAudit;
use Illuminate\Console\Command;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

class CatalogAuditMigrateLegacy extends Command
{
    protected $signature = 'catalog:audit-migrate-legacy {--apply : Copy the rows into catalog_audit_logs and delete the originals}';

    protected $description = 'Move legacy platform-scoped CATALOG_ activity_logs rows into catalog_audit_logs (dry run by default)';

    public function handle(): int
    {
        $rows = $this->legacyRows();
        $this->info("{$rows->count()} legacy catalog activity rows found.");

        if (! $this->option('apply')) {
            $this->line('Dry run: nothing was changed. Re-run with --apply to move them.');

            return self::SUCCESS;
        }

        DB::transaction(function () use ($rows) {
            foreach ($rows as $row) {
                $properties = $row->properties === null ? null : json_decode($row->properties, true);
                CatalogAuditLog::create([
                    'actor_id' => $row->user_id,
                    'action' => $row->action,
                    'subject_type' => isset($properties['decision_id']) ? CatalogAudit::SUBJECT_DECISION : null,
                    'subject_id' => $properties['decision_id'] ?? null,
                    'batch_id' => $properties['batch_id'] ?? null,
                    'properties' => $properties,
                    'created_at' => $row->created_at,
                ]);
            }
            DB::table('activity_logs')->whereIn('id', $rows->pluck('id'))->delete();
        });
        $this->info("Moved {$rows->count()} rows.");

        return self::SUCCESS;
    }

    /** @return Collection<int, \stdClass> */
    private function legacyRows(): Collection
    {
        return DB::table('activity_logs')
            ->whereNull('store_id')
            ->where('action', 'like', 'CATALOG%')
            ->orderBy('id')
            ->get()
            ->filter(fn ($row) => str_starts_with($row->action, 'CATALOG_'))
            ->values();
    }
}
