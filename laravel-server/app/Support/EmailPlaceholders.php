<?php

namespace App\Support;

class EmailPlaceholders
{
    public const SAMPLE = ['name' => 'Ada Obi', 'first_name' => 'Ada', 'store_name' => 'Sample Store'];

    private const PATTERN = '/\{\{\s*([^{}]+?)\s*\}\}|%(name|first_name|store_name|user)%/i';

    /** @return array{name: string, first_name: string, store_name: string} */
    public static function values(?string $fullName, ?string $firstName, ?string $storeName): array
    {
        return [
            'name' => self::orFallback($fullName, 'there'),
            'first_name' => self::orFallback($firstName, 'there'),
            'store_name' => self::orFallback($storeName, 'your store'),
        ];
    }

    /** @param  array{name: string, first_name: string, store_name: string}  $values */
    public static function body(string $text, array $values, bool $isHtml): string
    {
        return self::replace($text, fn (string $value) => $isHtml ? e($value) : $value, $values);
    }

    /** @param  array{name: string, first_name: string, store_name: string}  $values */
    public static function subject(string $text, array $values): string
    {
        return self::replace($text, fn (string $value) => trim(preg_replace('/[\r\n]+/', ' ', $value)), $values);
    }

    /** @return array<int, string> */
    public static function unknown(string ...$texts): array
    {
        $unknown = [];
        foreach ($texts as $text) {
            preg_match_all(self::PATTERN, $text, $matches, PREG_SET_ORDER);
            foreach ($matches as $match) {
                if (($match[1] ?? '') !== '' && self::key($match[1]) === null) {
                    $unknown[] = $match[0];
                }
            }
        }

        return array_values(array_unique($unknown));
    }

    /** @param  array{name: string, first_name: string, store_name: string}  $values */
    private static function replace(string $text, callable $format, array $values): string
    {
        return preg_replace_callback(self::PATTERN, function (array $match) use ($format, $values) {
            $key = self::key($match[1] !== '' ? $match[1] : $match[2]);

            return $key === null ? $match[0] : $format($values[$key]);
        }, $text);
    }

    private static function key(string $token): ?string
    {
        return match (strtolower($token)) {
            'name', 'user' => 'name',
            'first_name' => 'first_name',
            'store_name' => 'store_name',
            default => null,
        };
    }

    private static function orFallback(?string $value, string $fallback): string
    {
        $value = trim((string) $value);

        return $value === '' ? $fallback : $value;
    }
}
