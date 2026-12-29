<?php

namespace Tests\Unit\Catalog;

use App\Services\Catalog\CatalogMatcher;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

class CatalogMatcherTest extends TestCase
{
    public static function familyCases(): array
    {
        return self::cases('family');
    }

    public static function variantCases(): array
    {
        return self::cases('variant');
    }

    #[DataProvider('familyCases')]
    public function test_family_match(array $case): void
    {
        $match = (new CatalogMatcher)->matchFamily($case['observation'], $case['family']);

        $this->assertSame($case['confidence'], $match->confidence);
        $this->assertSame($case['differences'], $match->differences);
        $this->assertSame($case['derived'] ?? [], $match->derived);
    }

    #[DataProvider('variantCases')]
    public function test_variant_match(array $case): void
    {
        $match = (new CatalogMatcher)->matchVariant($case['observation'], $case['variant']);

        $this->assertSame($case['outcome'], $match->outcome);
        $this->assertSame($case['differences'], $match->differences);
    }

    public function test_packs_of_12_24_and_48_in_one_family_stay_three_variants(): void
    {
        $matcher = new CatalogMatcher;
        $family = ['brand' => 'Panadol Extra', 'generic_name' => 'Paracetamol, Caffeine', 'strength' => '500mg', 'dosage_form' => 'Tablets'];

        foreach (['12', '24', '48'] as $pack) {
            $observation = ['name' => 'Panadol Extra Tabs', 'generic_name' => 'Paracetamol Caffeine', 'strength' => '500 mg', 'dosage_form' => 'Tabs', 'pack_size' => $pack];
            $this->assertSame('high', $matcher->matchFamily($observation, $family)->confidence);

            foreach (['12', '24', '48'] as $other) {
                $outcome = $matcher->matchVariant($observation, ['pack_size' => $other])->outcome;
                $this->assertSame($pack === $other ? 'same' : 'new_variant', $outcome, "pack {$pack} vs {$other}");
            }
        }
    }

    public function test_blank_strength_or_form_is_never_high_whatever_else_matches(): void
    {
        $matcher = new CatalogMatcher;
        $full = ['name' => 'Panadol Extra', 'generic_name' => 'Paracetamol, Caffeine', 'strength' => '500mg', 'dosage_form' => 'Tablets', 'barcode' => '5000158062405', 'nafdac_number' => 'A4-1234'];
        $family = ['brand' => 'Panadol Extra', 'generic_name' => 'Paracetamol, Caffeine', 'strength' => '500mg', 'dosage_form' => 'Tablets', 'barcodes' => ['5000158062405'], 'nafdac_numbers' => ['A41234']];
        $this->assertSame('high', $matcher->matchFamily($full, $family)->confidence);

        foreach (['strength', 'dosage_form'] as $field) {
            foreach ([null, '', '   ', '.'] as $blank) {
                $this->assertNotSame('high', $matcher->matchFamily([...$full, $field => $blank], $family)->confidence, "observation {$field}");
                $this->assertNotSame('high', $matcher->matchFamily($full, [...$family, $field => $blank])->confidence, "family {$field}");
            }
        }
    }

    public function test_name_hints_reach_high_only_when_a_single_candidate_family_qualifies(): void
    {
        $matcher = new CatalogMatcher;
        $observation = ['name' => 'atenolol 50mg tabs', 'generic_name' => '', 'strength' => '', 'dosage_form' => ''];
        $suggestion = ['brand' => 'Atenolol 50mg', 'generic_name' => 'Atenolol', 'strength' => '50mg', 'dosage_form' => 'Tablet'];
        $nafdac = ['brand' => 'Atenolol Tablet 50 mg', 'generic_name' => 'Atenolol', 'strength' => '50 mg', 'dosage_form' => 'Tablet'];
        $other = ['brand' => 'Atenolol', 'generic_name' => 'Atenolol', 'strength' => '100mg', 'dosage_form' => 'Tablet'];
        $confidences = fn (array $families) => array_map(fn ($m) => $m->confidence, $matcher->matchFamilies($observation, $families));

        $this->assertSame(['s' => 'high', 'o' => 'none'], $confidences(['s' => $suggestion, 'o' => $other]));
        $this->assertSame(['s' => 'possible', 'n' => 'possible', 'o' => 'none'], $confidences(['s' => $suggestion, 'n' => $nafdac, 'o' => $other]));
        $this->assertSame(['derived_strength' => '50mg', 'derived_form' => 'tablet'], $matcher->matchFamilies($observation, [$suggestion, $nafdac])[1]->derived);

        $stored = [...$observation, 'strength' => '50mg', 'dosage_form' => 'Tablet'];
        $this->assertSame(['high', 'high'], array_map(fn ($m) => $m->confidence, $matcher->matchFamilies($stored, [$suggestion, $nafdac])));
    }

    private static function cases(string $kind): array
    {
        $fixture = json_decode(file_get_contents(dirname(__DIR__, 2).'/fixtures/catalog/matching-cases.json'), true, flags: JSON_THROW_ON_ERROR);

        $cases = [];
        foreach ($fixture[$kind] as $case) {
            $cases[$case['case']] = [$case];
        }

        return $cases;
    }
}
