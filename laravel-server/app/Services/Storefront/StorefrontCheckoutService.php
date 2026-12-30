<?php

namespace App\Services\Storefront;

use App\Exceptions\PaymentReferenceAlreadyUsedException;
use App\Exceptions\StorefrontStockUnavailableException;
use App\Models\Notification;
use App\Models\OnlineOrder;
use App\Models\OnlineOrderItem;
use App\Models\Product;
use App\Models\Service;
use App\Models\StockBatch;
use App\Models\Store;
use App\Models\Storefront;
use App\Models\StorefrontPaymentIntent;
use App\Models\User;
use App\Services\OnlineOrders\OnlineOrderColumns;
use App\Services\Payment\PaymentService;
use App\Services\Units\UnitAvailability;
use Illuminate\Database\QueryException;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

class StorefrontCheckoutService
{
    public function __construct(
        private readonly StorefrontCatalogService $catalogService,
        private readonly StorefrontPaymentService $paymentService,
        private readonly StorefrontOrderNotifier $notifier,
        private readonly StorefrontAddonPricer $addonPricer,
    ) {}

    public function availableQuantity(Store $store, string $productId): float
    {
        $today = now($store->timezone ?: 'UTC')->toDateString();
        $inStock = (float) StockBatch::where('product_id', $productId)
            ->where(fn ($q) => $q->where('store_id', $store->id)->orWhereNull('store_id'))
            ->where('is_active', true)
            ->where(fn ($q) => $q->whereNull('expiry_date')->orWhereDate('expiry_date', '>=', $today))
            ->sum('quantity');

        $pending = $this->committedQuantity($store, $productId, fn ($q) => $q->where('order_status', 'pending'));
        $unrecorded = OnlineOrderColumns::exist() ? $this->committedQuantity($store, $productId, fn ($q) => $q
            ->where('order_status', 'fulfilled')
            ->whereNull('sale_recorded_at')
            ->where('fulfilled_at', '>=', now()->subHours((int) config('dumos.storefront.unrecorded_reservation_hours', 24))),
        ) : 0.0;

        $quantitySide = $inStock - $pending - $unrecorded;
        if (! UnitAvailability::enabled() || ! Product::whereKey($productId)->whereNotNull('unit_tracking')->exists()) {
            return $quantitySide;
        }

        return min($quantitySide, app(UnitAvailability::class)->deviceSide($store->id, $productId, $pending));
    }

    private function committedQuantity(Store $store, string $productId, callable $status): float
    {
        return (float) OnlineOrderItem::where('product_id', $productId)
            ->whereHas('order', fn ($q) => $q->where('store_id', $store->id)->where($status))
            ->sum('quantity');
    }

    /**
     * @param  array<int, array<string, mixed>>  $orderItems
     * @param  array<string, string>  $productNames
     * @param  Collection<string, Product>|null  $products  keyed by id, carrying track_stock, is_available and selling_price; a model without selling_price reads as price on request, so its top-level line is refused
     */
    public function checkAvailability(Store $store, array $orderItems, array $productNames, ?Collection $products = null): ?JsonResponse
    {
        $requestedByProduct = [];
        foreach ($orderItems as $item) {
            if (empty($item['product_id'])) {
                continue;
            }
            $productId = (string) $item['product_id'];
            if (empty($item['parent_line_key']) && $products?->get($productId)?->isPriceOnRequest()) {
                return response()->json(['message' => 'Ask the store for the price of '.($productNames[$productId] ?? 'this item').'.'], 422);
            }
            $requestedByProduct[$productId] = ($requestedByProduct[$productId] ?? 0) + (int) ($item['quantity'] ?? 0);
        }

        foreach ($requestedByProduct as $productId => $totalQuantity) {
            $product = $products?->get($productId);
            $name = $productNames[$productId] ?? 'this item';

            if ($product?->is_available === false) {
                return response()->json(['message' => "{$name} is not available right now."], 422);
            }

            if ($product?->track_stock === false) {
                continue;
            }

            if ($this->availableQuantity($store, $productId) < $totalQuantity) {
                return response()->json([
                    'message' => "Insufficient stock for {$name}.",
                ], 422);
            }
        }

        return null;
    }

