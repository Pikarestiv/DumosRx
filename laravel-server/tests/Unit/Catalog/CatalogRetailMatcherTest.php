<?php

namespace Tests\Unit\Catalog;

use App\Services\Catalog\CatalogRetailMatcher;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

class CatalogRetailMatcherTest extends TestCase
{
    public static function cases(): array
    {
        $fixture = json_decode(file_get_contents(dirname(__DIR__, 2).'/fixtures/catalog/retail-cases.json'), true, flags: JSON_THROW_ON_ERROR);

        return array_combine(array_column($fixture['cases'], 'description'), array_map(fn (array $case) => [$case], $fixture['cases']));
    }

    #[DataProvider('cases')]
    public function test_retail_evaluation(array $case): void
    {
        $result = app(CatalogRetailMatcher::class)->evaluate($case['observation'], $case['families'], $case['decision']);

        $this->assertSame([$case['outcome'], $case['family_id']], [$result['outcome'], $result['family']['id'] ?? null]);
    }

    public function test_matching_is_disabled_by_default_and_follows_the_flag(): void
    {
        $observation = ['name' => 'Coke Plastic'];
        $families = [['id' => 'f1', 'brand' => 'Coke Plastic', 'variant_ids' => ['f1-v1']]];
        $decision = ['ignored' => false, 'forbidden' => []];

        $this->assertFalse(config('catalog.retail_matching_enabled'));
        $this->assertSame(['disabled', null], array_values(app(CatalogRetailMatcher::class)->match($observation, $families, $decision)));

        config(['catalog.retail_matching_enabled' => true]);
        $enabled = app(CatalogRetailMatcher::class)->match($observation, $families, $decision);
        $this->assertSame(['would_group', 'f1'], [$enabled['outcome'], $enabled['family']['id']]);
    }
}
