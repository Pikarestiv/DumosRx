<?php

namespace App\Services\OnlineOrders;

use App\Models\OnlineOrder;
use App\Models\OnlineOrderDuplicateSale;
use App\Models\Sale;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;

/**
 * Refuses a second sale for one online order at push, and every child row of it, so a
 * duplicate written by an old local-first app never reaches cloud stock or revenue
 * (online-order design section 10). One instance per push request.
 */
class OnlineOrderDuplicateSaleGuard
{
    public const REASON = 'online_order_duplicate';

    private const TABLES = ['sales', 'sale_items', 'sale_services', 'sale_item_batches', 'stock_movements'];

    /** @var array<string, OnlineOrderDuplicateSale>|null */
    private ?array $bySaleId = null;

    /** @var array<string, string> sale_item_id => sale_id */
    private array $saleItemOwner = [];

    public function refuses(string $table, array $payload, ?string $recordId, Request $request, ?string $storeId): bool
    {
        if (! in_array($table, self::TABLES, true) || ! $recordId || ! OnlineOrderColumns::exist()) {
            return false;
        }

        if ($table === 'sales') {
            return $this->refusesSale($payload, $recordId, $request, $storeId);
        }

        $this->load($request, $storeId);
        $saleId = match ($table) {
            'sale_items', 'sale_services' => $payload['sale_id'] ?? null,
            'stock_movements' => $payload['reference_id'] ?? null,
            'sale_item_batches' => $this->saleItemOwner[$payload['sale_item_id'] ?? ''] ?? null,
        };
        $duplicate = is_string($saleId) ? ($this->bySaleId[$saleId] ?? null) : null;
        if (! $duplicate) {
            return false;
        }

        if ($table === 'sale_items') {
            $this->saleItemOwner[$recordId] = $duplicate->sale_id;
        }
        $refused = $duplicate->refused_ids ?? [];
        if (! in_array($recordId, $refused[$table] ?? [], true)) {
            $refused[$table][] = $recordId;
            $duplicate->refused_ids = $refused;
            $duplicate->save();
        }

        return true;
    }

    private function refusesSale(array $payload, string $saleId, Request $request, ?string $storeId): bool
    {
        $number = (string) ($payload['transaction_number'] ?? '');
        if (! Str::startsWith($number, 'ONL-')) {
            return false;
        }

        $order = OnlineOrder::withTrashed()->find(substr($number, 4));
        if (! $order || $order->store_id !== ($payload['store_id'] ?? $storeId)) {
            return false;
        }

        $authoritative = $order->fulfilled_claim_token !== null
            ? $order->fulfilment_sale_id
            : Sale::withTrashed()->where('store_id', $order->store_id)->where('transaction_number', $number)->value('id');
        if (! $authoritative || $authoritative === $saleId) {
            return false;
        }

        $this->load($request, $storeId);
        if (isset($this->bySaleId[$saleId])) {
            return true;
        }

        $deviceLabel = $request->header('X-Device-Label') ?: 'Unnamed device';
        $duplicate = OnlineOrderDuplicateSale::create([
            'online_order_id' => $order->id,
            'store_id' => $order->store_id,
            'sale_id' => $saleId,
            'device_id' => $request->header('X-Device-Id'),
            'device_label' => $deviceLabel,
            'app_version' => $request->header('X-App-Version'),
            'refused_ids' => ['sales' => [$saleId]],
            'detected_at' => now(),
        ]);
        $this->bySaleId[$saleId] = $duplicate;

        Log::warning('online_order_duplicate_sale', [
            'online_order_id' => $order->id,
            'store_id' => $order->store_id,
            'sale_id' => $saleId,
            'device_id' => $duplicate->device_id,
            'app_version' => $duplicate->app_version,
        ]);

        if ($order->store) {
            OnlineOrderAudit::notifyManagers($order->store, $order->id, 'Duplicate online-order sale blocked',
                "{$deviceLabel} recorded a second sale for online order #{$order->code()}; it was blocked.");
        }

        return true;
    }

    private function load(Request $request, ?string $storeId): void
    {
        if ($this->bySaleId !== null) {
            return;
        }

        $deviceId = $request->header('X-Device-Id');
        $rows = OnlineOrderDuplicateSale::query()
            ->where(fn ($q) => $q->when($deviceId, fn ($q) => $q->where('device_id', $deviceId))
                ->when($storeId, fn ($q) => $q->orWhere('store_id', $storeId)))
            ->when(! $deviceId && ! $storeId, fn ($q) => $q->whereRaw('1 = 0'))
            ->get();

        $this->bySaleId = $rows->keyBy('sale_id')->all();
        foreach ($rows as $row) {
            foreach ($row->refused_ids['sale_items'] ?? [] as $itemId) {
                $this->saleItemOwner[$itemId] = $row->sale_id;
            }
        }
    }
}
