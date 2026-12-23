<?php

namespace App\Services\Catalog;

use App\Models\NafdacProduct;

class CatalogMatcher
{
    public const NAME_HIGH_THRESHOLD = 1.0;

    public const NAME_POSSIBLE_THRESHOLD = 0.5;

    public const MIN_BARCODE_LENGTH = 8;

    public const SUFFIX_TOKENS = [
        'ds', 'ts', 'forte', 'extra', 'xtra', 'plus', 'max', 'strong', 'super', 'advance', 'advanced',
        'rapid', 'fast', 'duo', 'mini', 'junior', 'kids', 'child', 'children', 'infant', 'baby', 'adult',
        'night', 'day', 'cold', 'flu', 'sinus', 'sr', 'xr', 'cr', 'er', 'mr', 'la', 'xl', 'od',
    ];

    private const NOISE_TOKENS = ['and', 'with', 'mg', 'mcg', 'ug', 'g', 'kg', 'ml', 'l', 'iu'];

    private const MATCH = 'match';

    private const MISSING = 'missing';

    private const DIFFERS = 'differs';

    private const CONFLICT = 'conflict';

    public function matchFamily(array $observation, array $family): FamilyMatch
    {
        $fields = [
            'strength' => $this->compareStrength($observation['strength'] ?? null, $family['strength'] ?? null),
            'dosage_form' => $this->compareForm($observation['dosage_form'] ?? null, $family['dosage_form'] ?? null),
            'generic_name' => $this->compareTokens($observation['generic_name'] ?? null, $family['generic_name'] ?? null),
        ];
        $nameTokens = $this->nameTokens($observation['name'] ?? null);
        $familyTokens = $this->nameTokens(($family['brand'] ?? '') !== '' ? $family['brand'] : ($family['generic_name'] ?? null));
        $score = $this->overlap($nameTokens, $familyTokens);
        $suffixDiffers = array_intersect(
            array_merge(array_diff($nameTokens, $familyTokens), array_diff($familyTokens, $nameTokens)),
            self::SUFFIX_TOKENS,
        ) !== [];

        $differences = $this->differences($fields);
        if ($score < self::NAME_HIGH_THRESHOLD) {
            $differences[] = 'name';
        }
        if ($suffixDiffers) {
            $differences[] = 'name_suffix';
        }

        $conflict = in_array(self::CONFLICT, $fields, true);
        $grounded = $fields['strength'] === self::MATCH
            && $fields['dosage_form'] === self::MATCH
            && $fields['generic_name'] !== self::DIFFERS;

        if ($this->sharesIdentifier($observation, $family)) {
            if ($conflict) {
                return new FamilyMatch(FamilyMatch::CONFLICT, $differences);
            }
            $high = $grounded && ! $suffixDiffers && $score >= self::NAME_POSSIBLE_THRESHOLD;

            return new FamilyMatch($high ? FamilyMatch::HIGH : FamilyMatch::POSSIBLE, $differences);
        }

        if ($conflict || $score < self::NAME_POSSIBLE_THRESHOLD) {
            return new FamilyMatch(FamilyMatch::NONE, $differences);
        }
        $high = $grounded && $score >= self::NAME_HIGH_THRESHOLD;

        return new FamilyMatch($high ? FamilyMatch::HIGH : FamilyMatch::POSSIBLE, $differences);
    }

    public function matchVariant(array $observation, array $variant): VariantMatch
    {
        $fields = [
            'pack_size' => $this->compareValues(
                CatalogNormalizer::packSize($observation['pack_size'] ?? null),
                CatalogNormalizer::packSize($variant['pack_size'] ?? null),
            ),
            'barcode' => $this->compareValues(
                $this->barcode($observation['barcode'] ?? null),
                $this->barcode($variant['barcode'] ?? null),
            ),
            'nafdac_number' => $this->compareValues(
                $this->nafdac($observation['nafdac_number'] ?? null),
                $this->nafdac($variant['nafdac_number'] ?? null),
            ),
        ];
        $differences = $this->differences($fields);
        $conflict = in_array(self::CONFLICT, $fields, true);

        if ($fields['barcode'] === self::MATCH || $fields['nafdac_number'] === self::MATCH) {
            return new VariantMatch($conflict ? VariantMatch::CONFLICT : VariantMatch::SAME, $differences);
        }
        $same = $fields['pack_size'] === self::MATCH && ! $conflict;

        return new VariantMatch($same ? VariantMatch::SAME : VariantMatch::NEW_VARIANT, $differences);
    }

