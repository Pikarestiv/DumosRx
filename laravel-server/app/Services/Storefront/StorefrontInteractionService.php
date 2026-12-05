<?php

namespace App\Services\Storefront;

use App\Models\Notification;
use App\Models\OnlineOrder;
use App\Models\Product;
use App\Models\Store;
use App\Models\StorefrontPrescription;
use App\Models\User;
use App\Support\LineNesting;
use App\Support\StoreTypes;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class StorefrontInteractionService
{
    public function __construct(
        private readonly StorefrontCatalogService $catalogService,
    ) {}

    public function trackOrder(string $storeSlug, string $identifier): JsonResponse
    {
        $storefront = $this->catalogService->resolveStorefront($storeSlug);
        if (! $storefront) {
            return response()->json(['error' => 'Store unavailable'], 404);
        }

        $branches = $this->catalogService->getStorefrontBranches($storefront);
        $storeIds = $branches->pluck('id')->all();

        $order = OnlineOrder::whereIn('store_id', $storeIds)
            ->where(function ($q) use ($identifier) {
                $q->where('id', $identifier)
                    ->orWhere('paystack_reference', $identifier);
            })
            ->with(['items.product', 'serviceItems.service', 'store'])
            ->first();

        if (! $order) {
            return response()->json(['message' => 'Order not found.'], 404);
        }

        $customerParts = explode(' ', trim($order->customer_name));
        $maskedName = implode(' ', array_map(function ($part) {
            $len = mb_strlen($part);
            if ($len <= 2) {
                return $part;
            }

            return mb_substr($part, 0, 1).str_repeat('*', $len - 2).mb_substr($part, -1, 1);
        }, $customerParts));

        return response()->json([
            'order' => [
                'id' => $order->id,
                'code' => $order->code(),
                'fulfilment_method' => $order->fulfilment_method,
                'ready' => $order->ready_at !== null,
                'cancel_reason' => $order->cancel_reason,
                'payment_instructions' => $order->payment_method === 'transfer' ? $storefront->payment_instructions : null,
                'store_phone' => $order->store->phone,
                'whatsapp' => $storefront->whatsapp,
                'order_status' => $order->order_status,
                'payment_status' => $order->payment_status,
                'payment_method' => $order->payment_method,
                'total_amount' => $order->total_amount,
                'currency' => $this->catalogService->storeCurrency($order->store),
                'branch_name' => $order->store->name ?? 'Pharmacy Branch',
                'customer_name' => $maskedName,
                'created_at' => $order->created_at?->toIso8601String(),
                'items' => LineNesting::parentsBeforeChildren($order->items)->map(fn ($item) => [
                    'id' => $item->id,
                    'parent_line_id' => $item->parent_line_id,
                    'product_name' => $this->lineName($item->product, $order->store),
                    'quantity' => $item->quantity,
                    'is_service' => false,
                ])->concat($order->serviceItems->map(fn ($item) => [
                    'id' => $item->id,
                    'parent_line_id' => null,
                    'product_name' => $item->service->name ?? 'Service',
                    'quantity' => $item->quantity,
                    'is_service' => true,
                ]))->values(),
            ],
        ]);
    }

    private function lineName(?Product $product, ?Store $store): string
    {
        if (! $product) {
            return 'Medicine Item';
        }

        $size = trim((string) $product->strength);

        return $size === '' || StoreTypes::normalize($store?->store_type) === 'pharmacy'
            ? $product->name
            : "{$product->name} – {$size}";
    }

    public function uploadPrescription(string $storeSlug, Request $request): JsonResponse
    {
        $storefront = $this->catalogService->resolveStorefront($storeSlug);
        if (! $storefront) {
            return response()->json(['error' => 'Store unavailable'], 404);
        }

        $branch = $this->catalogService->resolveBranch(
            $storefront,
            $request->input('branch_id') ?? $request->input('branch'),
            $storeSlug,
        );

        if (! $branch || $branch->isSuspended() || ! $this->catalogService->storefrontEnabled($branch)) {
            return response()->json(['error' => 'Store unavailable'], 404);
        }

        $validated = $request->validate([
            'customer_name' => 'required|string|max:255',
            'customer_phone' => 'required|string|max:50',
            'notes' => 'nullable|string|max:1000',
            'branch_id' => 'nullable|string',
            'prescription_file' => 'required|file|mimes:pdf,jpg,jpeg,png|max:5120',
        ]);

        $path = $request->file('prescription_file')->store('storefront_prescriptions', 'public');

        $rx = StorefrontPrescription::create([
            'storefront_id' => $storefront->id,
            'store_id' => $branch->id,
            'customer_name' => $validated['customer_name'],
            'customer_phone' => $validated['customer_phone'],
            'file_path' => $path,
            'notes' => $validated['notes'] ?? null,
        ]);

        $storeUserIds = User::where('store_id', $branch->id)->orWhere('id', $branch->user_id)->pluck('id');
        Notification::bulkCreateFor($storeUserIds, [
            'title' => 'New Online Prescription',
            'message' => "New prescription #{$rx->prescription_number} uploaded by {$rx->customer_name}.",
            'type' => 'online_prescription',
        ]);

        return response()->json([
            'success' => true,
            'message' => 'Your prescription has been received. Our pharmacy team will review it and contact you.',
            'prescription_number' => $rx->prescription_number,
        ], 201);
    }
}
