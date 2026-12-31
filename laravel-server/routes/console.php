<?php

use Illuminate\Foundation\Inspiring;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Schedule;

Artisan::command('inspire', function () {
    $this->comment(Inspiring::quote());
})->purpose('Display an inspiring quote');

Schedule::command('funnel:remind')->daily();
Schedule::command('storefront:rebuild-if-dirty')->everyFifteenMinutes();
Schedule::command('storefront:rebuild-if-dirty --include-scheduled')
    ->dailyAt(config('storefront_entitlements.scheduled_rebuild.time'))
    ->timezone(config('storefront_entitlements.scheduled_rebuild.timezone'))
    ->withoutOverlapping();
Schedule::command('storefront:sync-subaccount-fees')->everyFifteenMinutes();
Schedule::command('storefront:refresh-featured')->dailyAt('23:00')->timezone('Africa/Lagos')->withoutOverlapping();
Schedule::command('summary:end-of-day')->dailyAt('21:00')->timezone('Africa/Lagos');
Schedule::command('admin:send-daily-summary')->dailyAt('08:00')->timezone('Africa/Lagos');
Schedule::command('backups:prune')->dailyAt('03:00');
Schedule::command('storefront:sweep-payment-intents')->hourly();
Schedule::command('storefront:expire-unpaid-orders')->everyFiveMinutes()->withoutOverlapping();
Schedule::command('storefront:alert-orphaned-sales')->everyFiveMinutes()->withoutOverlapping();
Schedule::command('inventory-units:settle')->everyFiveMinutes()->withoutOverlapping();
Schedule::command('inventory-units:sold-twice-summary')->dailyAt('21:30')->timezone('Africa/Lagos')->withoutOverlapping();
Schedule::command('subscriptions:activate-scheduled')->everyFiveMinutes()->withoutOverlapping();
Schedule::command('subscriptions:expire')->dailyAt('02:00');
Schedule::command('stores:refresh-status --stale-minutes=55')->hourly()->withoutOverlapping(50);
Schedule::command('subscriptions:remind')->dailyAt('10:00')->timezone('Africa/Lagos')->withoutOverlapping();
Schedule::command('sync:prune-failures')->dailyAt('03:30');
Schedule::command('sanctum:prune-expired --hours=24')->dailyAt('04:00');
Schedule::command('product-images:prune-orphans')->dailyAt('04:30');
Schedule::command('backups:database')->dailyAt('23:00')->timezone('Africa/Lagos')->withoutOverlapping();
Schedule::command('catalog:refresh')->everyFifteenMinutes()->withoutOverlapping()->when(fn () => config('catalog.refresh_enabled'));
Schedule::command('catalog:refresh --reconcile')->dailyAt('02:30')->withoutOverlapping()->when(fn () => config('catalog.refresh_enabled'));
Schedule::command('wrapped:send --all')
    ->cron('0-10 0 1 1 *')
    ->timezone('Africa/Lagos')
    ->when(fn () => now('Africa/Lagos')->year === 2027)
    ->withoutOverlapping();
