<?php

namespace App\Services\Catalog;

use App\Models\NafdacProduct;

class CatalogMatcher
{
    public const NAME_HIGH_THRESHOLD = 1.0;

    public const NAME_POSSIBLE_THRESHOLD = 0.5;

    public const GTIN_LENGTHS = [8, 12, 13, 14];

    public const RESTRICTED_GTIN8_PREFIX = '/^[02]/';

    public const RESTRICTED_GTIN13_PREFIX = '/^(?:2|0[24])/';

    public const SUFFIX_TOKENS = [
        'ds', 'ts', 'forte', 'extra', 'xtra', 'plus', 'max', 'strong', 'super', 'advance', 'advanced',
        'rapid', 'fast', 'duo', 'mini', 'junior', 'kids', 'child', 'children', 'infant', 'baby', 'adult',
        'night', 'day', 'cold', 'flu', 'sinus', 'sr', 'xr', 'cr', 'er', 'mr', 'la', 'xl', 'od',
    ];

    private const NOISE_TOKENS = ['and', 'with'];

    private const UNIT_TOKENS = ['mg', 'mcg', 'ug', 'g', 'kg', 'ml', 'l', 'iu', 'pct', 's'];

    private const MEASURE_PATTERN = '/^(?:\d+(?:p\d+)?(?:mg|mcg|ug|g|kg|ml|l|iu|pct|s)|\d*x\d+)$/';

    private const MATCH = 'match';

    private const MISSING = 'missing';

    private const DIFFERS = 'differs';

    private const CONFLICT = 'conflict';

    /**
     * @param  array<array-key, array>  $families
     * @return array<array-key, FamilyMatch>
     */
    public function matchFamilies(array $observation, array $families): array
    {
        $results = array_map(fn (array $family) => $this->matchFamily($observation, $family), $families);
        $viaHints = array_filter($results, fn (FamilyMatch $m) => $m->confidence === FamilyMatch::HIGH && $m->derived !== []);
        if (count($viaHints) > 1) {
            foreach ($viaHints as $key => $match) {
                $results[$key] = new FamilyMatch(FamilyMatch::POSSIBLE, $match->differences, $match->derived);
            }
        }

        return $results;
    }

    public function matchFamily(array $observation, array $family): FamilyMatch
    {
        $stored = $this->matchStoredFamily($observation, $family);
        $derived = CatalogNameHints::derived($observation);
        if ($derived === [] || $stored->confidence === FamilyMatch::CONFLICT) {
            return new FamilyMatch($stored->confidence, $stored->differences, $derived);
        }

        $filled = [...$observation, 'strength' => $derived['derived_strength'] ?? $observation['strength'] ?? null, 'dosage_form' => $derived['derived_form'] ?? $observation['dosage_form'] ?? null];
        $fields = [
            'strength' => $this->compareStrength($filled['strength'], $family['strength'] ?? null),
            'dosage_form' => $this->compareForm($filled['dosage_form'], $family['dosage_form'] ?? null),
            'generic_name' => $this->compareTokens($observation['generic_name'] ?? null, $family['generic_name'] ?? null),
        ];
        $lost = array_keys(array_filter([
            'derived_strength' => isset($derived['derived_strength']) && $fields['strength'] === self::CONFLICT,
            'derived_form' => isset($derived['derived_form']) && $fields['dosage_form'] === self::CONFLICT,
        ]));
        if ($lost !== []) {
            return new FamilyMatch(in_array(self::MATCH, $this->identifiers($observation, $family), true) ? FamilyMatch::POSSIBLE : FamilyMatch::NONE, [...$stored->differences, ...$lost], $derived);
        }

        $brand = ($family['brand'] ?? '') !== '' ? $family['brand'] : ($family['generic_name'] ?? null);
        $sameName = $this->nameTokens(CatalogNameHints::from($observation['name'] ?? null)['remainder'], $this->numbersIn($filled['strength']))
            === $this->nameTokens(CatalogNameHints::from($brand)['remainder'], $this->numbersIn($family['strength'] ?? null));
        $high = $sameName && $fields['strength'] === self::MATCH && $fields['dosage_form'] === self::MATCH && $fields['generic_name'] !== self::DIFFERS;

        return $high
            ? new FamilyMatch(FamilyMatch::HIGH, $this->differences($fields), $derived)
            : new FamilyMatch($stored->confidence, $stored->differences, $derived);
    }

