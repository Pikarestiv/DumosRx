<?php

namespace App\Services\Admin\StoreActivity;

use App\Models\ActivityLog;
use App\Models\Store;

class StoreActivityEvents
{
    public const GENERIC_ACTIONS = ['INSERT', 'UPDATE', 'DELETE', 'HARD_DELETE'];

    public const HIDDEN_ACTIONS = ['CLIENT_API_ERROR', 'LOGOUT'];

    public const CHILD_TABLES = [
        'sale_items', 'sale_item_batches', 'sale_services', 'stock_movements', 'stock_batches',
        'loyalty_transactions', 'purchase_order_items', 'return_items',
    ];

    public const CORRELATED_ANCHOR_TABLES = ['sales', 'stock_audits'];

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
            $action === 'SALE_RETURN' => self::kind('return', 'sales', 'return'),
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

    private static function kind(string $type, string $kind, string $key): array
    {
        return ['type' => $type, 'kind' => $kind, 'key' => $key];
    }

    public function describe(array $groups, Store $store, string $timezone, bool $withMoney): array
    {
        return array_map(function (array $group) use ($timezone) {
            $rows = $group['rows'];
            $newest = $rows[0];
            $oldest = end($rows);
            $count = $this->count($group);

            return [
                'id' => $group['type'].':'.$newest->id,
                'type' => $group['type'],
                'kind' => $group['kind'],
                'icon' => self::ICONS[$group['type']],
                'title' => $this->title($group, $count),
                'detail' => null,
                'count' => $count,
                'start_time' => $oldest->created_at->copy()->setTimezone($timezone)->format('H:i'),
                'end_time' => count($rows) > 1 ? $newest->created_at->copy()->setTimezone($timezone)->format('H:i') : null,
                'first_at' => $oldest->created_at->copy()->utc()->toIso8601String(),
                'last_at' => $newest->created_at->copy()->utc()->toIso8601String(),
            ];
        }, $groups);
    }

    private function count(array $group): int
    {
        if ($group['type'] === 'sign_in_failed') {
            return array_sum(array_map(fn (ActivityLog $row) => max(1, (int) $row->occurrence_count), $group['rows']));
        }

        return count($group['rows']);
    }

    private function title(array $group, int $count): string
    {
        $first = $group['rows'][0];

        return match ($group['type']) {
            'sales' => self::plural($count, 'sale'),
            'return' => self::plural($count, 'return'),
            'stock_count' => 'Stock count, '.self::plural($count, 'product').' changed',
            'stock_received' => 'Stock received',
            'stock_moved' => $count === 1 ? self::STOCK_MOVES[$first->action] : "{$count} stock changes",
            'prices_changed' => self::plural($count, 'price').' changed',
            'products_changed' => self::plural($count, 'product').' changed',
            'signed_in' => 'Signed in',
            'sign_in_failed' => self::plural($count, 'failed sign-in'),
            'staff' => $count === 1 ? self::STAFF_TITLES[$first->action] : "{$count} staff account changes",
            'admin' => self::ADMIN_TITLES[$first->action],
            default => str_starts_with($group['key'], 'described:') ? $first->description : self::plural($count, 'other change'),
        };
    }

    private static function plural(int $count, string $noun): string
    {
        return $count.' '.$noun.($count === 1 ? '' : 's');
    }
}
