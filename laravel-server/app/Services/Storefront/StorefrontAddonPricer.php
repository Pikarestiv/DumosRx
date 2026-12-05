<?php

namespace App\Services\Storefront;

use App\Models\OnlineOrder;
use App\Models\Product;
use App\Models\ProductAddon;
use App\Models\Store;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Collection;

class StorefrontAddonPricer
{
    public function __construct(private readonly StorefrontCatalogService $catalogService) {}

    /**
     * @param  Collection<int, string>  $missingIds
     */
    public function standaloneAddonError(Store $store, Collection $missingIds): ?JsonResponse
    {
        $standaloneAddon = Product::where('user_id', $store->user_id)
            ->where(fn ($q) => $q->where('store_id', $store->id)->orWhereNull('store_id'))
            ->whereIn('id', $missingIds)
            ->where('is_active', true)
            ->where('is_addon', true)
            ->first();

        return $standaloneAddon
            ? response()->json(['message' => "{$standaloneAddon->name} cannot be ordered on its own."], 422)
            : null;
    }

    /**
     * @param  Collection<int, string>  $parentIds
     * @return Collection<string, ProductAddon>
     */
    public function addonProductsForParents(Store $store, Collection $parentIds): Collection
    {
        if ($parentIds->isEmpty()) {
            return collect();
        }

        return ProductAddon::whereIn('parent_product_id', $parentIds)
            ->whereNull('deleted_at')
            ->where('_deleted', false)
            ->with(['addonProduct' => fn (BelongsTo $q) => $this->catalogService->applyAddonProductScope($q->getQuery(), $store)])
            ->get()
            ->filter(fn (ProductAddon $link) => $link->addonProduct instanceof Product)
            ->keyBy(fn (ProductAddon $link) => $link->parent_product_id.'|'.$link->addon_product_id);
    }

    /**
     * @param  array<int, array<string, mixed>>  $addons
     * @param  Collection<string, ProductAddon>  $addonLinks
     * @param  array<string, Product>  $availabilityProducts
     * @param  array<string, string>  $productNames
     * @return array{0: list<array<string, mixed>>, 1: float, 2: ?JsonResponse}
     */
    public function priceForParent(
        string $parentId,
        string $lineKey,
        int $parentQuantity,
        array $addons,
        Collection $addonLinks,
        array &$availabilityProducts,
        array &$productNames,
    ): array {
        $lines = [];
        $subtotalSum = 0.0;

        foreach ($addons as $addonEntry) {
            $addonId = (string) $addonEntry['product_id'];
            $link = $addonLinks->get($parentId.'|'.$addonId);
            $addonProduct = $link?->addonProduct;

            if (! $link instanceof ProductAddon || ! $addonProduct instanceof Product) {
                return [[], 0.0, response()->json(['message' => 'One or more selected add-ons are no longer available for this item.'], 422)];
            }

            $addonUnitPrice = $link->price_override !== null ? (float) $link->price_override : (float) $addonProduct->selling_price;
            $addonQty = (int) $addonEntry['per_unit_quantity'] * $parentQuantity;
            $addonSubtotal = $addonUnitPrice * $addonQty;
            $subtotalSum += $addonSubtotal;

            $availabilityProducts[$addonProduct->id] = $addonProduct;
            $productNames[$addonProduct->id] = $addonProduct->name;

            $lines[] = [
                'parent_line_key' => $lineKey,
                'parent_product_id' => $parentId,
                'product_id' => $addonProduct->id,
                'quantity' => $addonQty,
                'unit_price' => $addonUnitPrice,
                'subtotal' => $addonSubtotal,
            ];
        }

        return [$lines, $subtotalSum, null];
    }

    /**
     * @param  array<int, array<string, mixed>>  $orderItems
     */
    public function persistOrderItems(OnlineOrder $order, array $orderItems): void
    {
        $createdIdsByKey = [];

        foreach ($orderItems as $item) {
            $parentLineId = ! empty($item['parent_line_key'])
                ? ($createdIdsByKey[$item['parent_line_key']] ?? null)
                : null;

            $attributes = array_diff_key($item, array_flip(['line_key', 'parent_line_key', 'parent_product_id']));
            $attributes['parent_line_id'] = $parentLineId;

            $created = $order->items()->create($attributes);

            if (! empty($item['line_key'])) {
                $createdIdsByKey[$item['line_key']] = $created->id;
            }
        }
    }
}