    private function matchStoredFamily(array $observation, array $family): FamilyMatch
    {
        $fields = [
            'strength' => $this->compareStrength($observation['strength'] ?? null, $family['strength'] ?? null),
            'dosage_form' => $this->compareForm($observation['dosage_form'] ?? null, $family['dosage_form'] ?? null),
            'generic_name' => $this->compareTokens($observation['generic_name'] ?? null, $family['generic_name'] ?? null),
        ];
        $nameTokens = $this->nameTokens(
            $observation['name'] ?? null,
            $this->numbersIn($observation['strength'] ?? null, $observation['pack_size'] ?? null),
        );
        $familyTokens = $this->nameTokens(
            ($family['brand'] ?? '') !== '' ? $family['brand'] : ($family['generic_name'] ?? null),
            $this->numbersIn($family['strength'] ?? null),
        );
        $score = $this->overlap($nameTokens, $familyTokens);
        $unshared = array_merge(array_diff($nameTokens, $familyTokens), array_diff($familyTokens, $nameTokens));
        $suffixDiffers = array_intersect($unshared, self::SUFFIX_TOKENS) !== [];
        $numberDiffers = preg_grep('/\d/', $unshared) !== [];
        $onlyNumbersDiffer = $numberDiffers && count(preg_grep('/\d/', $unshared)) === count($unshared);

        $differences = $this->differences($fields);
        if ($score < self::NAME_HIGH_THRESHOLD) {
            $differences[] = 'name';
        }
        if ($suffixDiffers) {
            $differences[] = 'name_suffix';
        }
        if ($numberDiffers) {
            $differences[] = 'name_number';
        }

        $conflict = in_array(self::CONFLICT, $fields, true);
        $grounded = $fields['strength'] === self::MATCH
            && $fields['dosage_form'] === self::MATCH
            && $fields['generic_name'] !== self::DIFFERS;

        $identifiers = $this->identifiers($observation, $family);
        if (in_array(self::MATCH, $identifiers, true)) {
            $identifierConflicts = $identifiers['barcode'] === self::MATCH && $identifiers['nafdac_number'] === self::CONFLICT
                ? ['nafdac_number']
                : [];
            if ($conflict || $identifierConflicts !== []) {
                return new FamilyMatch(FamilyMatch::CONFLICT, [...$differences, ...$identifierConflicts]);
            }
            $high = $grounded && ! $suffixDiffers && ! $numberDiffers && $score >= self::NAME_POSSIBLE_THRESHOLD;

            return new FamilyMatch($high ? FamilyMatch::HIGH : FamilyMatch::POSSIBLE, $differences);
        }

        if ($conflict || ($score < self::NAME_POSSIBLE_THRESHOLD && ! $onlyNumbersDiffer)) {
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

        if ($fields['barcode'] === self::MATCH) {
            return new VariantMatch($conflict ? VariantMatch::CONFLICT : VariantMatch::SAME, $differences);
        }
        if ($fields['nafdac_number'] === self::MATCH && $fields['pack_size'] !== self::CONFLICT) {
            return new VariantMatch($conflict ? VariantMatch::CONFLICT : VariantMatch::SAME, $differences);
        }
        $same = $fields['pack_size'] === self::MATCH && ! $conflict;

        return new VariantMatch($same ? VariantMatch::SAME : VariantMatch::NEW_VARIANT, $differences);
    }

    /** @return array{barcode: string, nafdac_number: string} */
    private function identifiers(array $observation, array $family): array
    {
        return [
            'barcode' => $this->identifierState($this->barcode($observation['barcode'] ?? null), array_map($this->barcode(...), $family['barcodes'] ?? [])),
            'nafdac_number' => $this->identifierState($this->nafdac($observation['nafdac_number'] ?? null), array_map($this->nafdac(...), $family['nafdac_numbers'] ?? [])),
        ];
    }

    /** @param list<string> $familyValues */
    private function identifierState(string $value, array $familyValues): string
    {
        $familyValues = array_filter($familyValues, fn (string $known) => $known !== '');
        if ($value === '' || $familyValues === []) {
            return self::MISSING;
        }

        return in_array($value, $familyValues, true) ? self::MATCH : self::CONFLICT;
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

    /** @return list<string> */
    private function numbersIn(?string ...$values): array
    {
        preg_match_all('/\d+(?:\.\d+)?/', implode(' ', $values), $matches);

        return str_replace('.', 'p', $matches[0]);
    }

    /**
     * @param  list<string>  $explainedNumbers
     * @return list<string> sorted, unique
     */
    private function nameTokens(?string $value, array $explainedNumbers = []): array
    {
        $words = array_values(array_filter(
            explode(' ', CatalogNormalizer::name(preg_replace(['/(\d)\s*%/', '/(\d)\.(\d)/'], ['$1pct', '$1p$2'], (string) $value))),
            fn (string $word) => $word !== '',
        ));

        $isNumber = fn (string $token) => preg_match('/^\d+(?:p\d+)?$/', $token) === 1;
        $kept = [];
        foreach ($words as $i => $word) {
            $previous = $words[$i - 1] ?? '';
            $next = $words[$i + 1] ?? '';
            $measure = $word === 'x'
                || preg_match(self::MEASURE_PATTERN, $word) === 1
                || ($isNumber($word) && (in_array($next, self::UNIT_TOKENS, true) || $next === 'x' || $previous === 'x' || in_array($word, $explainedNumbers, true)))
                || ($isNumber($previous) && in_array($word, self::UNIT_TOKENS, true));
            if (! $measure && ! in_array($word, self::NOISE_TOKENS, true) && ! array_key_exists($word, CatalogNormalizer::FORMS)) {
                $kept[] = $word;
            }
        }

        return $this->sortedUnique($kept);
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
        $code = CatalogNormalizer::barcode($value) ?? '';
        if (! in_array(strlen($code), self::GTIN_LENGTHS, true) || ltrim($code, '0') === '' || ! $this->validCheckDigit($code)) {
            return '';
        }
        $restricted = strlen($code) === 8
            ? preg_match(self::RESTRICTED_GTIN8_PREFIX, $code) === 1
            : preg_match(self::RESTRICTED_GTIN13_PREFIX, str_pad(substr($code, -13), 13, '0', STR_PAD_LEFT)) === 1;

        return $restricted ? '' : str_pad($code, 14, '0', STR_PAD_LEFT);
    }

    private function validCheckDigit(string $code): bool
    {
        $sum = 0;
        foreach (str_split(strrev(substr($code, 0, -1))) as $position => $digit) {
            $sum += (int) $digit * ($position % 2 === 0 ? 3 : 1);
        }

        return (10 - $sum % 10) % 10 === (int) substr($code, -1);
    }

    private function nafdac(?string $value): string
    {
        $nrn = NafdacProduct::normalizeNrn($value);

        return NafdacProduct::isValidNormalizedNrn($nrn) ? $nrn : '';
    }
}
