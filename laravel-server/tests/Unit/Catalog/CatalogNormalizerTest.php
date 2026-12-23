<?php

namespace Tests\Unit\Catalog;

use App\Services\Catalog\CatalogFingerprint;
use App\Services\Catalog\CatalogNormalizer;
use PHPUnit\Framework\TestCase;

class CatalogNormalizerTest extends TestCase
{
    public function test_strength_variants_normalise_equal(): void
    {
        foreach (['500 mg', '500MG', '500mg.', ' 500  Mg '] as $variant) {
            $this->assertSame('500mg', CatalogNormalizer::strength($variant));
        }
        $this->assertSame('0.5g', CatalogNormalizer::strength('0.5 g'));
        $this->assertSame('5mg/5ml', CatalogNormalizer::strength('5mg / 5ML'));
    }

    public function test_leading_decimal_point_is_kept_as_a_decimal(): void
    {
        $this->assertNotSame(CatalogNormalizer::strength('25mg'), CatalogNormalizer::strength('.25mg'));
        $this->assertSame('0.25mg', CatalogNormalizer::strength('.25 mg'));
        $this->assertSame(CatalogNormalizer::strength('0.5mg'), CatalogNormalizer::strength('.5mg'));
        $this->assertSame('500mg', CatalogNormalizer::strength('500mg.'));
        $this->assertSame('5mg/0.5ml', CatalogNormalizer::strength('5mg/.5ml'));
        $this->assertNotSame(CatalogNormalizer::packSize('5'), CatalogNormalizer::packSize('.5'));
        $this->assertSame('0.5l', CatalogNormalizer::packSize('.5 L'));
        $this->assertSame('100s', CatalogNormalizer::packSize('100s.'));
    }

    public function test_commas_are_thousands_separators_or_decimal_commas(): void
    {
        $this->assertNotSame(CatalogNormalizer::strength('25mg'), CatalogNormalizer::strength('2,5mg'));
        $this->assertSame(CatalogNormalizer::strength('2.5mg'), CatalogNormalizer::strength('2,5mg'));
        $this->assertSame('1000mg', CatalogNormalizer::strength('1,000mg'));
        $this->assertSame('1000000iu', CatalogNormalizer::strength('1,000,000iu'));
        $this->assertSame('0.5g', CatalogNormalizer::strength('0,5g'));
        $this->assertSame('5mg/2.5ml', CatalogNormalizer::strength('5mg/2,5ml'));
        $this->assertSame('1.5', CatalogNormalizer::packSize('1,5'));
        $this->assertSame('1000', CatalogNormalizer::packSize('1,000'));
    }

    public function test_form_synonyms(): void
    {
        foreach (['Tabs', 'Tab', 'Tablets', 'Tablet', 'TABLET.'] as $variant) {
            $this->assertSame('tablet', CatalogNormalizer::form($variant));
        }
        $this->assertSame('capsule', CatalogNormalizer::form('Caps'));
        $this->assertSame('capsule', CatalogNormalizer::form('Capsules'));
        $this->assertSame('caplet', CatalogNormalizer::form('Caplets'));
        $this->assertSame('syrup', CatalogNormalizer::form('Syrups'));
        $this->assertSame('suspension', CatalogNormalizer::form('Susp'));
        $this->assertSame('injection', CatalogNormalizer::form('Injections'));
        $this->assertSame('cream', CatalogNormalizer::form('Creams'));
        $this->assertSame('ointment', CatalogNormalizer::form('Ointments'));
        $this->assertSame('drops', CatalogNormalizer::form('Drop'));
        $this->assertSame('sachet', CatalogNormalizer::form('Sachets'));
    }

    public function test_accents_and_case_in_names(): void
    {
        $this->assertSame('cafe and co', CatalogNormalizer::name('  CAFÉ  &  Co. '));
        $this->assertSame(
            CatalogNormalizer::name('Paracetamol, Extra-Strength'),
            CatalogNormalizer::name('paracetamol extra  strength')
        );
    }

    public function test_pack_size_and_barcode(): void
    {
        $this->assertSame('10x10', CatalogNormalizer::packSize(' 10 X 10 '));
        $this->assertSame('100s', CatalogNormalizer::packSize("100's"));
        $this->assertSame('6001234567890', CatalogNormalizer::barcode(' 6001 234-567890 '));
        $this->assertNull(CatalogNormalizer::barcode('N/A'));
        $this->assertNull(CatalogNormalizer::barcode('12ab34'));
    }

    public function test_blank_inputs_return_empty_not_error(): void
    {
        foreach ([null, '', '   '] as $blank) {
            $this->assertSame('', CatalogNormalizer::name($blank));
            $this->assertSame('', CatalogNormalizer::strength($blank));
            $this->assertSame('', CatalogNormalizer::form($blank));
            $this->assertSame('', CatalogNormalizer::packSize($blank));
            $this->assertNull(CatalogNormalizer::barcode($blank));
        }
    }

    public function test_fingerprint_changes_when_name_changes_and_not_when_price_would(): void
    {
        $base = ['name' => 'Paracetamol', 'strength' => '500 mg', 'dosage_form' => 'Tabs', 'pack_size' => '10x10'];
        $same = ['name' => 'PARACETAMOL', 'strength' => '500MG', 'dosage_form' => 'Tablet', 'pack_size' => '10 x 10'];

        $this->assertSame(CatalogFingerprint::for($base), CatalogFingerprint::for($same));
        $this->assertMatchesRegularExpression('/^[a-f0-9]{64}$/', CatalogFingerprint::for($base));
        $this->assertNotSame(CatalogFingerprint::for($base), CatalogFingerprint::for([...$base, 'name' => 'Ibuprofen']));
        $this->assertNotSame(CatalogFingerprint::for($base), CatalogFingerprint::for([...$base, 'manufacturer' => 'Acme']));

        $withMoney = [...$base, 'price' => 99, 'unit_price' => 5, 'cost_price' => 3, 'stock' => 40, 'quantity' => 7];
        $this->assertSame(CatalogFingerprint::for($base), CatalogFingerprint::for($withMoney));
    }

    public function test_fingerprint_does_not_collide_across_adjacent_fields(): void
    {
        $this->assertNotSame(
            CatalogFingerprint::for(['name' => 'ab', 'generic_name' => 'c']),
            CatalogFingerprint::for(['name' => 'a', 'generic_name' => 'bc'])
        );
    }

    public function test_fingerprint_of_empty_identity_is_stable(): void
    {
        $this->assertSame(CatalogFingerprint::for([]), CatalogFingerprint::for(['name' => null, 'barcode' => '']));
    }
}
