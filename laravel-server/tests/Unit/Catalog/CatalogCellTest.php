<?php

namespace Tests\Unit\Catalog;

use App\Services\Catalog\CatalogCell;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

class CatalogCellTest extends TestCase
{
    public static function hostile(): array
    {
        return [
            'formula' => ['=HYPERLINK("http://evil","x")'],
            'plus' => ['+1+1'],
            'minus' => ['-2'],
            'at' => ['@SUM(A1)'],
            'tab' => ["\t=cmd"],
            'carriage return' => ["\r=cmd"],
            'leading space' => [' =cmd'],
            'leading spaces' => ['  +1'],
            'leading line feed' => ["\n=cmd"],
            'leading bom' => ["\u{FEFF}=cmd"],
        ];
    }

    #[DataProvider('hostile')]
    public function test_strings_starting_with_a_formula_trigger_get_a_leading_quote(string $value): void
    {
        $this->assertSame("'".$value, CatalogCell::safe($value));
    }

    public function test_safe_strings_numbers_and_nulls_pass_through(): void
    {
        $this->assertSame('Panadol 500mg', CatalogCell::safe('Panadol 500mg'));
        $this->assertSame('a=b', CatalogCell::safe('a=b'));
        $this->assertSame('', CatalogCell::safe(''));
        $this->assertNull(CatalogCell::safe(null));
        $this->assertSame(-2, CatalogCell::safe(-2));
        $this->assertSame(12.5, CatalogCell::safe(12.5));
        $this->assertSame('  Panadol', CatalogCell::safe('  Panadol'));
    }

    public function test_already_neutralised_values_are_not_quoted_twice(): void
    {
        $this->assertSame("'=1", CatalogCell::safe(CatalogCell::safe('=1')));
    }
}
