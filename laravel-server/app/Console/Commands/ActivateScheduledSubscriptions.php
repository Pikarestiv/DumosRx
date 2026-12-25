<?php

namespace App\Console\Commands;

use App\Models\Subscription;
use Illuminate\Console\Command;

class ActivateScheduledSubscriptions extends Command
{
    protected $signature = 'subscriptions:activate-scheduled';

    protected $description = 'Mark scheduled subscriptions whose start_date has arrived as active';

    public function handle(): int
    {
        $activated = Subscription::activateDue();

        $this->info("Activated {$activated} scheduled subscription(s).");

        return self::SUCCESS;
    }
}
