<?php

namespace Tests\Feature\Catalog;

use App\Exceptions\CatalogRunRefused;
use App\Models\Catalog\CatalogImport;
use App\Models\Catalog\CatalogMatch;
use App\Models\Catalog\CatalogRun;
use App\Models\Catalog\CatalogVariant;
use App\Models\NafdacProduct;
use App\Services\Catalog\CatalogRunService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Exceptions;
use Illuminate\Support\Str;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\Concerns\BuildsCatalogEntries;
use Tests\TestCase;

class CatalogRunServiceTest extends TestCase
{
    use BuildsCatalogEntries;
    use RefreshDatabase;

    private string $actor;

    protected function setUp(): void
    {
        parent::setUp();
        $this->freezeSecond();
        config(['catalog.refresh_enabled' => true, 'catalog.run_budget_seconds' => 0]);
        $this->actor = (string) Str::uuid();
    }

    private function runs(): CatalogRunService
    {
        return app(CatalogRunService::class);
    }

    private function nafdac(int $id): void
    {
        NafdacProduct::create([
            'greenbook_product_id' => $id, 'product_name' => "Drug {$id}", 'normalized_name' => "drug {$id}",
            'registration_number' => "A4-{$id}", 'normalized_nrn' => "A4{$id}", 'strength' => '250mg',
            'dosage_form' => 'Capsule', 'pack_size' => '10x10', 'active_ingredients' => 'Amoxicillin',
            'manufacturer_name' => 'Beecham', 'catalog_version' => 1,
        ]);
    }

    private function running(string $action, int $minutesAgo, ?array $cursor = null): CatalogRun
    {
        return CatalogRun::create([
            'action' => $action, 'status' => 'running', 'active_action' => $action, 'cursor' => $cursor,
            'requested_by' => $this->actor, 'started_at' => now()->subMinutes($minutesAgo), 'heartbeat_at' => now()->subMinutes($minutesAgo),
        ]);
    }

    public function test_start_runs_the_first_batch_and_a_finished_run_releases_its_action(): void
    {
        $this->nafdac(10);
        $this->nafdac(20);

        $run = $this->runs()->start('import_nafdac', $this->actor);

        $this->assertSame('succeeded', $run->status);
        $this->assertSame([2, 2], [$run->processed, $run->total]);
        $this->assertSame(['records' => 4], $run->summary);
        $this->assertSame($this->actor, $run->requested_by);
        $this->assertNotNull($run->finished_at);
        $this->assertNull($run->fresh()->active_action);
        $this->assertSame('completed', CatalogImport::sole()->status);
        $this->assertNotSame($run->id, $this->runs()->start('import_nafdac', $this->actor)->id);
    }

    public function test_a_second_start_returns_the_active_run_instead_of_creating_another(): void
    {
        $active = $this->running('rebuild', 14);

        $again = $this->runs()->start('rebuild', $this->actor);

        $this->assertSame($active->id, $again->id);
        $this->assertSame('running', $again->status);
        $this->assertSame(1, CatalogRun::count());
    }

    public function test_a_run_silent_for_fifteen_minutes_is_abandoned_and_a_new_one_starts(): void
    {
        $stale = $this->running('rebuild', 16);

        $fresh = $this->runs()->start('rebuild', $this->actor);

        $this->assertNotSame($stale->id, $fresh->id);
        $this->assertSame('abandoned', $stale->fresh()->status);
        $this->assertNull($stale->fresh()->active_action);
        $this->assertSame(['running', 'rebuild'], [$fresh->status, $fresh->fresh()->active_action]);
    }

    public function test_a_run_is_stepped_until_it_succeeds(): void
    {
        $run = $this->runs()->start('rebuild', $this->actor);
        $this->assertSame('running', $run->status);

        $stepped = $this->runs()->step($run);

        $this->assertSame(['succeeded', null], [$stepped->status, $stepped->error_code]);
        $this->assertTrue($stepped->finished_at->eq(now()));
        $this->assertSame(1, CatalogRun::count());
    }

    public function test_step_resumes_from_the_stored_cursor_inside_the_same_import(): void
    {
        $this->nafdac(10);
        $this->nafdac(20);
        $import = CatalogImport::create(['source' => 'nafdac', 'status' => 'running']);
        $run = $this->running('import_nafdac', 1, ['import_id' => $import->id, 'after' => 10]);

        $stepped = $this->runs()->step($run);

        $this->assertSame('succeeded', $stepped->status);
        $this->assertSame(['20'], CatalogVariant::pluck('greenbook_product_id')->all());
        $this->assertSame('completed', $import->fresh()->status);
        $this->assertSame(1, CatalogImport::count());
        $this->assertTrue($stepped->heartbeat_at->eq(now()));
    }

    public function test_stepping_a_finished_run_changes_nothing(): void
    {
        $run = $this->runs()->start('import_nafdac', $this->actor);
        $this->assertSame('succeeded', $run->status);
        $before = $run->fresh()->toArray();
        $this->travel(5)->minutes();

        $this->assertSame($before, $this->runs()->step($run->fresh())->fresh()->toArray());
    }

