<?php

namespace Tests\Feature\Catalog;

use App\Models\Catalog\CatalogAuditLog;
use App\Services\Catalog\CatalogExportQuery;
use App\Services\Catalog\CatalogExportService;
use App\Services\Catalog\CatalogStreamAbort;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Log;
use Mockery;
use RuntimeException;
use Tests\Concerns\BuildsCatalogExports;
use Tests\TestCase;

class CatalogExportStreamFailureTest extends TestCase
{
    use BuildsCatalogExports;
    use RefreshDatabase;

    private int $aborts = 0;

    protected function setUp(): void
    {
        parent::setUp();
        $this->app->instance(CatalogStreamAbort::class, new class($this) extends CatalogStreamAbort
        {
            public function __construct(private readonly CatalogExportStreamFailureTest $test) {}

            public function abort(): void
            {
                $this->test->recordAbort();
            }
        });
    }

    public function recordAbort(): void
    {
        $this->aborts++;
    }

    public function test_a_failure_after_streaming_started_marks_the_file_failed_and_aborts_the_connection(): void
    {
        $this->app->when(CatalogExportService::class)->needs('$chunk')->give(2);
        foreach (range(1, 5) as $i) {
            $this->variant($this->family(['brand' => "Brand {$i}"]));
        }
        $real = app(CatalogExportQuery::class);
        $calls = 0;
        $query = Mockery::mock(CatalogExportQuery::class);
        $query->shouldReceive('page')->andReturnUsing(function (...$args) use ($real, &$calls) {
            if (++$calls === 2) {
                throw new RuntimeException('SQLSTATE[HY000] select brand from catalog_products where brand = Brand 3');
            }

            return $real->page(...$args);
        });
        $this->app->instance(CatalogExportQuery::class, $query);
        Log::spy();
        $this->actAsSuperAdmin();

        $raw = $this->exportCsv()->assertOk()->streamedContent();

        $lines = array_values(array_filter(preg_split('/\r?\n/', $raw), fn ($line) => $line !== ''));
        $this->assertCount(4, $lines);
        $this->assertSame('"'.CatalogExportService::FAILURE_MARKER.'"', end($lines));
        $this->assertSame(1, $this->aborts);
        $this->assertSame(['row_count' => 2, 'completed' => false], array_intersect_key(CatalogAuditLog::sole()->properties, ['row_count' => 1, 'completed' => 1]));
        $this->assertStringNotContainsString('SQLSTATE', $raw);
    }

    public function test_a_complete_stream_never_aborts_or_carries_the_marker(): void
    {
        $this->variant($this->family());
        $this->actAsSuperAdmin();

        $raw = $this->exportCsv()->streamedContent();

        $this->assertStringNotContainsString(CatalogExportService::FAILURE_MARKER, $raw);
        $this->assertSame(0, $this->aborts);
        $this->assertTrue(CatalogAuditLog::sole()->properties['completed']);
    }
}
