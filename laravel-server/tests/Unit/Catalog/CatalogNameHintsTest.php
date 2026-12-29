<?php

namespace Tests\Unit\Catalog;

use App\Services\Catalog\CatalogNameHints;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

class CatalogNameHintsTest extends TestCase
{
    public static function names(): array
    {
        return [
            'strength without a form word' => ['atenolol 50mg', '50mg', null, null],
            'spaced strength and short form word' => ['Atenolol 50 mg tabs', '50mg', 'tablet', null],
            'upper case' => ['ATENOLOL 50MG TABLETS', '50mg', 'tablet', null],
            'decimal strength' => ['Clonazepam 0.5mg tablet', '0.5mg', 'tablet', null],
            'microgram strength' => ['Folic Acid 250mcg caps', '250mcg', 'capsule', null],
            'international units' => ['Vitamin D3 1000 IU capsules', '1000iu', 'capsule', null],
            'percent strength' => ['Hydrocortisone cream 1%', '1%', 'cream', null],
            'liquid ratio and bottle size' => ['Amoxil susp 125mg/5ml 100ml', '125mg/5ml', 'suspension', '100ml'],
            'syr abbreviation' => ['Salbutamol syr 2mg/5ml', '2mg/5ml', 'syrup', null],
            'combo strength stays as written' => ['Coartem 80/480mg tablets', '80/480mg', 'tablet', null],
            'units per ml' => ['Mixtard 30/70 100iu/ml inj', '100iu/ml', 'injection', null],
            'grams with an injectable form' => ['Ceftriaxone 0.5g injection', '0.5g', 'injection', null],
            'gel outside the normaliser map' => ['Voltaren gel 1%', '1%', 'gel', null],
            'same strength twice' => ['Panadol 500mg 500mg tabs', '500mg', 'tablet', null],
            'two different strengths refuse' => ['Paracetamol 500mg Caffeine 65mg tabs', null, 'tablet', null],
            'two different form words refuse' => ['Panadol caplets tabs 500mg', '500mg', null, null],
            'bare vitamin number' => ['Vitamin B 12', null, null, null],
            'bare insulin mix number' => ['Mixtard 30', null, null, null],
            'bare combo without unit' => ['Mixtard 30/70', null, null, null],
            'bare strength-like number' => ['Augmentin 625 tabs', null, 'tablet', null],
            'number of hours' => ['24 Hours Perfume', null, null, null],
            'grams of a consumer product are a pack size' => ['golden mourn 950g', null, null, '950g'],
            'grams without a form word are a pack size' => ['Ceftriaxone 1g', null, null, '1g'],
            'grams of a cream are its tube size' => ['Funbact A cream 30g', null, 'cream', '30g'],
            'millilitres of a drink are a pack size' => ['lucozade boast 250ml s/s', null, null, '250ml'],
            'litres are a pack size' => ['Eva water 1.5L', null, null, '1.5l'],
            'pack count' => ['Panadol 500mg 2x10', '500mg', null, '2x10'],
            'two different pack sizes refuse' => ['Peak milk 400g 900g', null, null, null],
            'plain consumer name' => ['coke plastic', null, null, null],
            'size letters' => ['biogenic tea m/s', null, null, null],
            'form word inside another word' => ['Capri-Sonne tablette', null, null, null],
            'empty' => ['', null, null, null],
            'null' => [null, null, null, null],
        ];
    }

    #[DataProvider('names')]
    public function test_hints_from_name(?string $name, ?string $strength, ?string $form, ?string $pack): void
    {
        $hints = CatalogNameHints::from($name);

        $this->assertSame(
            ['strength' => $strength, 'dosage_form' => $form, 'pack_size' => $pack],
            ['strength' => $hints['strength'], 'dosage_form' => $hints['dosage_form'], 'pack_size' => $hints['pack_size']],
        );
    }

    public function test_remainder_drops_the_parsed_strength_form_and_pack(): void
    {
        $this->assertSame('Amoxil', CatalogNameHints::from('Amoxil susp 125mg/5ml 100ml')['remainder']);
        $this->assertSame('Voltaren', CatalogNameHints::from('Voltaren gel 1%')['remainder']);
        $this->assertSame('Augmentin 625', CatalogNameHints::from('Augmentin 625 tabs')['remainder']);
        $this->assertSame('Paracetamol 500mg Caffeine 65mg', CatalogNameHints::from('Paracetamol 500mg Caffeine 65mg tabs')['remainder']);
    }

    public function test_derived_fills_only_blank_fields(): void
    {
        $this->assertSame(
            ['derived_strength' => '50mg', 'derived_form' => 'tablet'],
            CatalogNameHints::derived(['name' => 'Atenolol 50mg tabs', 'strength' => ' ', 'dosage_form' => null]),
        );
        $this->assertSame(
            ['derived_form' => 'tablet'],
            CatalogNameHints::derived(['name' => 'Atenolol tabs', 'strength' => '100mg', 'dosage_form' => '']),
        );
        $this->assertSame([], CatalogNameHints::derived(['name' => 'Atenolol 50mg tabs', 'strength' => '100mg', 'dosage_form' => 'Capsule']));
        $this->assertSame([], CatalogNameHints::derived(['name' => 'Mixtard 30', 'strength' => '', 'dosage_form' => '']));
        $this->assertSame([], CatalogNameHints::derived(['name' => 'Panadol 1000mg tabs', 'strength' => '500 mg', 'dosage_form' => '']));
        $this->assertSame([], CatalogNameHints::derived(['name' => 'Panadol 500mg caps', 'strength' => '', 'dosage_form' => 'Tablets']));
        $this->assertSame(['derived_form' => 'tablet'], CatalogNameHints::derived(['name' => 'Panadol 500mg tabs', 'strength' => '500 MG', 'dosage_form' => '']));
    }
}
