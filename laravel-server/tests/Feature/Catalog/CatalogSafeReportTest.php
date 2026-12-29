<?php

namespace Tests\Feature\Catalog;

use App\Models\Catalog\CatalogProduct;
use App\Models\User;
use App\Services\Catalog\CatalogRunService;
use App\Services\Catalog\CatalogSafeReport;
use App\Services\Catalog\NafdacCatalogImportService;
use Illuminate\Database\QueryException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Log\Events\MessageLogged;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Exceptions;
use Illuminate\Support\Facades\Schema;
use Laravel\Sanctum\Sanctum;
use Tests\Concerns\BuildsCatalogEntries;
use Tests\Concerns\RefreshesCatalogObservations;
use Tests\TestCase;
use Throwable;

class CatalogSafeReportTest extends TestCase
{
    use BuildsCatalogEntries;
    use RefreshDatabase;
    use RefreshesCatalogObservations;

    private const NAME = 'Zyxomab Secret Syrup';

    private const PRICE = 98765.43;

    private function failInsertsInto(string $table): void
    {
        DB::statement("CREATE TRIGGER fail_{$table} BEFORE INSERT ON {$table} BEGIN SELECT RAISE(ABORT, 'blocked'); END");
    }

    private function assertSafe(Throwable $e): void
    {
        for ($link = $e; $link !== null; $link = $link->getPrevious()) {
            $text = strtolower($link->getMessage().' '.$link->getTraceAsString().' '.json_encode(array_column($link->getTrace(), 'args')));
            foreach ([strtolower(self::NAME), '98765', 'insert into', 'select ', 'blocked'] as $leak) {
                $this->assertStringNotContainsString($leak, $text);
            }
        }
    }

    private function reportedQueryException(): QueryException
    {
        $reported = Exceptions::reported();
        $this->assertCount(1, $reported);
        $this->assertInstanceOf(QueryException::class, $reported[0]);
        $this->assertSafe($reported[0]);

        return $reported[0];
    }

    public function test_a_store_whose_observation_insert_fails_reports_no_product_name_price_or_sql(): void
    {
        Exceptions::fake();
        $this->product($this->store('a'), ['name' => self::NAME, 'selling_price' => self::PRICE]);
        $this->failInsertsInto('catalog_observations');

        $stats = $this->refresh();

        $this->assertSame(1, $stats->failedStores);
        $reported = $this->reportedQueryException();
        $this->assertSame('Catalog operation failed (SQLSTATE 23000, driver code 19).', $reported->getMessage());
        $this->assertSame(['23000', 19], [$reported->errorInfo[0], $reported->errorInfo[1]]);
    }

    public function test_a_failing_rebuild_run_ends_with_its_fixed_code_and_reports_no_product_name_or_sql(): void
    {
        Exceptions::fake();
        $this->observe('a', ['name' => self::NAME, 'selling_price' => self::PRICE]);
        $this->failInsertsInto('catalog_products');

        $run = app(CatalogRunService::class)->start('rebuild', (string) $this->owner->id);

        $this->assertSame(['failed', 'rebuild_failed'], [$run->status, $run->error_code]);
        $this->reportedQueryException();
    }

    public function test_a_failing_missing_counts_refresh_reports_no_sql(): void
    {
        Exceptions::fake();
        Schema::drop('catalog_products');

        app(NafdacCatalogImportService::class)->importRecords([['productId' => 2, 'productName' => self::NAME, 'registrationNumber' => 'A4-100160', 'status' => 'Active']]);

        $this->reportedQueryException();
    }

    public function test_a_failing_admin_catalog_request_logs_no_value_or_sql(): void
    {
        $logged = [];
        Event::listen(MessageLogged::class, function (MessageLogged $event) use (&$logged) {
            $logged[] = $event;
        });
        Sanctum::actingAs(User::create(['first_name' => 'S', 'last_name' => 'A', 'email' => 'sa@dumosrx.com', 'password' => bcrypt('x'), 'role' => 'super_admin']));
        $family = $this->family();
        $this->failInsertsInto('catalog_field_values');

        $this->patchJson("/api/v1/admin/catalog/families/{$family->id}", ['field' => 'brand', 'value' => self::NAME])->assertStatus(500)->assertExactJson(['error' => 'Catalog request failed.']);

        $this->assertSame('Panadol', CatalogProduct::find($family->id)->brand);
        $this->assertNotSame([], $logged);
        foreach ($logged as $event) {
            $text = strtolower($event->message.' '.json_encode(array_map(fn ($value) => $value instanceof Throwable ? $value->getMessage() : $value, $event->context)));
            $this->assertStringNotContainsString(strtolower(self::NAME), $text);
            $this->assertStringNotContainsString('insert into', $text);
        }
    }

    public function test_other_exceptions_keep_their_class_with_a_generic_message_and_a_sanitised_cause(): void
    {
        $query = new QueryException('sqlite', 'insert into products (name) values (?)', [self::NAME], new \PDOException('SQLSTATE[23000]: blocked'));

        $safe = CatalogSafeReport::sanitize(new \RuntimeException('failed on '.self::NAME, 7, $query));

        $this->assertSame([\RuntimeException::class, 'Catalog operation failed.', 7], [$safe::class, $safe->getMessage(), $safe->getCode()]);
        $this->assertInstanceOf(QueryException::class, $safe->getPrevious());
        $this->assertSafe($safe);
        $this->assertSame('Catalog imports are turned off in production while catalog refresh is off.', CatalogSafeReport::sanitize(new \App\Exceptions\CatalogRunRefused('imports_disabled'))->getMessage());
    }
}
