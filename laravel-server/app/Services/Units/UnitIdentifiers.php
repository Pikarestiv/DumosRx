<?php

namespace App\Services\Units;

/** Identifier normalisation shared by push and settlement; mirrors client/lib/units/identifier-normalise.ts. */
final class UnitIdentifiers
{
    public static function imei(mixed $value): ?string
    {
        $digits = preg_replace('/\D+/', '', (string) ($value ?? ''));

        return $digits === '' ? null : substr($digits, 0, 32);
    }

    public static function serial(mixed $value): ?string
    {
        $text = strtoupper(preg_replace('/\s+/', '', trim((string) ($value ?? ''))));

        return $text === '' ? null : substr($text, 0, 100);
    }

    /** @return list<array{0: string, 1: string}> [kind, value] keys this unit claims */
    public static function keys(object|array $unit): array
    {
        $get = fn (string $k) => is_array($unit) ? ($unit[$k] ?? null) : ($unit->{$k} ?? null);
        $keys = [];
        foreach (['imei_1', 'imei_2'] as $column) {
            if ($v = self::imei($get($column))) {
                $keys[] = ['imei', $v];
            }
        }
        if ($v = self::serial($get('serial_number'))) {
            $keys[] = ['serial', $v];
        }

        return array_values(array_unique($keys, SORT_REGULAR));
    }
}
