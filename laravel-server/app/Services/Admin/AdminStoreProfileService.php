<?php

namespace App\Services\Admin;

use App\Models\ActivityLog;
use App\Models\Store;
use App\Support\StoreTypes;
use App\Support\SyncRowStamp;
use Illuminate\Support\Facades\DB;

/** Super-admin editable fields on stores (PUT /admin/stores/{id}), keeping sync versions and audit diffs intact. */
class AdminStoreProfileService
{
    public const EDITABLE_FIELDS = [
        'name',
        'store_type',
        'address',
        'location',
        'phone',
        'email',
        'currency',
        'timezone',
        'vat_percentage',
        'pcn_license',
        'registration_number',
    ];

    private const NULLABLE_STRINGS = ['address', 'location', 'phone', 'email', 'pcn_license', 'registration_number'];

    public function updateStoreProfile(string $id, array $data, string $actorId): Store
    {
        return DB::transaction(function () use ($id, $data, $actorId) {
            $store = Store::withTrashed()->findOrFail($id);
            $changes = $this->resolveChanges($store, $data);

            if ($changes === []) {
                return $store;
            }

            foreach ($changes as $field => $diff) {
                $store->{$field} = $diff['after'];
            }
            $store->save();
            SyncRowStamp::bump($store);

            if (array_key_exists('store_type', $changes) || array_key_exists('currency', $changes)) {
                DB::table('stores')->where('id', $store->id)->update(['storefront_dirty_at' => now()]);
            }

            ActivityLog::create([
                'user_id' => $actorId,
                'store_id' => $store->id,
                'action' => 'STORE_PROFILE_UPDATED',
                'description' => "Super admin updated store profile for {$store->name}",
                'properties' => $changes,
            ]);

            return $store->refresh();
        });
    }

    private function resolveChanges(Store $store, array $data): array
    {
        $changes = [];

        foreach (self::EDITABLE_FIELDS as $field) {
            if (! array_key_exists($field, $data)) {
                continue;
            }

            $incoming = $this->normalizeField($field, $data[$field]);
            $current = $store->{$field};

            if ($field === 'vat_percentage') {
                $sameVat = ($incoming === null && $current === null)
                    || ($incoming !== null && $current !== null && (float) $incoming === (float) $current);
                if ($sameVat) {
                    continue;
                }
            } elseif ($incoming === $current) {
                continue;
            }

            $changes[$field] = ['before' => $current, 'after' => $incoming];
        }

        return $changes;
    }

    private function normalizeField(string $field, mixed $value): mixed
    {
        if ($field === 'vat_percentage') {
            return $value === null || $value === '' ? null : round((float) $value, 2);
        }

        $trimmed = is_string($value) ? trim($value) : $value;

        if ($field === 'store_type') {
            return StoreTypes::normalize(is_string($trimmed) ? $trimmed : null);
        }

        if ($field === 'currency' && is_string($trimmed)) {
            return strtoupper($trimmed);
        }

        if (in_array($field, self::NULLABLE_STRINGS, true) && ($trimmed === '' || $trimmed === null)) {
            return null;
        }

        return $trimmed;
    }
}
