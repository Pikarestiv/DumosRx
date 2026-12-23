<?php

namespace App\Console\Commands;

use App\Models\InventoryUnit;
use App\Models\InventoryUnitConflict;
use App\Models\Store;
use App\Services\Units\SoldTwiceIncidents;
use Illuminate\Console\Command;

/** Past SoldTwiceIncidents::DAILY_EMAIL_CAP incidents a day, the rest go out in one summary per store (device-tracking design 6.11). */
class SoldTwiceDailySummary extends Command
{
    protected $signature = 'inventory-units:sold-twice-summary';

    protected $description = 'Email one summary of the sold-twice incidents beyond the daily cap.';

    public function handle(SoldTwiceIncidents $incidents): int
    {
        $sent = 0;
        $today = InventoryUnitConflict::where('type', InventoryUnitConflict::TYPE_SOLD_TWICE)->where('detected_at', '>=', now()->startOfDay())
            ->orderBy('detected_at')->get()->groupBy('owner_user_id');

        foreach ($today as $ownerIncidents) {
            $overflow = $ownerIncidents->slice(SoldTwiceIncidents::DAILY_EMAIL_CAP);
            if ($overflow->isEmpty()) {
                continue;
            }
            $units = InventoryUnit::withTrashed()->whereIn('id', $overflow->pluck('holder_unit_id'))->with('product:id,name')->get()->keyBy('id');
            foreach ($overflow->groupBy(fn ($i) => $units->get($i->holder_unit_id)?->store_id) as $storeId => $group) {
                $store = $storeId ? Store::find($storeId) : null;
                if (! $store) {
                    continue;
                }
                $lines = $group->map(function ($i) use ($units) {
                    $unit = $units->get($i->holder_unit_id);
                    $label = $unit?->imei_1 ? "IMEI {$unit->imei_1}" : 'S/N '.($unit->serial_number ?? '?');

                    return "- {$label} ({$unit?->product?->name})";
                })->implode("\n");
                $incidents->send($store, "{$group->count()} more devices were recorded as sold twice today:\n{$lines}", 'Devices sold twice today');
                $sent++;
            }
        }
        $this->info("Sent {$sent} summary email(s).");

        return self::SUCCESS;
    }
}
