<?php

namespace App\Services\OnlineOrders;

use App\Exceptions\OnlineOrderRefusal;
use App\Models\OnlineOrder;
use App\Models\StockBatch;

/**
 * Trust-boundary checks on the sale snapshot sent with `complete` (online-order design 5.3). It
 * compares the snapshot with the stored order and checks store scope; it never recomputes FEFO,
 * cost, tax or discounts, which stay with the till as for every POS sale.
 */
class FulfilmentSnapshotValidator
{
    public const MAX_BYTES = 262144;

    public const MAX_LINES = 50;

    private const ROW_TABLES = ['sale_items', 'sale_item_batches', 'stock_movements', 'sale_services', 'stock_batches'];

    public function validate(OnlineOrder $order, mixed $snapshot): array
    {
        if (! is_array($snapshot) || strlen((string) json_encode($snapshot)) > self::MAX_BYTES) {
            $this->refuse('The sale snapshot is missing or larger than 256 KB.');
        }
        if (($snapshot['schema_version'] ?? null) !== 1) {
            $this->refuse('Unsupported snapshot version.');
        }

        $sale = $snapshot['sale'] ?? null;
        if (! is_array($sale)) {
            $this->refuse('The snapshot has no sale row.');
        }
        foreach (self::ROW_TABLES as $table) {
            $snapshot[$table] = $snapshot[$table] ?? [];
            if (! is_array($snapshot[$table]) || ! array_is_list($snapshot[$table])) {
                $this->refuse("The snapshot's {$table} must be a list.");
            }
            foreach ($snapshot[$table] as $row) {
                $this->assertRowId($row, $table);
                $this->assertStore($row, $order, $table);
            }
        }
        $this->assertRowId($sale, 'sales');

        if ($sale['id'] !== $order->fulfilment_sale_id || ($sale['transaction_number'] ?? null) !== "ONL-{$order->id}") {
            $this->refuse('The sale id or transaction number does not belong to this order.');
        }
        if (($sale['store_id'] ?? null) !== $order->store_id) {
            $this->refuse('The sale belongs to another store.');
        }
        if (! $this->sameMoney($sale['total_amount'] ?? null, $order->total_amount)) {
            $this->refuse('The sale total does not match the order total.');
        }

        $this->assertLinesMatchOrder($order, $snapshot);
        $this->assertChildrenBelongToSale($snapshot, $sale['id']);
        $this->assertBatchesInStore($order, $snapshot);

        return $snapshot;
    }

    private function assertLinesMatchOrder(OnlineOrder $order, array $snapshot): void
    {
        $items = $snapshot['sale_items'];
        if (count($items) > self::MAX_LINES) {
            $this->refuse('An online order holds at most 50 lines.');
        }

        $expected = $order->items->map(fn ($i) => $this->lineKey($i->product_id, $i->quantity, $i->unit_price))->sort()->values()->all();
        $actual = collect($items)->map(fn ($i) => $this->lineKey($i['product_id'] ?? null, $i['quantity'] ?? null, $i['unit_price'] ?? null))->sort()->values()->all();
        if ($expected !== $actual) {
            $this->refuse('The sale lines do not match the order lines.');
        }

        $expectedServices = $order->serviceItems->map(fn ($i) => $this->lineKey($i->service_id, $i->quantity, $i->unit_price))->sort()->values()->all();
        $actualServices = collect($snapshot['sale_services'])->map(fn ($i) => $this->lineKey($i['service_id'] ?? null, $i['quantity'] ?? null, $i['unit_price'] ?? null))->sort()->values()->all();
        if ($expectedServices !== $actualServices) {
            $this->refuse('The booked services do not match the order.');
        }

        $lineTotal = collect($items)->sum(fn ($i) => (float) ($i['total_price'] ?? 0))
            + collect($snapshot['sale_services'])->sum(fn ($i) => (float) ($i['total_price'] ?? 0));
        if (! $this->sameMoney($lineTotal, $order->total_amount)) {
            $this->refuse('The line totals do not add up to the order total.');
        }
    }

    private function assertChildrenBelongToSale(array $snapshot, string $saleId): void
    {
        $saleItemIds = array_column($snapshot['sale_items'], 'id');
        foreach ($snapshot['sale_items'] as $row) {
            if (($row['sale_id'] ?? null) !== $saleId) {
                $this->refuse('A sale line belongs to another sale.');
            }
        }
        foreach ($snapshot['sale_services'] as $row) {
            if (($row['sale_id'] ?? null) !== $saleId) {
                $this->refuse('A booked service belongs to another sale.');
            }
        }
        foreach ($snapshot['sale_item_batches'] as $row) {
            if (! in_array($row['sale_item_id'] ?? null, $saleItemIds, true)) {
                $this->refuse('A batch allocation names a line outside this sale.');
            }
        }
        foreach ($snapshot['stock_movements'] as $row) {
            if (($row['reference_id'] ?? null) !== $saleId) {
                $this->refuse('A stock movement belongs to another sale.');
            }
        }
    }

    private function assertBatchesInStore(OnlineOrder $order, array $snapshot): void
    {
        $created = array_column($snapshot['stock_batches'], 'id');
        $named = collect(['sale_items', 'sale_item_batches', 'stock_movements'])
            ->flatMap(fn ($table) => array_column($snapshot[$table], 'stock_batch_id'))
            ->filter(fn ($id) => is_string($id) && $id !== '' && ! in_array($id, $created, true))
            ->unique()
            ->values();

        if ($named->isEmpty()) {
            return;
        }

        $foreign = StockBatch::whereIn('id', $named->all())
            ->whereNotNull('store_id')
            ->where('store_id', '!=', $order->store_id)
            ->exists();
        if ($foreign) {
            $this->refuse('The snapshot names stock from another store.');
        }
    }

    private function assertRowId(mixed $row, string $table): void
    {
        if (! is_array($row) || ! is_string($row['id'] ?? null) || $row['id'] === '' || strlen($row['id']) > 64) {
            $this->refuse("Every {$table} row needs an id.");
        }
    }

    private function assertStore(array $row, OnlineOrder $order, string $table): void
    {
        if (array_key_exists('store_id', $row) && $row['store_id'] !== null && $row['store_id'] !== $order->store_id) {
            $this->refuse("A {$table} row belongs to another store.");
        }
    }

    private function lineKey(mixed $id, mixed $quantity, mixed $unitPrice): string
    {
        return $id.'|'.(int) $quantity.'|'.number_format(round((float) $unitPrice, 2), 2, '.', '');
    }

    private function sameMoney(mixed $a, mixed $b): bool
    {
        return is_numeric($a) && abs((float) $a - (float) $b) < 0.005;
    }

    private function refuse(string $message): never
    {
        throw new OnlineOrderRefusal('invalid_snapshot', $message, 422);
    }
}
