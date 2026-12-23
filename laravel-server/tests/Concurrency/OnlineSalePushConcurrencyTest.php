<?php

namespace Tests\Concurrency;

use App\Models\OnlineOrder;
use App\Models\OnlineOrderDuplicateSale;
use App\Models\Sale;
use App\Models\StockMovement;
use Illuminate\Support\Str;
use PHPUnit\Framework\Attributes\Group;

#[Group('mysql-concurrency')]
class OnlineSalePushConcurrencyTest extends MysqlConcurrencyTestCase
{
    public function test_one_online_sale_pushed_twice_at_once_moves_stock_once(): void
    {
        $this->warmSync();
        $this->repeat('S6a same ONL- sale pushed twice', function () {
            $unit = $this->unit();
            [$order, $snapshot] = $this->fulfilled($unit->id);
            $before = (int) $this->batch->refresh()->quantity;
            [$a, $b] = $this->race(
                $this->request('sync/push', $this->pushBody($snapshot), $this->cashier, 'DRX-A'),
                $this->request('sync/push', $this->pushBody($snapshot), $this->manager, 'DRX-B'),
            );

            return [self::pushOutcome($a, $b), 0, $this->singleSaleFailure($order, $unit->id, $before - 1, [$a, $b], allowDuplicateKeyLoser: true)];
        });
    }

    public function test_a_legacy_second_sale_pushed_alongside_the_real_one_is_refused(): void
    {
        $this->warmSync();
        $this->repeat('S6b real sale vs legacy copy pushed together', function () {
            $unit = $this->unit();
            [$order, $snapshot] = $this->fulfilled($unit->id);
            $before = (int) $this->batch->refresh()->quantity;
            [$a, $b] = $this->race(
                $this->request('sync/push', $this->pushBody($snapshot), $this->cashier, 'DRX-A'),
                $this->request('sync/push', $this->pushBody(self::legacyCopy($snapshot)), $this->manager, 'DRX-OLD'),
            );
            $duplicates = OnlineOrderDuplicateSale::where('online_order_id', $order->id)->count();

            return [self::pushOutcome($a, $b), 0, $this->singleSaleFailure($order, $unit->id, $before - 1, [$a]) ?? ($duplicates === 1 ? null : "{$duplicates} duplicate records")];
        });
    }

    public function test_two_online_sales_from_one_batch_pushed_at_once_both_record(): void
    {
        $this->warmSync();
        $this->repeat('S6c two different ONL- sales, same batch, pushed together', function () {
            [$u1, $u2] = [$this->unit(), $this->unit()];
            [$o1, $s1] = $this->fulfilled($u1->id);
            [$o2, $s2] = $this->fulfilled($u2->id);
            $before = (int) $this->batch->refresh()->quantity;
            [$a, $b] = $this->race(
                $this->request('sync/push', $this->pushBody($s1), $this->cashier, 'DRX-A'),
                $this->request('sync/push', $this->pushBody($s2), $this->manager, 'DRX-B'),
            );
            $failure = $this->singleSaleFailure($o1, $u1->id, null, [$a]) ?? $this->singleSaleFailure($o2, $u2->id, null, [$b]);
            $after = (int) $this->batch->refresh()->quantity;

            return [self::pushOutcome($a, $b), 0, $failure ?? ($after === $before - 2 ? null : "batch went {$before} -> {$after}")];
        });
    }

    public function test_a_new_stores_first_push_from_two_tills_at_once_succeeds_on_both(): void
    {
        $this->repeat('S6d first push of a new store from two tills', function () {
            $this->seedStore();
            $unit = $this->unit();
            [$order, $snapshot] = $this->fulfilled($unit->id);
            [$a, $b] = $this->race(
                $this->request('sync/push', $this->pushBody($snapshot), $this->cashier, 'DRX-A'),
                $this->request('sync/push', $this->pushBody($snapshot), $this->manager, 'DRX-B'),
            );

            return [self::pushOutcome($a, $b), 0, $this->singleSaleFailure($order, $unit->id, 100000 - 1, [$a, $b], allowDuplicateKeyLoser: true)];
        });
    }

    private function warmSync(): void
    {
        [, $snapshot] = $this->fulfilled($this->unit()->id);
        $this->tillPost('sync/push', $this->pushBody($snapshot), $this->cashier, 'DRX-A')->assertOk()->assertJsonCount(0, 'failed');
    }

    /** @return array{0: OnlineOrder, 1: array} */
    private function fulfilled(string $unitId): array
    {
        $order = $this->order();
        $token = $this->claim($order, $this->cashier, 'DRX-A');
        $snapshot = $this->tillPost("online-orders/{$order->id}/complete", $this->completeBody($order, $token, [$unitId]), $this->cashier, 'DRX-A')->assertOk()->json('snapshot');

        return [$order, $snapshot];
    }

    private function singleSaleFailure(OnlineOrder $order, string $unitId, ?int $expectedBatch, array $mustSucceed, bool $allowDuplicateKeyLoser = false): ?string
    {
        $order->refresh();
        $sales = Sale::where('transaction_number', "ONL-{$order->id}")->pluck('id')->all();
        $moves = StockMovement::where('inventory_unit_id', $unitId)->count();
        $batch = (int) $this->batch->refresh()->quantity;
        $tolerated = fn ($f) => $allowDuplicateKeyLoser && str_contains((string) $f['reason'], '1062 Duplicate entry');
        $unclean = array_filter($mustSucceed, fn ($r) => $r['status'] !== 200 || array_filter($r['json']['failed'] ?? [], fn ($f) => ! $tolerated($f)) !== []);

        return match (true) {
            $unclean !== [] => 'push errors: '.json_encode(array_map(fn ($r) => [$r['status'], $r['json']['failed'] ?? $r['json']['message'] ?? $r['json']], $unclean)),
            $sales !== [$order->fulfilment_sale_id] => 'sales recorded: '.json_encode($sales),
            $moves !== 1 => "{$moves} stock movements for the device",
            $order->sale_recorded_at === null => 'order not marked recorded',
            $expectedBatch !== null && $batch !== $expectedBatch => "batch quantity {$batch}, expected {$expectedBatch}",
            default => null,
        };
    }

    private static function legacyCopy(array $snapshot): array
    {
        $saleId = (string) Str::uuid();
        $itemId = (string) Str::uuid();
        $copy = $snapshot;
        $copy['sale']['id'] = $saleId;
        $copy['sale_items'][0] = array_merge($snapshot['sale_items'][0], ['id' => $itemId, 'sale_id' => $saleId]);
        $copy['sale_item_batches'][0] = array_merge($snapshot['sale_item_batches'][0], ['id' => (string) Str::uuid(), 'sale_item_id' => $itemId]);
        $copy['stock_movements'][0] = array_merge($snapshot['stock_movements'][0], ['id' => (string) Str::uuid(), 'reference_id' => $saleId]);

        return $copy;
    }

    private static function pushOutcome(array $a, array $b): string
    {
        $one = fn ($r) => $r['status'].' failed='.count($r['json']['failed'] ?? []);

        return $one($a).' / '.$one($b);
    }
}
