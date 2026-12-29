<?php

namespace App\Services\Admin\StoreActivity;

use App\Models\ActivityLog;
use App\Models\Sale;
use App\Models\User;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

class StoreActivityLookups
{
    private const CHUNK = 500;

    public array $users = [];

    public array $sales = [];

    public array $details = [];

    public array $suppliers = [];

    public static function for(array $groups): self
    {
        $lookups = new self;
        $rows = collect($groups)->flatMap(fn (array $group) => $group['rows']);
        $ofType = fn (array $types) => collect($groups)->whereIn('type', $types)->flatMap(fn (array $group) => $group['rows']);

        $lookups->users = self::chunked($rows->pluck('user_id')->filter()->unique(), fn ($ids) => User::withTrashed()
            ->whereIn('id', $ids)->get(['id', 'first_name', 'last_name'])
            ->mapWithKeys(fn (User $u) => [$u->id => ['first' => trim((string) $u->first_name), 'full' => trim("{$u->first_name} {$u->last_name}")]]));

        $lookups->sales = self::chunked($ofType(['sales'])->pluck('record_ref')->filter()->unique(), fn ($ids) => Sale::withTrashed()
            ->whereIn('id', $ids)->get(['id', 'total_amount', 'deleted_at'])
            ->mapWithKeys(fn (Sale $s) => [$s->id => ['total' => (float) $s->total_amount, 'voided' => $s->trashed()]]));

        $lookups->details = self::chunked($ofType(['stock_received', 'products_changed'])->pluck('id'), fn ($ids) => ActivityLog::query()
            ->whereIn('id', $ids)->get(['id', 'properties'])
            ->mapWithKeys(fn (ActivityLog $log) => [$log->id => self::details($log->properties)]));

        $lookups->suppliers = self::chunked($ofType(['stock_received'])->pluck('record_ref')->filter()->unique(), fn ($ids) => DB::table('purchase_orders')
            ->join('suppliers', 'suppliers.id', '=', 'purchase_orders.supplier_id')
            ->whereIn('purchase_orders.id', $ids)
            ->pluck('suppliers.name', 'purchase_orders.id'));

        return $lookups;
    }

    private static function chunked(Collection $ids, callable $load): array
    {
        return $ids->values()->chunk(self::CHUNK)->reduce(fn (array $carry, Collection $chunk) => $carry + $load($chunk->values()->all())->all(), []);
    }

    private static function details(?array $properties): array
    {
        $details = $properties['details'] ?? null;
        $decoded = is_string($details) ? json_decode($details, true) : $details;

        return is_array($decoded) ? $decoded : [];
    }
}
