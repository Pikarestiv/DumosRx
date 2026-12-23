<?php

namespace Tests\Concurrency;

use App\Models\OnlineOrder;
use App\Models\OnlineOrderUnitAllocation;
use App\Models\StockMovement;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\Attributes\Group;

#[Group('mysql-concurrency')]
class DeviceFulfilmentConcurrencyTest extends MysqlConcurrencyTestCase
{
    private const HOLD_MS = 40;

    public function test_two_orders_allocating_the_same_device_leave_exactly_one_allocation(): void
    {
        $this->repeat('S1 allocate vs allocate, same device', function (int $i) {
            $unit = $this->unit();
            [$o1, $t1, $o2, $t2] = $this->twoClaimedOrders();
            [$a, $b] = $this->race(
                $this->request("online-orders/{$o1->id}/claim/allocate", $this->allocationBody($o1, $t1, [$unit->id]), $this->cashier, 'DRX-A', $this->holdA($i)),
                $this->request("online-orders/{$o2->id}/claim/allocate", $this->allocationBody($o2, $t2, [$unit->id]), $this->manager, 'DRX-B', $this->holdB($i)),
            );
            $rows = OnlineOrderUnitAllocation::where('inventory_unit_id', $unit->id)->pluck('online_order_id')->all();
            $winner = $a['status'] === 200 ? $o1->id : $o2->id;

            return [self::outcome($a, $b), self::retries($a, $b), match (true) {
                ! self::oneWon($a, $b, 'unit_unavailable') => 'expected one 200 and one 409 unit_unavailable',
                $rows !== [$winner] => 'allocation rows '.json_encode($rows),
                default => null,
            }];
        });
    }

    public function test_two_orders_completing_with_the_same_device_fulfil_exactly_one(): void
    {
        $this->repeat('S2 complete vs complete, same device', function (int $i) {
            $unit = $this->unit();
            [$o1, $t1, $o2, $t2] = $this->twoClaimedOrders();
            [$a, $b] = $this->race(
                $this->request("online-orders/{$o1->id}/complete", $this->completeBody($o1, $t1, [$unit->id]), $this->cashier, 'DRX-A', $this->holdA($i)),
                $this->request("online-orders/{$o2->id}/complete", $this->completeBody($o2, $t2, [$unit->id]), $this->manager, 'DRX-B', $this->holdB($i)),
            );
            $naming = $this->fulfilledNaming($unit->id, [$o1->id, $o2->id]);

            return [self::outcome($a, $b), self::retries($a, $b), match (true) {
                ! self::oneWon($a, $b, 'unit_unavailable') => 'expected one 200 and one 409 unit_unavailable',
                $naming !== [$a['status'] === 200 ? $o1->id : $o2->id] => 'fulfilled snapshots naming the device: '.json_encode($naming),
                StockMovement::where('inventory_unit_id', $unit->id)->exists() => 'completion moved the device stock',
                (int) $this->batch->refresh()->quantity !== 100000 => "batch quantity is {$this->batch->quantity}",
                default => null,
            }];
        });
    }

    public function test_allocate_racing_complete_on_the_same_device_across_two_orders_keeps_one_holder(): void
    {
        $this->repeat('S3a allocate(order1) vs complete(order2), same device', function (int $i) {
            $unit = $this->unit();
            [$o1, $t1, $o2, $t2] = $this->twoClaimedOrders();
            [$a, $b] = $this->race(
                $this->request("online-orders/{$o1->id}/claim/allocate", $this->allocationBody($o1, $t1, [$unit->id]), $this->cashier, 'DRX-A', $this->holdA($i)),
                $this->request("online-orders/{$o2->id}/complete", $this->completeBody($o2, $t2, [$unit->id]), $this->manager, 'DRX-B', $this->holdB($i)),
            );
            $allocated = OnlineOrderUnitAllocation::where('inventory_unit_id', $unit->id)->pluck('online_order_id')->all();
            $fulfilled = $this->fulfilledNaming($unit->id, [$o2->id]);

            return [self::outcome($a, $b), self::retries($a, $b), match (true) {
                ! self::oneWon($a, $b, 'unit_unavailable') => 'expected one 200 and one 409 unit_unavailable',
                $a['status'] === 200 && ($allocated !== [$o1->id] || $fulfilled !== []) => 'allocate won but state is '.json_encode([$allocated, $fulfilled]),
                $b['status'] === 200 && ($allocated !== [] || $fulfilled !== [$o2->id]) => 'complete won but state is '.json_encode([$allocated, $fulfilled]),
                default => null,
            }];
        });
    }

