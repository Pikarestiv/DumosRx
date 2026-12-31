<?php

namespace App\Services\Catalog;

use Illuminate\Support\Str;

class CatalogNormalizer
{
    public const FORMS = [
        'tab' => 'tablet', 'tabs' => 'tablet', 'tablet' => 'tablet', 'tablets' => 'tablet',
        'cap' => 'capsule', 'caps' => 'capsule', 'capsule' => 'capsule', 'capsules' => 'capsule',
        'caplet' => 'caplet', 'caplets' => 'caplet',
        'syrup' => 'syrup', 'syrups' => 'syrup', 'syp' => 'syrup',
        'suspension' => 'suspension', 'suspensions' => 'suspension', 'susp' => 'suspension',
        'injection' => 'injection', 'injections' => 'injection', 'inj' => 'injection',
        'cream' => 'cream', 'creams' => 'cream',
        'ointment' => 'ointment', 'ointments' => 'ointment',
        'drop' => 'drops', 'drops' => 'drops',
        'sachet' => 'sachet', 'sachets' => 'sachet',
    ];

    public static function name(?string $value): string
    {
        $text = str_replace('&', ' and ', self::lower($value));

        return trim(preg_replace('/[^a-z0-9]+/', ' ', $text));
    }

    public static function leadWord(?string $value): string
    {
        foreach (explode(' ', self::name($value)) as $word) {
            if ($word !== '' && preg_match('/\d/', $word) !== 1 && ! array_key_exists($word, self::FORMS)) {
                return mb_substr($word, 0, 100);
            }
        }

        return '';
    }

    public static function strength(?string $value): string
    {
        return self::decimals(preg_replace('/[^a-z0-9.\/%]/', '', self::commas(self::lower($value))));
    }

    public static function form(?string $value): string
    {
        $text = self::name($value);

        return self::FORMS[$text] ?? $text;
    }

    public static function packSize(?string $value): string
    {
        return self::decimals(preg_replace('/[^a-z0-9.\/*]/', '', self::commas(self::lower($value))));
    }

    public static function barcode(?string $value): ?string
    {
        $digits = preg_replace('/[\s-]+/', '', (string) $value);

        return preg_match('/^\d+$/', $digits) === 1 ? $digits : null;
    }

    private static function commas(string $value): string
    {
        $value = preg_replace('/(?<=\d),(?=\d{3}(?!\d))/', '', $value);

        return preg_replace('/(?<=\d),(?=\d)/', '.', $value);
    }

    private static function decimals(string $value): string
    {
        return preg_replace('/(?<![0-9])\.(?=[0-9])/', '0.', rtrim($value, '.'));
    }

    private static function lower(?string $value): string
    {
        return mb_strtolower(Str::ascii(trim((string) $value)));
    }
}
