@extends('emails.layouts.master')

@php
    $money = fn (?string $currency, float $amount) => \App\Support\CurrencyTotals::format($currency, $amount);
    $stores = $summary['stores'];
    $single = count($stores) === 1;
    $serif = "Georgia, 'Playfair Display', 'Times New Roman', serif";
    $units = fn (float $u) => floor($u) == $u ? number_format($u) : number_format($u, 2);
    $combined = collect($summary['revenue'])
        ->map(fn (float $amount, string $currency) => $money($currency, $amount))
        ->implode(' and ');
    $cell = 'padding: 10px 0; border-bottom: 1px solid #e2e8f0; font-size: 15px;';
@endphp

@section('content')
    <h2 style="font-family: {{ $serif }}; color: #0f172a; font-size: 26px; margin-bottom: 8px;">Your {{ $year }} with DumosRx</h2>
    <p style="color: #b7862c; font-size: 13px; letter-spacing: 1px; text-transform: uppercase; margin-bottom: 24px;">A look back at your year</p>

    <p>Hi {{ $owner->first_name ?: 'there' }},</p>

    <p>Happy New Year from all of us at DumosRx! We hope {{ $year + 1 }} brings you and your team good health and a great year in business. Before it gets going, here is a look back at what you achieved in {{ $year }}.</p>

    @if ($single)
        @php($s = $stores[0])
        <p>
            You made <strong>{{ number_format($s['sales']) }} {{ $s['sales'] === 1 ? 'sale' : 'sales' }}</strong> at {{ $s['store_name'] }} in {{ $year }}@if ($s['best_day']), and your best day was <strong>{{ $s['best_day']['date'] }}</strong>, when you took {{ $money($s['currency'], $s['best_day']['revenue']) }}@endif.
        </p>
    @else
        <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="background-color: #064e3b; border-radius: 12px; margin-bottom: 24px;">
            <tr>
                <td style="padding: 24px; color: #ffffff;">
                    <p style="margin: 0 0 6px; color: #fcd34d; font-size: 13px; text-transform: uppercase; letter-spacing: 1px;">Across your {{ count($stores) }} stores</p>
                    <p style="margin: 0; font-family: {{ $serif }}; font-size: 24px;">{{ $combined }}</p>
                    <p style="margin: 6px 0 0; font-size: 15px;">from {{ number_format($summary['sales']) }} sales</p>
                </td>
            </tr>
        </table>
    @endif

    @foreach ($stores as $s)
        @if (! $single)
            <h3 style="font-family: {{ $serif }}; color: #064e3b; font-size: 20px; margin: 28px 0 8px; border-bottom: 2px solid #b7862c; padding-bottom: 6px;">{{ $s['store_name'] }}</h3>
        @endif
        <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="border-collapse: collapse; margin-bottom: 16px;">
            <tr>
                <td style="{{ $cell }} color: #475569;">Total sales</td>
                <td style="{{ $cell }} text-align: right; color: #0f172a; font-weight: 700;">{{ $money($s['currency'], $s['revenue']) }}</td>
            </tr>
            <tr>
                <td style="{{ $cell }} color: #475569;">Transactions</td>
                <td style="{{ $cell }} text-align: right; color: #0f172a; font-weight: 700;">{{ number_format($s['sales']) }}</td>
            </tr>
            @if ($s['best_day'])
                <tr>
                    <td style="{{ $cell }} color: #475569;">Best day</td>
                    <td style="{{ $cell }} text-align: right; color: #0f172a;">{{ $s['best_day']['date'] }} &middot; {{ $money($s['currency'], $s['best_day']['revenue']) }}</td>
                </tr>
            @endif
            @if ($s['busiest_month'])
                <tr>
                    <td style="{{ $cell }} color: #475569;">Busiest month</td>
                    <td style="{{ $cell }} text-align: right; color: #0f172a;">{{ $s['busiest_month']['name'] }} &middot; {{ number_format($s['busiest_month']['sales']) }} sales</td>
                </tr>
            @endif
            @if ($s['growth_pct'] !== null)
                <tr>
                    <td style="{{ $cell }} color: #475569;">Compared with {{ $year - 1 }}</td>
                    <td style="{{ $cell }} text-align: right; color: {{ $s['growth_pct'] >= 0 ? '#047857' : '#b45309' }}; font-weight: 700;">{{ $s['growth_pct'] >= 0 ? 'Up' : 'Down' }} {{ number_format(abs($s['growth_pct']), 1) }}%</td>
                </tr>
            @endif
        </table>

        @if ($s['top_products'])
            <p style="font-family: {{ $serif }}; color: #0f172a; font-size: 17px; margin: 20px 0 8px;">Your top sellers</p>
            <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="border-collapse: collapse; margin-bottom: 16px;">
                @foreach ($s['top_products'] as $i => $product)
                    <tr>
                        <td style="{{ $cell }} width: 28px; color: #b7862c; font-family: {{ $serif }}; font-weight: 700;">{{ $i + 1 }}</td>
                        <td style="{{ $cell }} color: #0f172a;">{{ $product['name'] }}</td>
                        <td style="{{ $cell }} text-align: right; color: #475569;">{{ $units($product['units']) }} sold</td>
                    </tr>
                @endforeach
            </table>
        @endif
    @endforeach

    <p style="margin-top: 28px;">Thank you for running your business with DumosRx in {{ $year }}. We are grateful for your trust and look forward to the year ahead with you.</p>

    <p style="font-family: {{ $serif }}; color: #064e3b;">The DumosRx team</p>
@endsection
