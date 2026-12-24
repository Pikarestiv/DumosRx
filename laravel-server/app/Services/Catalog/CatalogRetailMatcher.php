<?php

namespace App\Services\Catalog;

class CatalogRetailMatcher
{
    public const DISABLED = 'disabled';

    public const WOULD_GROUP = 'would_group';

    public const OBSERVATION_HAS_STRENGTH_OR_FORM = 'observation_has_strength_or_form';

    public const NAME_DIFFERS = 'name_differs';

    public const CANDIDATE_HAS_STRENGTH_OR_FORM = 'candidate_has_strength_or_form';

    public const AMBIGUOUS_CANDIDATES = 'ambiguous_candidates';

    public const IDENTIFIER_CONFLICT = 'identifier_conflict';

    public const MANUFACTURER_CONFLICT = 'manufacturer_conflict';

    public const DECISION = 'decision';

    public const REASONS = [
        self::OBSERVATION_HAS_STRENGTH_OR_FORM, self::NAME_DIFFERS, self::CANDIDATE_HAS_STRENGTH_OR_FORM,
        self::AMBIGUOUS_CANDIDATES, self::IDENTIFIER_CONFLICT, self::MANUFACTURER_CONFLICT, self::DECISION,
    ];

    private const UNIT_STRENGTH = '/\d\s*(?:mg|mcg|ug|iu|%)(?![a-z])/i';

    public function __construct(private readonly CatalogMatcher $matcher) {}

    /**
     * @param  list<array<string, mixed>>  $families
     * @param  array{ignored: bool, forbidden: list<string>}  $decision
     * @return array{outcome: string, family: ?array<string, mixed>}
     */
    public function match(array $observation, array $families, array $decision): array
    {
        return config('catalog.retail_matching_enabled')
            ? $this->evaluate($observation, $families, $decision)
            : ['outcome' => self::DISABLED, 'family' => null];
    }

    /**
     * @param  list<array<string, mixed>>  $families
     * @param  array{ignored: bool, forbidden: list<string>}  $decision
     * @return array{outcome: string, family: ?array<string, mixed>}
     */
    public function evaluate(array $observation, array $families, array $decision): array
    {
        if (! $this->retailShaped($observation)) {
            return ['outcome' => self::OBSERVATION_HAS_STRENGTH_OR_FORM, 'family' => null];
        }
        $name = CatalogNormalizer::name($observation['name'] ?? null);
        $named = array_values(array_filter($families, fn (array $family) => $name !== '' && CatalogNormalizer::name($this->familyName($family)) === $name));
        $eligible = array_values(array_filter($named, fn (array $family) => $this->blankStrengthAndForm($family)));

        if ($eligible === []) {
            return $named === []
                ? ['outcome' => self::NAME_DIFFERS, 'family' => $families[0] ?? null]
                : ['outcome' => self::CANDIDATE_HAS_STRENGTH_OR_FORM, 'family' => $named[0]];
        }
        $family = $eligible[0];
        $outcome = match (true) {
            count($eligible) > 1 => self::AMBIGUOUS_CANDIDATES,
            in_array('conflict', $this->matcher->identifiers($observation, $family), true) => self::IDENTIFIER_CONFLICT,
            $this->manufacturerConflicts($observation, $family) => self::MANUFACTURER_CONFLICT,
            $decision['ignored'] || array_intersect($decision['forbidden'], $family['variant_ids'] ?? []) !== [] => self::DECISION,
            default => self::WOULD_GROUP,
        };

        return ['outcome' => $outcome, 'family' => $family];
    }

    public function familyName(array $family): ?string
    {
        return ($family['brand'] ?? '') !== '' ? $family['brand'] : ($family['generic_name'] ?? null);
    }

    private function retailShaped(array $observation): bool
    {
        $hints = CatalogNameHints::from($observation['name'] ?? null);
        $words = explode(' ', CatalogNormalizer::name($observation['name'] ?? null));

        return $this->blankStrengthAndForm($observation)
            && $hints['strength'] === null && $hints['dosage_form'] === null
            && preg_match(self::UNIT_STRENGTH, (string) ($observation['name'] ?? '')) !== 1
            && array_intersect($words, array_keys(CatalogNormalizer::FORMS)) === [];
    }

    private function blankStrengthAndForm(array $row): bool
    {
        return CatalogNormalizer::strength($row['strength'] ?? null) === '' && CatalogNormalizer::name($row['dosage_form'] ?? null) === '';
    }

    private function manufacturerConflicts(array $observation, array $family): bool
    {
        $a = CatalogNormalizer::name($observation['manufacturer'] ?? null);
        $b = CatalogNormalizer::name($family['manufacturer'] ?? null);

        return $a !== '' && $b !== '' && $a !== $b;
    }
}