    /**
     * @param  array<int, array<string, mixed>>  $items
     * @return array{0: float, 1: array, 2: ?JsonResponse, 3: array<string, string>}
     */
    public function priceCart(Store $store, array $items): array
    {
        $productIds = collect($items)->filter(fn ($item) => empty($item['service_id']))->pluck('product_id')->unique()->values();
        $products = $productIds->isEmpty() ? collect() : $this->catalogService->storeProducts($store)
            ->whereIn('id', $productIds)
            ->get()
            ->keyBy('id');

        if ($products->count() !== $productIds->count()) {
            $standaloneError = $this->addonPricer->standaloneAddonError($store, $productIds->diff($products->keys()));
            if ($standaloneError) {
                return [0.0, [], $standaloneError, []];
            }
            abort(404);
        }

        $services = $this->bookableServices($store, collect($items)->pluck('service_id')->filter()->unique());
        $hasAddons = collect($items)->contains(fn ($item) => ! empty($item['addons']));
        $addonLinks = $hasAddons ? $this->addonPricer->addonProductsForParents($store, $productIds) : collect();

        $totalAmount = 0.0;
        $orderItems = [];
        $availabilityProducts = $products->all();
        $productNames = $products->pluck('name', 'id')->all();

        foreach ($items as $index => $item) {
            if (! empty($item['service_id'])) {
                $unitPrice = (float) $services[$item['service_id']]->price;
                $subtotal = round($unitPrice * $item['quantity'], 2);
                $totalAmount = round($totalAmount + $subtotal, 2);

                $orderItems[] = [
                    'service_id' => $item['service_id'],
                    'quantity' => $item['quantity'],
                    'unit_price' => $unitPrice,
                    'subtotal' => $subtotal,
                ];

                continue;
            }

            $parentId = (string) $item['product_id'];
            $lineKey = 'line-'.$index;
            $parentUnitPrice = (float) $products[$parentId]->selling_price;
            $parentSubtotal = round($parentUnitPrice * $item['quantity'], 2);
            $totalAmount = round($totalAmount + $parentSubtotal, 2);

            $orderItems[] = [
                'line_key' => $lineKey,
                'product_id' => $parentId,
                'quantity' => $item['quantity'],
                'unit_price' => $parentUnitPrice,
                'subtotal' => $parentSubtotal,
            ];

            if (! empty($item['addons'])) {
                [$addonLines, $addonsSubtotal, $addonError] = $this->addonPricer->priceForParent(
                    $parentId,
                    $lineKey,
                    (int) $item['quantity'],
                    $item['addons'],
                    $addonLinks,
                    $availabilityProducts,
                    $productNames,
                );
                if ($addonError) {
                    return [0.0, [], $addonError, $productNames];
                }
                $totalAmount = round($totalAmount + $addonsSubtotal, 2);
                array_push($orderItems, ...$addonLines);
            }
        }

        $stockError = $this->checkAvailability($store, $orderItems, $productNames, collect($availabilityProducts));
        if ($stockError) {
            return [0.0, [], $stockError, $productNames];
        }

        return [round((float) $totalAmount, 2), $orderItems, null, $productNames];
    }

    /**
     * @param  Collection<int, string>  $ids
     * @return Collection<string, Service>
     */
    private function bookableServices(Store $store, Collection $ids): Collection
    {
        if ($ids->isEmpty()) {
            return collect();
        }

        $services = Storefront::where('user_id', $store->user_id)->value('show_services')
            ? Service::where('store_id', $store->id)->where('is_active', true)->where('price', '>', 0)->whereIn('id', $ids)->get()->keyBy('id')
            : collect();

        if ($services->count() !== $ids->count()) {
            abort(404);
        }

        return $services;
    }

    public function initializePayment(
        Store $store,
        array $validated,
        PaymentService $paymentService,
        ?string $origin = null,
    ): JsonResponse {
        [$totalAmount, $orderItems, $error] = $this->priceCart($store, $validated['items']);
        if ($error) {
            return $error;
        }

        return $this->paymentService->initializePayment(
            $store,
            $totalAmount,
            $orderItems,
            $validated,
            $paymentService,
            $origin,
        );
    }

