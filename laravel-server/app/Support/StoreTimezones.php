<?php

namespace App\Support;

final class StoreTimezones
{
    private const BY_CURRENCY = [
        'NGN' => 'Africa/Lagos',
        'XAF' => 'Africa/Douala',
        'GHS' => 'Africa/Accra',
        'KES' => 'Africa/Nairobi',
        'ZAR' => 'Africa/Johannesburg',
    ];

    public static function forCurrency(?string $currency): string
    {
        $code = strtoupper(trim((string) $currency)) ?: CurrencyTotals::FALLBACK_CURRENCY;

        return self::BY_CURRENCY[$code] ?? 'UTC';
    }
}
