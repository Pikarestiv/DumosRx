<?php

namespace App\Console\Commands;

use App\Models\Store;
use App\Models\Storefront;
use App\Support\ReservedStoreSlugs;
use Illuminate\Console\Command;

class ListReservedStoreSlugs extends Command
{
    protected $signature = 'stores:reserved-slugs';

    protected $description = 'Read-only: list stores and storefronts whose slug is a reserved subdomain name';

    public function handle(): int
    {
        $stores = Store::withTrashed()->whereIn('store_slug', ReservedStoreSlugs::ALL)->get(['id', 'name', 'store_slug']);
        $storefronts = Storefront::withTrashed()->whereIn('slug', ReservedStoreSlugs::ALL)->get(['id', 'name', 'slug']);

        if ($stores->isEmpty() && $storefronts->isEmpty()) {
            $this->info('No store or storefront holds a reserved slug.');

            return self::SUCCESS;
        }

        $this->table(['table', 'id', 'name', 'slug'], [
            ...$stores->map(fn (Store $s) => ['stores', $s->id, $s->name, $s->store_slug]),
            ...$storefronts->map(fn (Storefront $s) => ['storefronts', $s->id, $s->name, $s->slug]),
        ]);

        return self::SUCCESS;
    }
}
