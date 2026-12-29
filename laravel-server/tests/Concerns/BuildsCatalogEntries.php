<?php

namespace Tests\Concerns;

use App\Models\Catalog\CatalogDecision;
use App\Models\Catalog\CatalogMatch;
use App\Models\Catalog\CatalogObservation;
use App\Models\Catalog\CatalogProduct;
use App\Models\Catalog\CatalogVariant;
use App\Services\Catalog\CatalogFingerprint;
use App\Services\Catalog\CatalogIdentityKey;
use App\Services\Catalog\CatalogMatchService;
use Illuminate\Support\Str;

trait BuildsCatalogEntries
{
    private array $storeIds = [];

    protected function storeId(string $name): string
    {
        return $this->storeIds[$name] ??= (string) Str::uuid();
    }

    protected function observe(string $store, array $fields = []): CatalogObservation
    {
        $identity = $fields + [
            'name' => 'Panadol 500mg Tablets',
            'generic_name' => 'Paracetamol',
            'strength' => '500mg',
            'dosage_form' => 'Tablet',
            'pack_size' => '12',
            'barcode' => null,
            'nafdac_number' => null,
            'manufacturer' => 'GSK',
        ];
        unset($identity['removed_at'], $identity['store_product_id'], $identity['selling_price']);

        return CatalogObservation::create([
            'store_id' => $this->storeId($store),
            'store_product_id' => $fields['store_product_id'] ?? (string) Str::uuid(),
            ...$identity,
            'fingerprint' => CatalogFingerprint::for($identity),
            'removed_at' => $fields['removed_at'] ?? null,
            'selling_price' => $fields['selling_price'] ?? null,
            'observed_at' => now(),
        ]);
    }

    protected function family(array $fields = [], string $origin = 'import'): CatalogProduct
    {
        $fields += ['brand' => 'Panadol', 'generic_name' => 'Paracetamol', 'strength' => '500mg', 'dosage_form' => 'Tablet'];

        return CatalogProduct::create($fields + ['identity_key' => CatalogIdentityKey::family($fields), 'origin' => $origin]);
    }

    protected function variant(CatalogProduct $family, array $fields = [], string $origin = 'import'): CatalogVariant
    {
        $fields += ['pack_size' => '12'];

        return CatalogVariant::create($fields + [
            'catalog_product_id' => $family->id,
            'identity_key' => CatalogIdentityKey::variant($family->identity_key, $fields),
            'origin' => $origin,
        ]);
    }

    protected function key(CatalogObservation $observation): array
    {
        return ['store_id' => $observation->store_id, 'store_product_id' => $observation->store_product_id];
    }

    protected function decide(string $type, array $target, ?string $at = null): CatalogDecision
    {
        $decision = CatalogDecision::create(['type' => $type, 'target' => $target]);
        if ($at !== null) {
            $decision->forceFill(['created_at' => $at, 'updated_at' => $at])->save();
        }

        return $decision;
    }

    protected function matcher(): CatalogMatchService
    {
        return app(CatalogMatchService::class);
    }

    protected function matchAll(): void
    {
        CatalogObservation::orderBy('observed_at')->get()->each(fn ($o) => $this->matcher()->matchObservation($o));
    }

    protected function variantOf(CatalogObservation $observation): ?string
    {
        return CatalogMatch::find($observation->id)?->variant_id;
    }

    protected function snapshot(): array
    {
        return [
            'families' => CatalogProduct::orderBy('identity_key')->get(['identity_key', 'status', 'origin'])->toArray(),
            'variants' => CatalogVariant::orderBy('identity_key')->get(['identity_key', 'catalog_product_id', 'status', 'origin'])->toArray(),
            'matches' => CatalogMatch::orderBy('observation_id')->get(['observation_id', 'variant_id', 'confidence', 'differences'])->toArray(),
        ];
    }
}
