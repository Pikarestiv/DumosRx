<?php

namespace App\Services\Admin;

use App\Support\SchemaTables;
use App\Support\SyncRowStamp;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Removes what a purge's force-deleted users leave behind without relying on declared foreign keys.
 * Rules and why: docs/ADMIN_STORE_LIFECYCLE.md, "Rows keyed to a purged user".
 */
class PurgedUserRowSweeper
{
    /** @var array<string, list<string>> Columns the schema declares ON DELETE SET NULL against users. */
    public const POINTER_COLUMNS = [
        'users' => ['account_manager_id', 'referred_by_id', 'registered_by_id'],
        'coupons' => ['created_by', 'assigned_to_user_id'],
        'referral_credit_transactions' => ['referred_user_id'],
        'audit_sessions' => ['active_user_id'],
    ];

    /** @var array<string, string> Tables naming a user through a column other than user_id. */
    public const USER_COLUMN_ALIASES = [
        'purchase_orders' => 'ordered_by',
        'stock_movements' => 'performed_by',
    ];

    /** @var array<string, array<string, string|list<string>>> Parent table to [child table => column(s) naming the parent]; children are swept depth first. */
    public const CHILDREN = [
        'sales' => ['sale_items' => 'sale_id', 'sale_services' => 'sale_id', 'returns' => 'sale_id'],
        'sale_items' => ['sale_item_batches' => 'sale_item_id'],
        'returns' => ['return_items' => 'return_id', 'return_services' => 'return_id'],
        'prescriptions' => ['prescription_items' => 'prescription_id'],
        'purchase_orders' => ['purchase_order_items' => 'purchase_order_id'],
        'customers' => [
            'customer_payments' => 'customer_id',
            'loyalty_transactions' => 'customer_id',
            'held_transactions' => 'customer_id',
        ],
        'suppliers' => [
            'supplier_payments' => 'supplier_id',
            'purchase_orders' => 'supplier_id',
        ],
        'products' => [
            'stock_batches' => 'product_id',
            'stock_movements' => 'product_id',
            'audit_session_items' => 'product_id',
            'return_items' => 'product_id',
            'prescription_items' => 'product_id',
            'storefront_trimmed_listings' => 'product_id',
            'product_addons' => ['parent_product_id', 'addon_product_id'],
        ],
    ];

    /** Tenant business data with a user_id and no store_id: removed only when the whole tenant goes. */
    private const TENANT_TABLES_WITHOUT_STORE = ['vendors'];

    /**
     * @param  list<string>  $userIds
     * @param  list<string>  $storeScopedTables  Tables carrying store_id.
     * @param  list<string>  $skipTables  Tables the caller clears itself.
     * @param  array<string, int>  $removed
     */
    public function sweep(array $userIds, bool $wholeTenantGone, array $storeScopedTables, array $skipTables, array &$removed): void
    {
        if ($userIds === []) {
            return;
        }

        foreach (SchemaTables::names() as $table) {
            if (in_array($table, $skipTables, true)) {
                continue;
            }

            $userColumn = self::USER_COLUMN_ALIASES[$table] ?? (in_array('user_id', Schema::getColumnListing($table), true) ? 'user_id' : null);
            if ($userColumn === null) {
                continue;
            }

            $isStoreScoped = in_array($table, $storeScopedTables, true);
            $isTenantData = $isStoreScoped || in_array($table, self::TENANT_TABLES_WITHOUT_STORE, true);
            if ($isTenantData && ! $wholeTenantGone) {
                continue;
            }

            $query = DB::table($table)->whereIn($userColumn, $userIds);
            if ($isStoreScoped) {
                $query->whereNull('store_id');
            }
            if (isset(self::CHILDREN[$table])) {
                $this->sweepChildren($table, (clone $query)->pluck('id')->all(), $removed);
            }

            $this->count($removed, $table, $query->delete());
        }

        $this->clearPointers($userIds);
    }

    /**
     * Deletes every descendant of $parentIds in $parentTable, per CHILDREN. Does not delete the parents.
     *
     * @param  list<string>  $parentIds
     * @param  array<string, int>  $removed
     */
    public function sweepChildren(string $parentTable, array $parentIds, array &$removed): void
    {
        if ($parentIds === []) {
            return;
        }

        foreach (self::CHILDREN[$parentTable] ?? [] as $childTable => $columnOrColumns) {
            if (! Schema::hasTable($childTable)) {
                continue;
            }

            $columns = (array) $columnOrColumns;
            $scope = function ($query) use ($columns, $parentIds): void {
                $query->where(function ($nested) use ($columns, $parentIds): void {
                    foreach ($columns as $index => $column) {
                        if ($index === 0) {
                            $nested->whereIn($column, $parentIds);
                        } else {
                            $nested->orWhereIn($column, $parentIds);
                        }
                    }
                });
            };

            if (isset(self::CHILDREN[$childTable])) {
                $childQuery = DB::table($childTable);
                $scope($childQuery);
                $this->sweepChildren($childTable, $childQuery->pluck('id')->all(), $removed);
            }

            $deleteQuery = DB::table($childTable);
            $scope($deleteQuery);
            $this->count($removed, $childTable, $deleteQuery->delete());
        }
    }

    /** @param array<string, int> $removed */
    private function count(array &$removed, string $table, int $count): void
    {
        if ($count > 0) {
            $removed[$table] = ($removed[$table] ?? 0) + $count;
        }
    }

    /** @param list<string> $userIds */
    private function clearPointers(array $userIds): void
    {
        foreach (self::POINTER_COLUMNS as $table => $columns) {
            $columns = Schema::hasTable($table) ? array_values(array_filter($columns, fn ($c) => Schema::hasColumn($table, $c))) : [];
            if ($columns === []) {
                continue;
            }

            $rows = DB::table($table)->where(fn ($q) => array_map(fn ($c) => $q->orWhereIn($c, $userIds), $columns));
            if ($table === 'users') {
                $rows->whereNotIn('id', $userIds);
            }
            $rowIds = $rows->pluck('id')->all();
            if ($rowIds === []) {
                continue;
            }

            foreach ($columns as $column) {
                DB::table($table)->whereIn('id', $rowIds)->whereIn($column, $userIds)->update([$column => null]);
            }

            DB::table($table)->whereIn('id', $rowIds)->update(SyncRowStamp::for($table));
        }
    }
}
