<?php

namespace App\Services\Admin\StoreList;

use App\Support\CurrencyTotals;

final class PhoneSearch
{
    public const MIN_DIGITS = 7;

    private const CALLING_CODES = [
        'NGN' => '234',
        'XAF' => '237',
        'GHS' => '233',
        'KES' => '254',
        'ZAR' => '27',
    ];

    private const INTERNATIONAL_MIN_DIGITS = 11;

    public static function digits(string $term): ?string
    {
        $term = trim($term);
        $digits = preg_replace('/\D/', '', $term) ?? '';

        if (strlen($digits) < self::MIN_DIGITS || preg_match('/[^\d\s+\-().]/', $term)) {
            return null;
        }

        $national = match (true) {
            str_starts_with($term, '+') || str_starts_with($digits, '00') => self::withoutCallingCode(str_starts_with($digits, '00') ? substr($digits, 2) : $digits, false),
            str_starts_with($digits, '0') => substr($digits, 1),
            default => self::withoutCallingCode($digits, true),
        };

        return strlen($national) >= self::MIN_DIGITS ? $national : null;
    }

    public static function international(?string $phone, ?string $currency): ?string
    {
        $phone = trim((string) $phone);
        $digits = preg_replace('/\D/', '', $phone) ?? '';

        if (strlen($digits) < 7) {
            return null;
        }

        if (str_starts_with($phone, '+')) {
            return $digits;
        }

        if (str_starts_with($digits, '00')) {
            return substr($digits, 2);
        }

        $code = self::CALLING_CODES[strtoupper(trim((string) $currency)) ?: CurrencyTotals::FALLBACK_CURRENCY] ?? null;

        return match (true) {
            $code === null => null,
            str_starts_with($digits, '0') => $code.substr($digits, 1),
            str_starts_with($digits, $code) && strlen($digits) >= self::INTERNATIONAL_MIN_DIGITS => $digits,
            default => $code.$digits,
        };
    }

    public static function digitsSql(string $column): string
    {
        $sql = "COALESCE({$column}, '')";

        foreach ([' ', '-', '+', '(', ')', '.'] as $character) {
            $sql = "REPLACE({$sql}, '{$character}', '')";
        }

        return $sql;
    }

    private static function withoutCallingCode(string $digits, bool $onlyWhenLong): string
    {
        foreach (self::CALLING_CODES as $code) {
            if (str_starts_with($digits, $code) && (! $onlyWhenLong || strlen($digits) >= self::INTERNATIONAL_MIN_DIGITS)) {
                return substr($digits, strlen($code));
            }
        }

        return $digits;
    }
}