    public function placeOrder(
        Store $store,
        array $validated,
        PaymentService $paymentService,
    ): JsonResponse {
        $reference = $validated['payment_method'] === 'paystack'
            ? ($validated['paystack_reference'] ?? null)
            : null;

        try {
            [$totalAmount, $orderItems, $error, $productNames] = $this->priceCart($store, $validated['items']);
        } catch (\Symfony\Component\HttpKernel\Exception\HttpException $e) {
            $refund = $this->paymentService->refundUnfulfillableCheckout($store, $reference, $validated['items'], $paymentService);
            if ($refund) {
                return $refund;
            }
            throw $e;
        }

        if ($error) {
            return $this->paymentService->refundUnfulfillableCheckout($store, $reference, $validated['items'], $paymentService) ?? $error;
        }

        $reuseError = $this->paymentService->checkReferenceNotReused($validated['paystack_reference'] ?? null);
        if ($reuseError) {
            return $reuseError;
        }

        $paymentStatus = 'pending';
        $intent = null;
        if ($validated['payment_method'] === 'paystack') {
            [$payError, $intent] = $this->paymentService->verifyPaystackPayment(
                $store,
                $validated['paystack_reference'],
                $totalAmount,
                $orderItems,
                $paymentService,
            );
            if ($payError) {
                return $payError;
            }
            $paymentStatus = 'paid';
        }

        try {
            $order = DB::transaction(function () use ($store, $validated, $totalAmount, $paymentStatus, $orderItems, $productNames, $intent) {
                Store::where('id', $store->id)->lockForUpdate()->first();

                $flags = Product::whereIn('id', collect($orderItems)->pluck('product_id')->filter()->all())
                    ->get(['id', 'track_stock', 'is_available', 'selling_price'])
                    ->keyBy('id');
                $stockError = $this->checkAvailability($store, $orderItems, $productNames, $flags);
                if ($stockError) {
                    throw new StorefrontStockUnavailableException($stockError);
                }

                if ($intent) {
                    $locked = StorefrontPaymentIntent::where('id', $intent->id)->lockForUpdate()->first();
                    if (! $locked || ! in_array($locked->status, StorefrontPaymentIntent::CLAIMABLE_STATUSES, true)) {
                        throw new PaymentReferenceAlreadyUsedException;
                    }
                }

                $order = OnlineOrder::create([
                    'store_id' => $store->id,
                    'customer_name' => $validated['customer_name'],
                    'customer_phone' => $validated['customer_phone'],
                    'customer_email' => $validated['customer_email'] ?? null,
                    'customer_address' => $validated['customer_address'] ?? null,
                    'fulfilment_method' => $validated['fulfilment_method'] ?? 'pickup',
                    'total_amount' => $totalAmount,
                    'payment_method' => $validated['payment_method'],
                    'payment_status' => $paymentStatus,
                    'order_status' => 'pending',
                    'paystack_reference' => $validated['paystack_reference'] ?? null,
                    'synced_at' => now(),
                ]);

                $this->addonPricer->persistOrderItems($order, $orderItems);

                if ($intent) {
                    $locked->update([
                        'status' => 'consumed',
                        'online_order_id' => $order->id,
                        'consumed_at' => now(),
                    ]);
                }

                return $order;
            });
        } catch (StorefrontStockUnavailableException $e) {
            return $this->paymentService->refundUnfulfillableCheckout($store, $reference, $validated['items'], $paymentService)
                ?? $e->getResponse();
        } catch (PaymentReferenceAlreadyUsedException $e) {
            return response()->json(['message' => 'This payment reference has already been used for another order.'], 422);
        } catch (QueryException $e) {
            if (! empty($validated['paystack_reference']) && str_contains($e->getMessage(), 'paystack_reference')) {
                return response()->json(['message' => 'This payment reference has already been used for another order.'], 422);
            }
            throw $e;
        }

        $storeUserIds = User::where('store_id', $store->id)->orWhere('id', $store->user_id)->pluck('id');
        Notification::bulkCreateFor($storeUserIds, array_merge([
            'title' => 'New Online Order',
            'message' => "Order #{$order->id} placed by {$order->customer_name} for {$totalAmount}.",
            'type' => 'online_order',
        ], OnlineOrderColumns::notificationColumnsExist() ? ['store_id' => $store->id, 'online_order_id' => $order->id] : []));

        dispatch(fn () => $this->notifier->send($order, $store))->afterResponse();

        return response()->json([
            'message' => 'Order placed successfully',
            'order' => $order->load(['items', 'serviceItems']),
        ], 201);
    }
}
