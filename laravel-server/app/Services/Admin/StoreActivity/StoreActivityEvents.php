<?php

namespace App\Services\Admin\StoreActivity;

use App\Models\ActivityLog;
use App\Models\Store;
use App\Support\CurrencyTotals;

class StoreActivityEvents
{
    public const GENERIC_ACTIONS = ['INSERT', 'UPDATE', 'DELETE', 'HARD_DELETE'];

    public const HIDDEN_ACTIONS = ['CLIENT_API_ERROR', 'LOGOUT'];

    public const CHILD_TABLES = [
        'sale_items', 'sale_item_batches', 'sale_services', 'stock_movements', 'stock_batches',
        'loyalty_transactions', 'purchase_order_items', 'return_items', 'return_services',
    ];

    private const RETURN_FOLLOW_UPS = ['sales', 'customers', 'prescriptions', 'prescription_items'];

    public const CORRELATED_ANCHOR_TABLES = ['sales', 'stock_audits'];

    private const ACTORS_SHOWN = 3;

    private const STOCK_MOVES = [
        'STOCK_ADJUSTMENT' => 'Stock adjusted', 'STOCK_EXPIRED' => 'Stock marked expired', 'STOCK_DAMAGED' => 'Stock marked damaged',
    ];

    private const ADMIN_TITLES = [
        'ADMIN_IMPERSONATION' => 'Used as this store', 'ADMIN_IMPERSONATION_END' => 'Stopped using as this store',
        'ACCOUNT_SUSPENSION' => 'Store suspended', 'ACCOUNT_UNSUSPENSION' => 'Store unsuspended',
        'ADMIN_ONBOARDING_LINK_ISSUED' => 'Set-up link issued', 'ADMIN_ONBOARDING_LINK_USED' => 'Set-up link used',
        'ADMIN_DEMO_LINK_ISSUED' => 'Demo link issued', 'ADMIN_DEMO_LINK_USED' => 'Demo link used',
        'TILL_RELINK_CODE_ISSUED_BY_ADMIN' => 'Till relink code issued', 'ADMIN_SYNC_DEVICE_FORGOTTEN' => 'Device forgotten on the Sync tab',
        'STORE_ARCHIVED' => 'Store archived', 'STORE_RESTORED' => 'Store restored',
    ];

    private const STAFF_TITLES = [
        'INSERT' => 'Staff account added', 'UPDATE' => 'Staff account changed', 'DELETE' => 'Staff account removed',
        'HARD_DELETE' => 'Staff account removed', 'PIN_CHANGED' => 'PIN changed',
    ];

    private const ICONS = [
        'sales' => 'sale', 'return' => 'sale', 'stock_count' => 'stock', 'stock_received' => 'stock', 'stock_moved' => 'stock',
        'prices_changed' => 'edit', 'products_changed' => 'edit', 'signed_in' => 'person', 'sign_in_failed' => 'alert',
        'staff' => 'person', 'admin' => 'person', 'other' => 'plus',
    ];

    public static function classify(ActivityLog $row): array
    {
        $action = $row->action;
        $table = $row->getAttribute('table_ref');
        $generic = in_array($action, self::GENERIC_ACTIONS, true);
        $actor = 'u:'.$row->user_id;

        return match (true) {
            $action === 'INSERT' && $table === 'sales' => self::kind('sales', 'sales', 'sales'),
            $action === 'SALE_RETURN', $action === 'UPDATE' && in_array($table, self::RETURN_FOLLOW_UPS, true) => self::kind('return', 'sales', 'return:'.$actor),
            $action === 'INSERT' && $table === 'stock_audits' => self::kind('stock_count', 'stock', 'stock_count:'.($row->correlation_id ?? $actor)),
            $action === 'RECEIVE_PO' => self::kind('stock_received', 'stock', 'stock_received:'.$row->id),
            isset(self::STOCK_MOVES[$action]) => self::kind('stock_moved', 'stock', 'stock_moved:'.$actor),
            $action === 'UPDATE' && $table === 'products' => self::kind('products_changed', 'stock', 'products_changed:'.$actor),
            $action === 'LOGIN' => self::kind('signed_in', 'people', 'signed_in:'.$row->id),
            $action === 'LOGIN_FAILED' => self::kind('sign_in_failed', 'people', 'sign_in_failed'),
            $action === 'PIN_CHANGED' || ($generic && $table === 'users') => self::kind('staff', 'people', 'staff:'.$actor),
            isset(self::ADMIN_TITLES[$action]) => self::kind('admin', 'people', 'admin:'.$row->id),
            ! $generic && $row->description && ! str_starts_with($row->description, 'Action: ') => self::kind('other', 'other', 'described:'.$row->id),
            default => self::kind('other', 'other', 'other:'.$actor),
        };
    }

    public static function settle(array $group): array
    {
        $returns = $group['type'] === 'return' && collect($group['rows'])->contains('action', 'SALE_RETURN');

        return $group['type'] === 'return' && ! $returns ? ['type' => 'other', 'kind' => 'other'] + $group : $group;
    }

    private static function isPinChange(array $group): bool
    {
        $rows = collect($group['rows']);

        return $rows->contains('action', 'PIN_CHANGED') && $rows->every(fn (ActivityLog $row) => $row->action === 'PIN_CHANGED'
            || ($row->action === 'UPDATE' && $row->getAttribute('record_ref') === $row->user_id));
    }

    private static function kind(string $type, string $kind, string $key): array
    {
        return ['type' => $type, 'kind' => $kind, 'key' => $key];
    }

