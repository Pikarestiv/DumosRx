<?php

namespace App\Services\OnlineOrders;

use App\Models\OnlineOrder;
use App\Models\User;
use Illuminate\Support\Collection;

/**
 * Shapes orders for `GET /app/online-orders`. A caller without X-App-Version is an app that
 * predates claims: it sees a live claim as `packed`, which hides its Fulfil button
 * (online-order design section 10, shim 1). Display only, never stored.
 */
class OnlineOrderPresenter
{
    /** @param Collection<int, OnlineOrder> $orders */
    public function present(Collection $orders, bool $legacyCaller): array
    {
        if (! OnlineOrderColumns::exist()) {
            return $orders->values()->all();
        }

        $names = $this->userNames($orders);
        $allocations = $this->liveAllocations($orders);

        return $orders->map(function (OnlineOrder $order) use ($legacyCaller, $names, $allocations) {
            $row = $order->toArray();
            $live = $order->hasLiveClaim();
            if ($legacyCaller) {
                if ($live && $order->order_status === 'pending') {
                    $row['order_status'] = 'packed';
                }

                return $row;
            }

            return array_merge($row, [
                'claim_live' => $live,
                'claimed_by_name' => $live ? ($names[$order->claimed_by_user_id] ?? null) : null,
                'claimed_device_label' => $live ? ($order->claimed_device_label ?: 'Unnamed device') : null,
                'claim_expires_at' => $live ? $order->claim_expires_at?->toIso8601String() : null,
                'hold_ends_at' => $live ? $order->holdEndsAt()?->toIso8601String() : null,
                'sale_state' => $order->saleState(),
                'has_snapshot' => $order->fulfilled_claim_token !== null,
                'fulfilled_by_name' => $names[$order->fulfilled_by_user_id] ?? null,
                'fulfilled_device_label' => $order->fulfilled_at ? ($order->fulfilled_device_label ?: 'Unnamed device') : null,
                'fulfilled_at' => $order->fulfilled_at?->toIso8601String(),
                'allocated_unit_ids' => $live ? ($allocations[$order->id] ?? []) : [],
            ]);
        })->values()->all();
    }

    /** @param Collection<int, OnlineOrder> $orders @return array<string, list<string>> */
    private function liveAllocations(Collection $orders): array
    {
        if (! \App\Services\Units\UnitAvailability::allocationsEnabled()) {
            return [];
        }
        $live = $orders->filter(fn (OnlineOrder $o) => $o->hasLiveClaim());
        if ($live->isEmpty()) {
            return [];
        }

        return \App\Models\OnlineOrderUnitAllocation::whereIn('online_order_id', $live->pluck('id'))->get()
            ->filter(fn ($a) => $live->firstWhere('id', $a->online_order_id)?->claim_token === $a->claim_token)
            ->groupBy('online_order_id')->map(fn ($g) => $g->pluck('inventory_unit_id')->values()->all())->all();
    }

    /** @param Collection<int, OnlineOrder> $orders */
    private function userNames(Collection $orders): array
    {
        $ids = $orders->flatMap(fn (OnlineOrder $o) => [$o->claimed_by_user_id, $o->fulfilled_by_user_id])->filter()->unique();
        if ($ids->isEmpty()) {
            return [];
        }

        return User::whereIn('id', $ids)->get()->mapWithKeys(fn (User $u) => [$u->id => $u->name])->all();
    }
}
