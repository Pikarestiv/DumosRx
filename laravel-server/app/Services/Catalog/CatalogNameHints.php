<?php

namespace App\Services\Catalog;

use Illuminate\Support\Str;

class CatalogNameHints
{
    private const EXTRA_FORMS = [
        'syr' => 'syrup', 'oint' => 'ointment', 'gel' => 'gel', 'gels' => 'gel', 'lotion' => 'lotion', 'lotions' => 'lotion',
        'spray' => 'spray', 'sprays' => 'spray', 'suppository' => 'suppository', 'suppositories' => 'suppository',
    ];

    private const GRAM_STRENGTH_FORMS = ['tablet', 'capsule', 'caplet', 'injection', 'suppository'];

    private const BEFORE = '(?<![a-z0-9.\/])';

    private const AFTER = '(?![a-z0-9\/])';

    private const NUMBER = '\d+(?:\.\d+)?';

    /** @return array{strength: ?string, dosage_form: ?string, pack_size: ?string, remainder: string} */
    public static function from(?string $name): array
    {
        $text = Str::ascii(trim((string) $name));
        $form = self::single(array_map(
            fn (string $word) => CatalogNormalizer::FORMS[$word] ?? self::EXTRA_FORMS[$word],
            array_filter(explode(' ', CatalogNormalizer::name($text)), fn (string $word) => isset(CatalogNormalizer::FORMS[$word]) || isset(self::EXTRA_FORMS[$word])),
        ));
        $gramStrength = in_array($form, self::GRAM_STRENGTH_FORMS, true);
        $units = $gramStrength ? 'mg|mcg|ug|g|iu|%' : 'mg|mcg|ug|iu|%';
        $strengthPattern = '/'.self::BEFORE.'(?:'.self::NUMBER.'\s*(?:mg|mcg|ug|g|iu)?\s*\/\s*(?:'.self::NUMBER.'\s*)?(?:mg|mcg|ug|g|iu|ml)|'.self::NUMBER.'\s*(?:'.$units.'))'.self::AFTER.'/i';
        $packPattern = '/'.self::BEFORE.'(?:'.self::NUMBER.'\s*(?:ml|cl|l|ltr|litres?|kg'.($gramStrength ? '' : '|g').')|\d+\s*x\s*\d+)'.self::AFTER.'/i';

        preg_match_all($strengthPattern, $text, $strengths);
        $strength = self::single(array_map(CatalogNormalizer::strength(...), $strengths[0]));
        if ($strength !== null) {
            $text = preg_replace($strengthPattern, ' ', $text);
        }
        preg_match_all($packPattern, $text, $packs);
        $forms = implode('|', array_keys([...CatalogNormalizer::FORMS, ...self::EXTRA_FORMS]));
        $remainder = preg_replace(["/\b(?:{$forms})\b/i", $packPattern, '/\s+/'], [' ', ' ', ' '], $text);

        return [
            'strength' => $strength,
            'dosage_form' => $form,
            'pack_size' => self::single(array_map(CatalogNormalizer::packSize(...), $packs[0])),
            'remainder' => trim($remainder),
        ];
    }

    /** @return array{derived_strength?: string, derived_form?: string} */
    public static function derived(array $observation): array
    {
        $hints = self::from($observation['name'] ?? null);
        $strength = CatalogNormalizer::strength($observation['strength'] ?? null);
        $form = CatalogNormalizer::name($observation['dosage_form'] ?? null) === '' ? '' : CatalogNormalizer::form($observation['dosage_form']);
        $contradicts = fn (string $stored, ?string $hint) => $stored !== '' && $hint !== null && $hint !== $stored;
        if ($contradicts($strength, $hints['strength']) || $contradicts($form, $hints['dosage_form'])) {
            return [];
        }

        return array_filter([
            'derived_strength' => $strength === '' ? $hints['strength'] : null,
            'derived_form' => $form === '' ? $hints['dosage_form'] : null,
        ], fn (?string $value) => $value !== null);
    }

    /** @param list<string> $values */
    private static function single(array $values): ?string
    {
        $values = array_values(array_unique($values));

        return count($values) === 1 ? $values[0] : null;
    }
}
