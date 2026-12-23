<?php

namespace App\Console\Commands;

use App\Models\InventoryUnit;
use App\Services\Units\UnitIdentityService;
use Illuminate\Console\Command;

class SettleInventoryUnits extends Command
{
    protected $signature = 'inventory-units:settle {--limit=2000}';

    protected $description = 'Retry identity settlement for devices still waiting for the cloud check.';

    public function handle(UnitIdentityService $identity): int
    {
        $ids = InventoryUnit::whereNull('identity_status')->orderBy('created_at')->limit((int) $this->option('limit'))->pluck('id');
        foreach ($ids->chunk(100) as $chunk) {
            $identity->settleUnits($chunk->values()->all());
        }
        $this->info("Settled {$ids->count()} pending device(s).");

        return self::SUCCESS;
    }
}
