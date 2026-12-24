<?php

namespace Tests\Concerns;

use App\Models\Catalog\CatalogMatch;
use App\Models\Catalog\CatalogVariant;
use App\Models\Store;
use App\Models\User;
use Illuminate\Testing\TestResponse;
use Laravel\Sanctum\Sanctum;

trait BuildsCatalogExports
{
    use BuildsCatalogEntries;

    private const EXPORT = '/api/v1/admin/catalog/export';

    private const IDENTITY = ['family_id', 'variant_id', 'brand', 'generic_name', 'strength', 'dosage_form', 'manufacturer', 'category', 'pack_size', 'barcode', 'nafdac_number', 'status', 'store_count'];

    private const PRICES = ['currency', 'price_min', 'price_avg', 'price_max', 'priced_stores'];

    private ?User $exporter = null;

    protected function actAsSuperAdmin(): User
    {
        $this->exporter ??= User::create(['first_name' => 'Ada', 'last_name' => 'Export', 'email' => 'export-admin@dumosrx.com', 'password' => bcrypt('x'), 'role' => 'super_admin']);
        Sanctum::actingAs($this->exporter);

        return $this->exporter;
    }

    protected function realStore(string $name, string $currency = 'NGN', bool $demo = false): Store
    {
        $owner = User::where('role', 'store_owner')->first() ?? User::create(['first_name' => 'Owner', 'last_name' => 'A', 'email' => 'owner@dumosrx.com', 'password' => bcrypt('x'), 'role' => 'store_owner']);
        $store = Store::create(['user_id' => $owner->id, 'name' => $name, 'store_slug' => 'slug-'.md5($name), 'device_id' => 'WEB-'.md5($name), 'currency' => $currency]);
        $store->forceFill(['is_demo' => $demo])->save();
        $this->storeIds[$name] = $store->id;

        return $store;
    }

    protected function sell(string $store, CatalogVariant $variant, ?string $price): void
    {
        $observation = $this->observe($store, ['selling_price' => $price]);
        CatalogMatch::create(['observation_id' => $observation->id, 'variant_id' => $variant->id, 'confidence' => 'high', 'differences' => ['family' => [], 'variant' => []]]);
    }

    protected function exportCsv(array $body = []): TestResponse
    {
        return $this->postJson(self::EXPORT, ['format' => 'csv'] + $body);
    }

    /** @return array{header: list<string>, rows: list<array<string, string>>, raw: string} */
    protected function parseCsv(TestResponse $response): array
    {
        $raw = $response->streamedContent();
        $lines = array_values(array_filter(preg_split('/\r?\n/', substr($raw, 3)), fn ($line) => $line !== ''));
        $header = str_getcsv(array_shift($lines), ',', '"', '');
        $rows = array_map(fn (string $line) => array_combine($header, str_getcsv($line, ',', '"', '')), $lines);

        return ['header' => $header, 'rows' => $rows, 'raw' => $raw];
    }
}
