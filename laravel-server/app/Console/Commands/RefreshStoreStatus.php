<?php

namespace App\Console\Commands;

use App\Models\Store;
use App\Services\Admin\StoreStatus\StoreStatusSnapshotWriter;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Log;

class RefreshStoreStatus extends Command
{
    protected $signature = 'stores:refresh-status {--store= : Refresh only this store id} {--dry-run : Compute and count without writing} {--stale-minutes= : Skip stores refreshed within this many minutes}';

    protected $description = 'Recompute every store\'s cached status and sync level in store_status_snapshots.';

    public function handle(StoreStatusSnapshotWriter $writer): int
    {
        $dryRun = (bool) $this->option('dry-run');
        $done = 0;
        $failed = 0;
        $byStatus = [];

        Store::withTrashed()
            ->when($this->option('store'), fn ($query, $id) => $query->whereKey($id))
            ->when($this->option('stale-minutes'), fn ($query, $minutes) => $query->where(
                fn ($stale) => $stale->whereDoesntHave('statusSnapshot')
                    ->orWhereHas('statusSnapshot', fn ($snapshot) => $snapshot->where('computed_at', '<', now()->subMinutes((int) $minutes))),
            ))
            ->chunkById((int) config('store_status.refresh_chunk'), function ($stores) use ($writer, $dryRun, &$done, &$failed, &$byStatus) {
                foreach ($stores as $store) {
                    try {
                        $values = $dryRun ? $writer->snapshotValues($store) : $writer->refresh($store)->getAttributes();
                        $byStatus[$values['operating_status']] = ($byStatus[$values['operating_status']] ?? 0) + 1;
                        $done++;
                    } catch (\Throwable $e) {
                        $failed++;
                        Log::warning('stores:refresh-status skipped a store', ['store_id' => $store->id, 'error' => $e->getMessage()]);
                    }
                }
            });

        ksort($byStatus);
        $breakdown = implode(', ', array_map(fn ($status, $count) => "{$status}: {$count}", array_keys($byStatus), $byStatus));
        $this->info(($dryRun ? 'Dry run: ' : 'Refreshed ')."{$done} store(s), {$failed} failed. {$breakdown}");

        return $failed > 0 ? self::FAILURE : self::SUCCESS;
    }
}