    private function sharesIdentifier(array $observation, array $family): bool
    {
        $barcode = $this->barcode($observation['barcode'] ?? null);
        $nafdac = $this->nafdac($observation['nafdac_number'] ?? null);

        return ($barcode !== '' && in_array($barcode, array_map($this->barcode(...), $family['barcodes'] ?? []), true))
            || ($nafdac !== '' && in_array($nafdac, array_map($this->nafdac(...), $family['nafdac_numbers'] ?? []), true));
    }

    private function compareStrength(?string $a, ?string $b): string
    {
        return $this->compareValues(CatalogNormalizer::strength($a), CatalogNormalizer::strength($b));
    }

    private function compareForm(?string $a, ?string $b): string
    {
        $tokensA = $this->formTokens($a);
        $tokensB = $this->formTokens($b);
        if ($tokensA === [] || $tokensB === []) {
            return self::MISSING;
        }
        if ($tokensA === $tokensB) {
            return self::MATCH;
        }
        $known = array_unique(CatalogNormalizer::FORMS);
        $knownA = array_intersect($tokensA, $known);
        $knownB = array_intersect($tokensB, $known);

        return $knownA !== [] && $knownB !== [] && array_intersect($knownA, $knownB) === [] ? self::CONFLICT : self::DIFFERS;
    }

    private function compareTokens(?string $a, ?string $b): string
    {
        $tokensA = $this->nameTokens($a);
        $tokensB = $this->nameTokens($b);
        if ($tokensA === [] || $tokensB === []) {
            return self::MISSING;
        }
        if ($tokensA === $tokensB) {
            return self::MATCH;
        }

        return array_intersect($tokensA, $tokensB) === [] ? self::CONFLICT : self::DIFFERS;
    }

    private function compareValues(string $a, string $b): string
    {
        if ($a === '' || $b === '') {
            return self::MISSING;
        }

        return $a === $b ? self::MATCH : self::CONFLICT;
    }

    /** @param array<string, string> $fields */
    private function differences(array $fields): array
    {
        $differences = [];
        foreach ($fields as $field => $state) {
            if ($state === self::MISSING) {
                $differences[] = "{$field}_missing";
            } elseif ($state !== self::MATCH) {
                $differences[] = $field;
            }
        }

        return $differences;
    }

    private function overlap(array $a, array $b): float
    {
        $union = array_unique(array_merge($a, $b));

        return $union === [] ? 0.0 : count(array_intersect($a, $b)) / count($union);
    }

    /** @return list<string> sorted, unique */
    private function nameTokens(?string $value): array
    {
        $tokens = array_filter(
            explode(' ', CatalogNormalizer::name($value)),
            fn (string $token) => $token !== ''
                && preg_match('/^x?\d/', $token) !== 1
                && ! in_array($token, self::NOISE_TOKENS, true)
                && ! array_key_exists($token, CatalogNormalizer::FORMS),
        );

        return $this->sortedUnique($tokens);
    }

    /** @return list<string> sorted, unique */
    private function formTokens(?string $value): array
    {
        $tokens = array_filter(explode(' ', CatalogNormalizer::name($value)), fn (string $token) => $token !== '');

        return $this->sortedUnique(array_map(CatalogNormalizer::form(...), $tokens));
    }

    private function sortedUnique(array $tokens): array
    {
        $tokens = array_values(array_unique($tokens));
        sort($tokens);

        return $tokens;
    }

    private function barcode(?string $value): string
    {
        $barcode = CatalogNormalizer::barcode($value) ?? '';

        return strlen($barcode) >= self::MIN_BARCODE_LENGTH ? $barcode : '';
    }

    private function nafdac(?string $value): string
    {
        $nrn = NafdacProduct::normalizeNrn($value);

        return NafdacProduct::isValidNormalizedNrn($nrn) ? $nrn : '';
    }
}