    public static function failures(): array
    {
        return ['import' => ['import_nafdac', 'import_failed'], 'rebuild' => ['rebuild', 'rebuild_failed']];
    }

    #[DataProvider('failures')]
    public function test_a_throwing_batch_fails_the_run_with_a_fixed_code_and_no_exception_text(string $action, string $code): void
    {
        Exceptions::fake();
        $this->nafdac(10);
        $this->observe('a');
        CatalogVariant::creating(fn () => throw new \RuntimeException('secret boom /var/www'));
        CatalogMatch::creating(fn () => throw new \RuntimeException('secret boom /var/www'));

        $run = $this->runs()->start($action, $this->actor);

        $this->assertSame(['failed', $code], [$run->status, $run->error_code]);
        $this->assertNotNull($run->finished_at);
        $this->assertNull($run->fresh()->active_action);
        $this->assertStringNotContainsString('secret', json_encode($run->fresh()->toArray()));
        Exceptions::assertReported(fn (\RuntimeException $e) => $e::class === \RuntimeException::class && $e->getMessage() === 'Catalog operation failed.');
        $this->assertSame('succeeded', $this->runs()->start('refresh', $this->actor)->status);
    }

    public static function gates(): array
    {
        return [
            'refresh off local' => ['refresh', 'local', false, 'refresh_disabled'],
            'reconcile off local' => ['reconcile', 'local', false, 'refresh_disabled'],
            'rebuild off local' => ['rebuild', 'local', false, 'refresh_disabled'],
            'refresh off production' => ['refresh', 'production', false, 'refresh_disabled'],
            'refresh on production' => ['refresh', 'production', true, null],
            'reconcile on local' => ['reconcile', 'local', true, null],
            'rebuild on production' => ['rebuild', 'production', true, null],
            'suggestions off production' => ['import_suggestions', 'production', false, 'imports_disabled'],
            'nafdac off production' => ['import_nafdac', 'production', false, 'imports_disabled'],
            'nafdac off local' => ['import_nafdac', 'local', false, null],
            'nafdac on production' => ['import_nafdac', 'production', true, null],
        ];
    }

    #[DataProvider('gates')]
    public function test_the_production_gate_matches_the_commands(string $action, string $env, bool $enabled, ?string $code): void
    {
        $this->app['env'] = $env;
        config(['catalog.refresh_enabled' => $enabled]);

        try {
            $run = $this->runs()->start($action, $this->actor);
            $this->assertNull($code, 'Expected a refusal.');
            $this->assertContains($run->status, ['running', 'succeeded']);
        } catch (CatalogRunRefused $e) {
            $this->assertSame($code, $e->errorCode);
            $this->assertSame(0, CatalogRun::count());
        }
    }

    public function test_a_running_run_fails_with_the_gate_code_once_the_flag_is_turned_off(): void
    {
        $run = $this->running('refresh', 1);
        config(['catalog.refresh_enabled' => false]);

        $stepped = $this->runs()->step($run);

        $this->assertSame(['failed', 'refresh_disabled'], [$stepped->status, $stepped->error_code]);
    }

    public function test_an_unknown_action_is_rejected(): void
    {
        $this->expectException(\InvalidArgumentException::class);

        $this->runs()->start('drop_everything', $this->actor);
    }

    public function test_data_reports_counts_last_runs_and_the_active_run(): void
    {
        $this->observe('a');
        $this->observe('a', ['removed_at' => now()]);
        $this->matchAll();
        CatalogRun::create(['action' => 'rebuild', 'status' => 'failed', 'error_code' => 'rebuild_failed', 'requested_by' => $this->actor, 'started_at' => now()->subHours(2), 'finished_at' => now()->subHours(2)]);
        $latest = CatalogRun::create(['action' => 'rebuild', 'status' => 'succeeded', 'processed' => 7, 'total' => 7, 'requested_by' => $this->actor, 'started_at' => now()->subHour(), 'finished_at' => now()->subHour()]);
        $active = $this->running('refresh', 1);
        $this->running('reconcile', 30);

        $data = $this->runs()->data();

        $this->assertSame(['counts', 'last_runs', 'active_run', 'refresh_enabled', 'imports_enabled'], array_keys($data));
        $this->assertSame(['families' => 1, 'variants' => 1, 'observations' => 1, 'possible' => 0, 'conflict' => 0, 'unmatched' => 0], $data['counts']);
        $this->assertSame(CatalogRunService::ACTIONS, array_keys($data['last_runs']));
        $this->assertNull($data['last_runs']['import_suggestions']);
        $this->assertSame([
            'status' => 'succeeded', 'processed' => 7, 'total' => 7, 'error_code' => null,
            'started_at' => $latest->started_at->toIso8601ZuluString(), 'finished_at' => $latest->finished_at->toIso8601ZuluString(), 'summary' => [],
        ], $data['last_runs']['rebuild']);
        $this->assertSame($active->id, $data['active_run']['id']);
        $this->assertSame(['id', 'action', 'status', 'processed', 'total', 'error_code', 'started_at', 'finished_at', 'summary'], array_keys($data['active_run']));
        $this->assertSame([true, true], [$data['refresh_enabled'], $data['imports_enabled']]);
    }
}