    public function describe(array $groups, Store $store, string $timezone, bool $withMoney): array
    {
        $lookups = StoreActivityLookups::for($groups);

        return array_map(function (array $group) use ($lookups, $store, $timezone, $withMoney) {
            $rows = $group['rows'];
            $newest = $rows[0];
            $oldest = end($rows);
            $type = $this->refinedType($group, $lookups);
            $count = $this->count($group);
            $event = [
                'id' => $type.':'.$newest->id,
                'type' => $type,
                'kind' => $group['kind'],
                'icon' => self::ICONS[$type],
                'title' => $this->title(['type' => $type] + $group, $count, $lookups),
                'detail' => $this->detail($group, $lookups),
                'count' => $count,
                'start_time' => $oldest->created_at->copy()->setTimezone($timezone)->format('H:i'),
                'end_time' => count($rows) > 1 ? $newest->created_at->copy()->setTimezone($timezone)->format('H:i') : null,
                'first_at' => $oldest->created_at->copy()->utc()->toIso8601String(),
                'last_at' => $newest->created_at->copy()->utc()->toIso8601String(),
            ];

            if ($withMoney && $type === 'sales') {
                $total = array_sum(array_map(fn (array $sale) => $sale['voided'] ? 0 : $sale['total'], $this->sales($group, $lookups)));
                $event['total'] = CurrencyTotals::format($store->currency, $total);
                $event['total_raw'] = $total;
            }

            return $event;
        }, $groups);
    }

    private function refinedType(array $group, StoreActivityLookups $lookups): string
    {
        if ($group['type'] !== 'products_changed') {
            return $group['type'];
        }

        $allPrices = collect($group['rows'])->every(fn (ActivityLog $row) => array_key_exists('selling_price', $lookups->details[$row->id] ?? []));

        return $allPrices ? 'prices_changed' : 'products_changed';
    }

    private function sales(array $group, StoreActivityLookups $lookups): array
    {
        return array_values(array_filter(array_map(fn (ActivityLog $row) => $lookups->sales[$row->getAttribute('record_ref')] ?? null, $group['rows'])));
    }

    private function count(array $group): int
    {
        if ($group['type'] === 'sign_in_failed') {
            return array_sum(array_map(fn (ActivityLog $row) => max(1, (int) $row->occurrence_count), $group['rows']));
        }

        $only = match (true) {
            $group['type'] === 'return' => 'SALE_RETURN',
            $group['type'] === 'staff' && self::isPinChange($group) => 'PIN_CHANGED',
            default => null,
        };

        return $only ? collect($group['rows'])->where('action', $only)->count() : count($group['rows']);
    }

    private function title(array $group, int $count, StoreActivityLookups $lookups): string
    {
        $first = $group['rows'][0];

        return match ($group['type']) {
            'sales' => $this->salesTitle($group, $count, $lookups),
            'return' => self::plural($count, 'return'),
            'stock_count' => 'Stock count, '.self::plural($count, 'product').' changed',
            'stock_received' => $this->receivedTitle($lookups->details[$first->id] ?? []),
            'stock_moved' => $count === 1 ? self::STOCK_MOVES[$first->action] : "{$count} stock changes",
            'prices_changed' => self::plural($count, 'price').' changed',
            'products_changed' => self::plural($count, 'product').' changed',
            'signed_in' => ($lookups->users[$first->user_id]['full'] ?? 'Someone').' signed in',
            'sign_in_failed' => self::plural($count, 'failed sign-in'),
            'staff' => match (true) {
                self::isPinChange($group) => 'PIN changed'.($count > 1 ? " {$count} times" : ''),
                $count === 1 => self::STAFF_TITLES[$first->action],
                default => "{$count} staff account changes",
            },
            'admin' => self::ADMIN_TITLES[$first->action],
            default => str_starts_with($group['key'], 'described:') ? $first->description : self::plural($count, 'other change'),
        };
    }

    private function salesTitle(array $group, int $count, StoreActivityLookups $lookups): string
    {
        $voided = count(array_filter($this->sales($group, $lookups), fn (array $sale) => $sale['voided']));

        return self::plural($count, 'sale').($voided > 0 ? ", {$voided} voided" : '');
    }

    private function receivedTitle(array $details): string
    {
        $items = $details['total_items'] ?? null;

        return is_numeric($items) ? 'Stock received, '.self::plural((int) $items, 'product') : 'Stock received';
    }

    private function detail(array $group, StoreActivityLookups $lookups): ?string
    {
        $first = $group['rows'][0];

        return match ($group['type']) {
            'signed_in', 'sign_in_failed' => null,
            'admin' => $lookups->users[$first->user_id]['full'] ?? 'Someone',
            'stock_received' => implode(', from ', array_filter([
                $this->actors($group, $lookups), $lookups->suppliers[$first->getAttribute('record_ref')] ?? null,
            ])),
            default => $this->actors($group, $lookups),
        };
    }

    private function actors(array $group, StoreActivityLookups $lookups): string
    {
        $counts = array_count_values(array_map(fn (ActivityLog $row) => (string) $row->user_id, $group['rows']));
        $name = fn (string $id) => ($lookups->users[$id]['first'] ?? '') ?: 'Someone';

        if (count($counts) === 1) {
            return $name((string) array_key_first($counts));
        }

        arsort($counts);
        $shown = array_map(fn ($id, int $n) => $name((string) $id).' '.$n, array_keys($counts), $counts);
        $extra = count($shown) - self::ACTORS_SHOWN;

        return implode(', ', array_slice($shown, 0, self::ACTORS_SHOWN)).($extra > 0 ? " +{$extra} more" : '');
    }

    private static function plural(int $count, string $noun): string
    {
        return $count.' '.$noun.($count === 1 ? '' : 's');
    }
}
