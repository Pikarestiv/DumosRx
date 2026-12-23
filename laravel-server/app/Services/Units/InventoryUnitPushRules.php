<?php

namespace App\Services\Units;

use App\Models\InventoryUnit;
use App\Models\User;
use App\Services\OnlineOrders\OnlineOrderActor;
use Illuminate\Support\Facades\DB;

/**
 * Push-time rules for devices (device-tracking design 7.7 and 8). Device rows are otherwise always
 * accepted; identity is settled after the per-change loop, never refused here.
 * One instance per push request.
 */
class InventoryUnitPushRules
{
    private const REGISTRATION_KEYS = ['receive_purchase_orders', 'adjust_stock_counts', 'manage_products'];

    /** @var array<string, true> */
    private array $touched = [];

    public function normalize(string $table, array $payload): array
    {
        if ($table !== 'inventory_units') {
            return $payload;
        }
        foreach (InventoryUnit::SERVER_OWNED as $field) {
            unset($payload[$field]);
        }
        foreach (['imei_1', 'imei_2'] as $column) {
            if (array_key_exists($column, $payload)) {
                $payload[$column] = UnitIdentifiers::imei($payload[$column]);
            }
        }
        if (array_key_exists('serial_number', $payload)) {
            $payload['serial_number'] = UnitIdentifiers::serial($payload['serial_number']);
        }

        return $payload;
    }

    public function refusal(string $table, string $operation, array $payload, ?string $recordId, ?User $user, array $allowedStoreIds): ?string
    {
        if ($table === 'stock_movements' && $operation === 'INSERT') {
            return $this->movementRefusal($payload, $user, $allowedStoreIds);
        }
        if ($table !== 'inventory_units' || ! $recordId) {
            return null;
        }

        $stored = InventoryUnit::withTrashed()->find($recordId);
        if ($operation === 'INSERT' && ! $stored) {
            if (UnitIdentifiers::keys($payload) === []) {
                return 'invalid';
            }
            $via = $payload['registered_via'] ?? null;
            $needs = in_array($via, ['pos', 'return'], true) ? ['process_sales'] : ($via === 'transfer' ? ['request_stock_transfers', 'approve_stock_transfers', ...self::REGISTRATION_KEYS] : self::REGISTRATION_KEYS);

            return $this->holdsAny($user, $needs) ? null : 'permission_denied';
        }
        if (! $stored) {
            return null;
        }
        if ($operation === 'DELETE') {
            if (! $this->holdsAny($user, ['edit_batch_details'])) {
                return 'permission_denied';
            }

            return DB::table('stock_movements')->where('inventory_unit_id', $recordId)->exists() ? 'unit_has_history' : null;
        }
        foreach (InventoryUnit::IMMUTABLE as $column) {
            if (array_key_exists($column, $payload) && $payload[$column] !== null && (string) $payload[$column] !== (string) $stored->{$column}) {
                return 'forbidden';
            }
        }
        $editsIdentity = UnitIdentifiers::keys(array_merge($stored->only(['imei_1', 'imei_2', 'serial_number']), array_intersect_key($payload, array_flip(['imei_1', 'imei_2', 'serial_number'])))) !== UnitIdentifiers::keys($stored);

        return $editsIdentity && ! $this->holdsAny($user, ['edit_batch_details']) ? 'permission_denied' : null;
    }

    public function remember(string $table, array $payload, ?string $recordId): void
    {
        if ($table === 'inventory_units' && $recordId) {
            $this->touched[$recordId] = true;
        }
        if ($table === 'stock_movements' && is_string($payload['inventory_unit_id'] ?? null)) {
            $this->touched[$payload['inventory_unit_id']] = true;
        }
    }

    /** @return list<string> */
    public function touchedUnitIds(): array
    {
        return array_keys($this->touched);
    }

    private function movementRefusal(array $payload, ?User $user, array $allowedStoreIds): ?string
    {
        $unitId = $payload['inventory_unit_id'] ?? null;
        if (($payload['movement_type'] ?? null) === 'unit_attribution' && ! $this->holdsAny($user, ['adjust_stock_counts'])) {
            return 'permission_denied';
        }
        if (! is_string($unitId) || $unitId === '' || $allowedStoreIds === []) {
            return null;
        }
        $unitStoreId = InventoryUnit::withTrashed()->whereKey($unitId)->value('store_id');

        return $unitStoreId !== null && ! in_array($unitStoreId, $allowedStoreIds, true) ? 'forbidden' : null;
    }

    private function holdsAny(?User $user, array $permissions): bool
    {
        if (! $user) {
            return false;
        }
        foreach ($permissions as $permission) {
            if (OnlineOrderActor::holds($user, $permission)) {
                return true;
            }
        }

        return false;
    }
}
