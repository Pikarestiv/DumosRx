<?php

namespace App\Http\Resources;

use App\Models\Product;
use App\Models\ProductAddon;
use App\Services\ProductImages\ProductImageService;
use Illuminate\Http\Resources\Json\JsonResource;
use OpenApi\Attributes as OA;

/**
 * Explicit field whitelist for products served on the *unauthenticated*
 * public storefront route.
 *
 * `Product` is `$guarded = []` with nothing hidden, so returning the model
 * directly published every column to anyone who could guess a store slug:
 * ownership columns (`user_id`/`store_id`), the internal margin figure
 * (`markup_percentage` — the `cost_price` column it used to accompany was
 * dropped from `products` in 2026_06_28), sync bookkeeping (`_version`,
 * `_synced*`, `_deleted`), and clinical/admin fields no shopper needs.
 *
 * Only the fields `web/lib/types/storefront.ts`'s `StorefrontProduct`
 * actually consumes are exposed, plus a few purely descriptive
 * customer-facing ones. `id` is kept deliberately: the storefront cart and
 * `checkout()`'s `items.*.product_id` are keyed on it, and it is no longer
 * leverageable into a write (see `SyncController::push()`'s ownership
 * checks).
 */
#[OA\Schema(
    schema: 'StorefrontProduct',
    description: 'Storefront product representation',
    properties: [
        new OA\Property(property: 'id', type: 'string'),
        new OA\Property(property: 'name', type: 'string'),
        new OA\Property(property: 'generic_name', type: 'string', nullable: true),
        new OA\Property(property: 'description', type: 'string', nullable: true),
        new OA\Property(property: 'dosage_form', type: 'string', nullable: true),
        new OA\Property(property: 'strength', type: 'string', nullable: true),
        new OA\Property(property: 'pack_size', type: 'string', nullable: true),
        new OA\Property(property: 'unit_of_measure', type: 'string', nullable: true),
        new OA\Property(property: 'selling_price', type: 'number'),
        new OA\Property(property: 'requires_prescription', type: 'boolean'),
        new OA\Property(property: 'in_stock', type: 'boolean', description: 'Available and (untracked, or stock on hand)'),
        new OA\Property(property: 'is_available', type: 'boolean', description: 'False when the owner marked it sold out / unavailable'),
        new OA\Property(property: 'stock_quantity', type: 'number', description: 'Units on hand at the selected branch, before pending online orders; absent for an untracked item or a response that predates it'),
        new OA\Property(property: 'image_url', type: 'string', nullable: true, description: 'Public CDN URL of the product image; null when the product has none or product images are not configured.'),
        new OA\Property(property: 'category', type: 'string', nullable: true),
        new OA\Property(property: 'addons', type: 'array', items: new OA\Items(type: 'object')),
        new OA\Property(property: 'variant_group', type: 'string', nullable: true, description: 'Size group shared by every size of one dish; null when the product stands alone'),
        new OA\Property(property: 'sizes', type: 'array', description: 'Only with ?group=sizes, on a size group: every listed size, cheapest first', items: new OA\Items(ref: '#/components/schemas/StorefrontProduct')),
    ],
    type: 'object',
)]
class StorefrontProductResource extends JsonResource
{
    /**
     * @return array<string, mixed>
     */
    public function toArray($request): array
    {
        $product = $this->product();

        return [
            'id' => $product->id,
            'name' => $product->name,
            'generic_name' => $product->generic_name,
            'description' => $product->description,
            'dosage_form' => $product->dosage_form,
            'strength' => $product->strength,
            'pack_size' => $product->pack_size,
            'unit_of_measure' => $product->unit_of_measure,
            'selling_price' => $product->selling_price,
            'requires_prescription' => (bool) $product->requires_prescription,
            'image_url' => app(ProductImageService::class)->publicUrl($product->image_key),
            'stock_quantity' => $this->when($product->track_stock !== false, fn () => $this->stockQuantity($product)),
            'is_available' => $product->is_available !== false,
            'in_stock' => $this->isInStock($product),
            'category' => $this->whenLoaded('category', fn () => $product->category
                ? ['id' => $product->category->id, 'name' => $product->category->name]
                : null),
            'addons' => $this->whenLoaded('addonLinks', fn () => $this->addonOptions($product)),
            'variant_group' => $product->variant_group,
            'sizes' => $this->whenLoaded('sizes', fn () => self::collection($product->getRelation('sizes'))),
        ];
    }

    /**
     * @return array<int, array<string, mixed>>
     */
    private function addonOptions(Product $product): array
    {
        return $product->addonLinks
            ->map(function (ProductAddon $link): ?array {
                $addon = $link->addonProduct;
                if (! $addon instanceof Product) {
                    return null;
                }

                return [
                    'id' => $addon->id,
                    'name' => $addon->name,
                    'strength' => $addon->strength,
                    'selling_price' => $addon->selling_price,
                    'effective_price' => $link->price_override !== null ? $link->price_override : $addon->selling_price,
                    'is_available' => $addon->is_available !== false,
                    'in_stock' => $this->isInStock($addon),
                    'track_stock' => $addon->track_stock !== false,
                ];
            })
            ->filter()
            ->values()
            ->all();
    }

    private function isInStock(Product $product): bool
    {
        return $product->is_available !== false && ($product->track_stock === false || $this->stockQuantity($product) > 0);
    }

    private function stockQuantity(Product $product): float
    {
        return (float) ($product->getAttributes()['stock_quantity'] ?? 0);
    }

    private function product(): Product
    {
        return $this->resource;
    }
}