    public static function sameOrderRaces(): array
    {
        return ['S3b allocate(u2) vs complete(u1), same order' => [false], 'S3c allocate(u2) vs complete(u2), same order' => [true]];
    }

    #[DataProvider('sameOrderRaces')]
    public function test_reallocating_while_completing_the_same_order_never_fulfils_devices_other_than_those_held(bool $completeWithNew): void
    {
        $this->repeat($this->dataName(), function (int $i) use ($completeWithNew) {
            [$u1, $u2] = [$this->unit(), $this->unit()];
            $order = $this->order();
            $token = $this->claim($order, $this->cashier, 'DRX-A');
            $this->tillPost("online-orders/{$order->id}/claim/allocate", $this->allocationBody($order, $token, [$u1->id]), $this->cashier, 'DRX-A')->assertOk();
            [$a, $b] = $this->race(
                $this->request("online-orders/{$order->id}/claim/allocate", $this->allocationBody($order, $token, [$u2->id]), $this->cashier, 'DRX-A', $this->holdA($i)),
                $this->request("online-orders/{$order->id}/complete", $this->completeBody($order, $token, [$completeWithNew ? $u2->id : $u1->id]), $this->cashier, 'DRX-A', $this->holdB($i)),
            );
            $order->refresh();
            $allocated = OnlineOrderUnitAllocation::where('online_order_id', $order->id)->pluck('inventory_unit_id')->all();
            $sold = array_column($order->fulfilment_snapshot['stock_movements'] ?? [], 'inventory_unit_id');

            return [self::outcome($a, $b), self::retries($a, $b), match (true) {
                $b['status'] === 200 && ($order->order_status !== 'fulfilled' || $sold !== $allocated) => 'fulfilled devices '.json_encode($sold).' differ from held '.json_encode($allocated),
                $b['status'] !== 200 && ($order->order_status !== 'pending' || $allocated !== [$u2->id]) => "order {$order->order_status} holding ".json_encode($allocated),
                $a['status'] !== 200 && $b['status'] !== 200 => 'neither request succeeded',
                ! in_array($a['status'], [200, 409], true) || ! in_array($b['status'], [200, 409], true) => 'unexpected status',
                default => null,
            }];
        });
    }

    public static function differentDeviceModes(): array
    {
        return ['S4 allocate+allocate, different devices' => ['allocate', 'allocate'], 'S4 complete+complete, different devices' => ['complete', 'complete'], 'S4 allocate+complete, different devices' => ['allocate', 'complete']];
    }

    #[DataProvider('differentDeviceModes')]
    public function test_orders_for_different_devices_in_one_store_allocate_and_complete_together_without_deadlock(string $left, string $right): void
    {
        $this->repeat($this->dataName(), function (int $i) use ($left, $right) {
            [$u1, $u2] = [$this->unit(), $this->unit()];
            [$o1, $t1, $o2, $t2] = $this->twoClaimedOrders();
            $hold = $i % 2 ? self::HOLD_MS : 0;
            [$a, $b] = $this->race(
                $this->action($left, $o1, $t1, $u1->id, 'DRX-A', $hold),
                $this->action($right, $o2, $t2, $u2->id, 'DRX-B', $hold),
            );
            $retries = self::retries($a, $b);

            return [self::outcome($a, $b), $retries, match (true) {
                $a['status'] !== 200 || $b['status'] !== 200 => 'expected both 200: '.json_encode([$a['json'], $b['json']]),
                $retries > 0 => "{$retries} transaction(s) retried after a deadlock",
                default => null,
            }];
        });
    }

