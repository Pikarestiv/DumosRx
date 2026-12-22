<?php

namespace App\Http\Controllers\Concerns;

use App\Models\Store;
use Illuminate\Http\Request;

/**
 * Which store a request's online orders belong to: `X-Store-Id` when the caller's tenant owns it,
 * else the caller's own `store_id` (staff), else the owner's first store. An owner's own
 * `users.store_id` is null by design (User::employerStore()), so it can't be used directly.
 */
trait ResolvesOnlineOrderStore
{
    use ScopesToTenant;

    private function resolveOrderStoreId(Request $request): ?string
    {
        $user = $request->user();
        $ownerId = $this->tenantOwnerId($request);

        $requestedStoreId = $request->header('X-Store-Id');
        if ($requestedStoreId && Store::where('id', $requestedStoreId)->where('user_id', $ownerId)->exists()) {
            return $requestedStoreId;
        }

        return $user->store_id ?? Store::where('user_id', $ownerId)->orderBy('created_at')->value('id');
    }
}
