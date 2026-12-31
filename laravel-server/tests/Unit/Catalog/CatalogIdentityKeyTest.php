<?php

namespace Tests\Unit\Catalog;

use App\Services\Catalog\CatalogIdentityKey;
use PHPUnit\Framework\TestCase;

class CatalogIdentityKeyTest extends TestCase
{
    public function test_family_key_ignores_case_spacing_and_name_alias(): void
    {
        $a = CatalogIdentityKey::family(['brand' => 'Panadol Extra', 'generic_name' => 'Paracetamol', 'strength' => '500 MG', 'dosage_form' => 'Tabs']);
        $b = CatalogIdentityKey::family(['name' => 'panadol  extra', 'generic_name' => 'paracetamol', 'strength' => '500mg', 'dosage_form' => 'Tablet']);

        $this->assertSame($a, $b);
        $this->assertSame(64, strlen($a));
    }

    public function test_family_key_fields_cannot_collide_across_positions(): void
    {
        $this->assertNotSame(
            CatalogIdentityKey::family(['brand' => 'ab', 'generic_name' => 'c']),
            CatalogIdentityKey::family(['brand' => 'a', 'generic_name' => 'bc']),
        );
        $this->assertNotSame(
            CatalogIdentityKey::family(['brand' => 'x', 'strength' => '250mg']),
            CatalogIdentityKey::family(['brand' => 'x', 'strength' => '25mg']),
        );
    }

    public function test_variant_key_depends_on_family_pack_barcode_and_nafdac(): void
    {
        $family = CatalogIdentityKey::family(['brand' => 'x']);
        $base = CatalogIdentityKey::variant($family, ['pack_size' => '10 x 10', 'barcode' => '6001', 'nafdac_number' => 'A4-1234']);

        $this->assertSame($base, CatalogIdentityKey::variant($family, ['pack_size' => '10x10', 'barcode' => '6 001', 'nafdac_number' => 'a4 1234']));
        $this->assertNotSame($base, CatalogIdentityKey::variant($family, ['pack_size' => '10x20', 'barcode' => '6001', 'nafdac_number' => 'A4-1234']));
        $this->assertNotSame($base, CatalogIdentityKey::variant(CatalogIdentityKey::family(['brand' => 'y']), ['pack_size' => '10x10', 'barcode' => '6001', 'nafdac_number' => 'A4-1234']));
        $this->assertNotSame($base, CatalogIdentityKey::variant($family, ['pack_size' => '10x10', 'barcode' => '', 'nafdac_number' => 'A4-1234']));
    }

    public function test_split_variant_key_is_stable_distinct_and_leaves_unsplit_keys_unchanged(): void
    {
        $family = CatalogIdentityKey::family(['brand' => 'x']);
        $fields = ['pack_size' => '12', 'barcode' => '', 'nafdac_number' => null];
        $legacy = hash('sha256', json_encode([$family, '12', '', ''], JSON_UNESCAPED_UNICODE));

        $this->assertSame($legacy, CatalogIdentityKey::variant($family, $fields));
        $this->assertSame($legacy, CatalogIdentityKey::variant($family, $fields + ['split' => null]));
        $split = CatalogIdentityKey::variant($family, $fields + ['split' => 'variant-1']);
        $this->assertNotSame($legacy, $split);
        $this->assertSame($split, CatalogIdentityKey::variant($family, $fields + ['split' => 'variant-1']));
        $this->assertNotSame($split, CatalogIdentityKey::variant($family, $fields + ['split' => 'variant-2']));
    }
}
