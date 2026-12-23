<?php

namespace App\Services\Catalog;

class CatalogStrengthSanity
{
    private const RATIO = 10;

    /** @var array<string, list<float>> */
    private array $seen = [];

    public function check(array $fields): ?string
    {
        $group = hash('sha256', json_encode([
            CatalogNormalizer::name($fields['brand'] ?? $fields['name'] ?? null),
            CatalogNormalizer::name($fields['generic_name'] ?? null),
            CatalogNormalizer::form($fields['dosage_form'] ?? null),
        ]));

        if (preg_match('/\d+(?:\.\d+)?/', (string) ($fields['strength'] ?? ''), $match) !== 1 || (float) $match[0] <= 0) {
            return null;
        }

        $value = (float) $match[0];
        $others = $this->seen[$group] ?? [];
        $this->seen[$group][] = $value;

        if ($others === []) {
            return null;
        }

        sort($others);
        $mid = intdiv(count($others), 2);
        $median = count($others) % 2 ? $others[$mid] : ($others[$mid - 1] + $others[$mid]) / 2;

        return $median > 0 && $value > self::RATIO * $median
            ? sprintf('warning: strength %s is more than %dx the family median %s', $fields['strength'], self::RATIO, rtrim(rtrim(number_format($median, 4, '.', ''), '0'), '.'))
            : null;
    }
}
