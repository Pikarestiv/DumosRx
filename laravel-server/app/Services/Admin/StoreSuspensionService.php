<?php

namespace App\Services\Admin;

use App\Models\ActivityLog;
use App\Models\Store;
use App\Models\User;
use App\Support\SyncRowStamp;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;

class StoreSuspensionService
{
    private const DEFAULT_REASON = 'Your store account has been suspended for violating our terms of usage. Please contact administrative support.';

    public function suspend(string $id, ?string $reason = null): bool
    {
        return DB::transaction(function () use ($id, $reason) {
            $store = Store::findOrFail($id);
            $owner = $store->user;
            $deactivatedOwner = $owner !== null && ($owner->is_active
                || ($store->status === Store::STATUS_SUSPENDED && $this->suspensionDeactivated($store, $owner)));

            $store->status = Store::STATUS_SUSPENDED;
            $store->suspension_reason = $reason ?: self::DEFAULT_REASON;
            $store->save();

            if ($owner?->is_active) {
                $this->setActive($owner, false);
            }

            ActivityLog::create([
                'user_id' => Auth::id(),
                'store_id' => $store->id,
                'action' => 'ACCOUNT_SUSPENSION',
                'description' => "Suspended store account: {$store->name} ({$store->id}). Reason: ".($reason ?: 'N/A'),
                'properties' => ['owner_deactivated' => $deactivatedOwner],
            ]);

            return true;
        });
    }

    public function unsuspend(string $id): bool
    {
        return DB::transaction(function () use ($id) {
            $store = Store::findOrFail($id);
            $store->status = Store::STATUS_ACTIVE;
            $store->suspension_reason = null;
            $store->save();

            $owner = $store->user;
            if ($owner !== null && $this->suspensionDeactivated($store, $owner)) {
                $this->setActive($owner, true);
            }

            ActivityLog::create([
                'user_id' => Auth::id(),
                'store_id' => $store->id,
                'action' => 'ACCOUNT_UNSUSPENSION',
                'description' => "Unsuspended store account: {$store->name} ({$store->id})",
            ]);

            return true;
        });
    }

    private function suspensionDeactivated(Store $store, User $owner): bool
    {
        $suspension = ActivityLog::where('action', 'ACCOUNT_SUSPENSION')
            ->where('store_id', $store->id)
            ->latest()
            ->first();

        if ($suspension === null || ! array_key_exists('owner_deactivated', $suspension->properties ?? [])) {
            return true;
        }

        return $suspension->properties['owner_deactivated'] === true
            && ! ActivityLog::where('action', 'USER_DEACTIVATION')
                ->where('properties->target_user_id', $owner->id)
                ->where('created_at', '>=', $suspension->created_at)
                ->exists();
    }

    private function setActive(User $owner, bool $active): void
    {
        $owner->is_active = $active;
        $owner->save();
        SyncRowStamp::bump($owner);
    }
}
