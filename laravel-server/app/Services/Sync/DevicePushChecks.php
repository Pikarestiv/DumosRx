<?php

namespace App\Services\Sync;

use App\Models\User;
use App\Services\OnlineOrders\OnlineOrderDuplicateSaleGuard;
use App\Services\Units\InventoryUnitPushRules;
use App\Services\Units\UnitIdentityService;
use Illuminate\Http\Request;

/** The per-change push checks added for online orders and devices, kept out of SyncController. One instance per push. */
class DevicePushChecks
{
    private readonly OnlineOrderDuplicateSaleGuard $duplicateSales;

    private readonly InventoryUnitPushRules $units;

    public function __construct()
    {
        $this->duplicateSales = new OnlineOrderDuplicateSaleGuard;
        $this->units = new InventoryUnitPushRules;
    }

    public function normalize(string $table, array $payload): array
    {
        return $this->units->normalize($table, $payload);
    }

    /** The refusal reason for this change, or null to carry on. */
    public function refusal(array $change, array $payload, ?string $recordId, Request $request, ?User $user, bool $isSuperAdmin, array $allowedStoreIds, ?string $storeId): ?string
    {
        if ($user && ! $isSuperAdmin) {
            $reason = $this->units->refusal($change['table_name'], $change['operation'], $payload, $recordId, $user, $allowedStoreIds);
            if ($reason !== null) {
                return $reason;
            }
        }
        if ($change['operation'] === 'INSERT' && $this->duplicateSales->refuses($change['table_name'], $payload, $recordId, $request, $storeId)) {
            return OnlineOrderDuplicateSaleGuard::REASON;
        }

        return null;
    }

    public function accepted(string $table, array $payload, ?string $recordId): void
    {
        $this->units->remember($table, $payload, $recordId);
    }

    public function settle(): void
    {
        app(UnitIdentityService::class)->settleUnits($this->units->touchedUnitIds());
    }
}