    public function test_two_tills_claiming_one_order_at_once_leave_one_holder(): void
    {
        $this->repeat('S5a claim vs claim', function () {
            $order = $this->order();
            [$a, $b] = $this->race(
                $this->request("online-orders/{$order->id}/claim", [], $this->cashier, 'DRX-A'),
                $this->request("online-orders/{$order->id}/claim", [], $this->manager, 'DRX-B'),
            );
            $order->refresh();
            $winner = $a['status'] === 200 ? [$a, 'DRX-A'] : [$b, 'DRX-B'];

            return [self::outcome($a, $b), self::retries($a, $b), match (true) {
                ! self::oneWon($a, $b, 'claimed') => 'expected one 200 and one 409 claimed',
                $order->claim_token !== $winner[0]['json']['claim_token'] || $order->claimed_device_id !== $winner[1] => 'stored claim is not the winner\'s',
                default => null,
            }];
        });
    }

    public function test_a_takeover_racing_a_renew_always_ends_with_the_manager_holding_the_order(): void
    {
        $this->repeat('S5b renew vs takeover', function (int $i) {
            $order = $this->order();
            $token = $this->claim($order, $this->cashier, 'DRX-A');
            [$a, $b] = $this->race(
                $this->request("online-orders/{$order->id}/claim/renew", ['claim_token' => $token], $this->cashier, 'DRX-A', delayMs: ($i % 6) * 4),
                $this->request("online-orders/{$order->id}/claim/takeover", [], $this->manager, 'DRX-B'),
            );
            $order->refresh();

            return [self::outcome($a, $b), self::retries($a, $b), match (true) {
                $b['status'] !== 200 => 'takeover failed',
                ! ($a['status'] === 200 || ($a['status'] === 409 && $a['code'] === 'claim_lost')) => 'renew neither succeeded nor lost the claim',
                $order->claim_token !== $b['json']['claim_token'] || $order->claimed_device_id !== 'DRX-B' => 'stored claim is not the takeover\'s',
                default => null,
            }];
        });
    }

    /** @return array{0: OnlineOrder, 1: string, 2: OnlineOrder, 3: string} */
    private function twoClaimedOrders(): array
    {
        [$o1, $o2] = [$this->order(), $this->order()];

        return [$o1, $this->claim($o1, $this->cashier, 'DRX-A'), $o2, $this->claim($o2, $this->manager, 'DRX-B')];
    }

    private function action(string $kind, OnlineOrder $order, string $token, string $unitId, string $device, int $hold): array
    {
        $as = $device === 'DRX-A' ? $this->cashier : $this->manager;

        return $kind === 'allocate'
            ? $this->request("online-orders/{$order->id}/claim/allocate", $this->allocationBody($order, $token, [$unitId]), $as, $device, $hold)
            : $this->request("online-orders/{$order->id}/complete", $this->completeBody($order, $token, [$unitId]), $as, $device, $hold);
    }

    private function fulfilledNaming(string $unitId, array $orderIds): array
    {
        return OnlineOrder::whereIn('id', $orderIds)->where('order_status', 'fulfilled')->get()
            ->filter(fn ($o) => in_array($unitId, array_column($o->fulfilment_snapshot['stock_movements'] ?? [], 'inventory_unit_id'), true))
            ->pluck('id')->values()->all();
    }

    private static function oneWon(array $a, array $b, string $loserCode): bool
    {
        [$winner, $loser] = $a['status'] === 200 ? [$a, $b] : [$b, $a];

        return $winner['status'] === 200 && $loser['status'] === 409 && $loser['code'] === $loserCode;
    }

    private function holdA(int $i): int
    {
        return $i % 4 === 1 ? self::HOLD_MS : 0;
    }

    private function holdB(int $i): int
    {
        return $i % 4 === 3 ? self::HOLD_MS : 0;
    }
}
