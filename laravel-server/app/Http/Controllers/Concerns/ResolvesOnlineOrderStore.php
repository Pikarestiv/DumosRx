<?php

namespace App\Http\Controllers\Concerns;

use App\Models\Store;
use Illuminate\Http\Request;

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
