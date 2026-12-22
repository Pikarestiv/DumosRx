<?php

namespace App\Console\Commands;

use App\Services\OnlineOrders\OnlineOrderRecoveryService;
use Illuminate\Console\Command;

class AlertOrphanedOnlineOrderSales extends Command
{
    protected $signature = 'storefront:alert-orphaned-sales';

    protected $description = 'Tell owners and managers once about each fulfilled online order whose sale never reached the cloud.';

    public function handle(OnlineOrderRecoveryService $recovery): int
    {
        $this->info('Alerted '.$recovery->alertOrphans().' orphaned online-order sale(s).');

        return self::SUCCESS;
    }
}
