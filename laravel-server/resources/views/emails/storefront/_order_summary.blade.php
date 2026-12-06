<table style="width: 100%; border-collapse: collapse; margin: 16px 0;">
    @php
        $addonsByParent = $order->items->whereNotNull('parent_line_id')->groupBy('parent_line_id');
        $rootItems = $order->items->whereNull('parent_line_id');
        $rootIds = $rootItems->pluck('id')->flip();
        $orphanAddons = $order->items->whereNotNull('parent_line_id')->filter(fn ($item) => ! $rootIds->has($item->parent_line_id));
        $showSize = \App\Support\StoreTypes::normalize($order->store?->store_type) !== 'pharmacy';
        $formatName = function ($product, $fallback) use ($showSize) {
            $name = $product?->name ?? $fallback;
            $size = $showSize ? trim((string) ($product?->strength ?? '')) : '';
            return $size === '' ? $name : "{$name} – {$size}";
        };
    @endphp
    @foreach ($rootItems as $item)
        <tr>
            <td style="padding: 6px 0; border-bottom: 1px solid #e5e7eb;">{{ $formatName($item->product, 'Item') }} &times; {{ $item->quantity }}</td>
            <td style="padding: 6px 0; border-bottom: 1px solid #e5e7eb; text-align: right;">{{ $currency }} {{ number_format((float) $item->subtotal, 2) }}</td>
        </tr>
        @foreach ($addonsByParent->get($item->id, collect()) as $addon)
            <tr>
                <td style="padding: 4px 0; padding-left: 20px; border-bottom: 1px solid #f3f4f6; color: #4b5563; font-size: 13px;">+ {{ $formatName($addon->product, 'Add-on') }} &times; {{ $addon->quantity }}</td>
                <td style="padding: 4px 0; border-bottom: 1px solid #f3f4f6; text-align: right; color: #4b5563; font-size: 13px;">{{ $currency }} {{ number_format((float) $addon->subtotal, 2) }}</td>
            </tr>
        @endforeach
    @endforeach
    @foreach ($orphanAddons as $addon)
        <tr>
            <td style="padding: 4px 0; padding-left: 20px; border-bottom: 1px solid #f3f4f6; color: #4b5563; font-size: 13px;">+ {{ $formatName($addon->product, 'Add-on') }} &times; {{ $addon->quantity }}</td>
            <td style="padding: 4px 0; border-bottom: 1px solid #f3f4f6; text-align: right; color: #4b5563; font-size: 13px;">{{ $currency }} {{ number_format((float) $addon->subtotal, 2) }}</td>
        </tr>
    @endforeach
    @foreach ($order->serviceItems as $item)
        <tr>
            <td style="padding: 6px 0; border-bottom: 1px solid #e5e7eb;">{{ $item->service->name ?? 'Service' }} &times; {{ $item->quantity }}</td>
            <td style="padding: 6px 0; border-bottom: 1px solid #e5e7eb; text-align: right;">{{ $currency }} {{ number_format((float) $item->subtotal, 2) }}</td>
        </tr>
    @endforeach
    <tr>
        <td style="padding: 8px 0;"><strong>Total</strong></td>
        <td style="padding: 8px 0; text-align: right;"><strong>{{ $currency }} {{ number_format((float) $order->total_amount, 2) }}</strong></td>
    </tr>
</table>
<p style="margin: 0 0 6px 0;"><strong>Fulfilment:</strong> {{ $order->fulfilment_method === 'delivery' ? 'Delivery' : 'Pickup' }}</p>
<p style="margin: 0 0 6px 0;"><strong>Payment:</strong>
    @if ($order->payment_method === 'paystack') Paid online
    @elseif ($order->payment_method === 'transfer') Transfer / mobile money, not yet confirmed
    @else To be paid at handover @endif
</p>
