<?php

namespace App\Services\Catalog;

use App\Exceptions\CatalogRunRefused;
use App\Models\Catalog\CatalogImport;
use App\Models\Catalog\CatalogObservation;
use App\Models\Catalog\CatalogProduct;
use App\Models\Catalog\CatalogRun;
use App\Models\Catalog\CatalogVariant;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Arr;
use InvalidArgumentException;
use Throwable;

class CatalogRunService
{
    public const ACTIONS = ['import_suggestions', 'import_nafdac', 'refresh', 'reconcile', 'rebuild'];

    public const STALE_MINUTES = 15;

    public function __construct(
        private readonly CatalogImportService $imports,
        private readonly CatalogObservationRefresher $refresher,
        private readonly CatalogMatchService $matcher,
        private readonly CatalogQueryService $query,
    ) {}

    public function start(string $action, string $actorId): CatalogRun
    {
        if (! in_array($action, self::ACTIONS, true)) {
            throw new InvalidArgumentException('Unknown catalog action.');
        }
        $this->gate($action);

        $active = CatalogRun::where('active_action', $action)->first();
        if ($active !== null && ! $this->stale($active)) {
            return $active;
        }
        if ($active !== null) {
            CatalogRun::whereKey($active->id)->where('status', 'running')
                ->update(['status' => 'abandoned', 'active_action' => null, 'finished_at' => now()]);
        }

        try {
            $run = CatalogRun::create([
                'action' => $action, 'status' => 'running', 'active_action' => $action, 'requested_by' => $actorId,
                'started_at' => now(), 'heartbeat_at' => now(),
            ]);
        } catch (UniqueConstraintViolationException) {
            return CatalogRun::where('active_action', $action)->firstOrFail();
        }

        return $this->step($run);
    }

    public function step(CatalogRun $run): CatalogRun
    {
        if ($run->status !== 'running') {
            return $run;
        }

        try {
            $this->gate($run->action);
        } catch (CatalogRunRefused $e) {
            return $this->finish($run, 'failed', $e->errorCode);
        }

        try {
            $result = $this->batch($run);
        } catch (Throwable $e) {
            report($e);

            return $this->finish($run, 'failed', match ($run->action) {
                'import_suggestions', 'import_nafdac' => 'import_failed',
                'rebuild' => 'rebuild_failed',
                default => 'refresh_failed',
            });
        }

        $summary = $run->summary ?? [];
        foreach ($result->summary as $key => $count) {
            $summary[$key] = ($summary[$key] ?? 0) + $count;
        }
        $run->fill(['processed' => $result->processed, 'total' => $result->total, 'cursor' => $result->nextCursor, 'summary' => $summary, 'heartbeat_at' => now()]);

        return $result->done ? $this->finish($run, 'succeeded', null) : tap($run)->save();
    }

    /** @return array{counts: array<string, int>, last_runs: array<string, ?array<string, mixed>>, active_run: ?array<string, mixed>, refresh_enabled: bool, imports_enabled: bool} */
    public function data(): array
    {
        $last = [];
        foreach (self::ACTIONS as $action) {
            $run = CatalogRun::where('action', $action)->orderByDesc('started_at')->orderByDesc('id')->first();
            $last[$action] = $run === null ? null : Arr::only($run->toPanel(), ['status', 'processed', 'total', 'error_code', 'started_at', 'finished_at']);
        }
        $active = CatalogRun::whereNotNull('active_action')->where('heartbeat_at', '>=', now()->subMinutes(self::STALE_MINUTES))
            ->orderByDesc('started_at')->orderByDesc('id')->first();

        return [
            'counts' => [
                'families' => CatalogProduct::where('status', 'active')->whereNull('merged_into_id')->count(),
                'variants' => CatalogVariant::where('status', 'active')->whereNull('merged_into_id')->count(),
                'observations' => CatalogObservation::whereNull('removed_at')->count(),
                ...$this->query->possibleMatchCounts(),
            ],
            'last_runs' => $last,
            'active_run' => $active?->toPanel(),
            'refresh_enabled' => (bool) config('catalog.refresh_enabled'),
            'imports_enabled' => (bool) config('catalog.refresh_enabled') || ! app()->environment('production'),
        ];
    }

    private function gate(string $action): void
    {
        if (config('catalog.refresh_enabled')) {
            return;
        }
        if (in_array($action, ['refresh', 'reconcile', 'rebuild'], true)) {
            throw new CatalogRunRefused('refresh_disabled');
        }
        if (app()->environment('production')) {
            throw new CatalogRunRefused('imports_disabled');
        }
    }

    private function batch(CatalogRun $run): BatchResult
    {
        $budget = (float) config('catalog.run_budget_seconds');
        $cursor = $run->cursor;
        $import = isset($cursor['import_id']) ? CatalogImport::find($cursor['import_id']) : null;

        return match ($run->action) {
            'import_suggestions' => $this->imports->importSuggestionsBatch($import, $cursor, $budget),
            'import_nafdac' => $this->imports->importNafdacBatch($import, $cursor, $budget),
            'refresh' => $this->refresher->refreshBatch(false, $cursor, $budget),
            'reconcile' => $this->refresher->refreshBatch(true, $cursor, $budget),
            default => $this->matcher->rebuildBatch($cursor, $budget),
        };
    }

    private function finish(CatalogRun $run, string $status, ?string $errorCode): CatalogRun
    {
        $run->fill(['status' => $status, 'error_code' => $errorCode, 'active_action' => null, 'heartbeat_at' => now(), 'finished_at' => now()])->save();

        return $run;
    }

    private function stale(CatalogRun $run): bool
    {
        return $run->heartbeat_at === null || $run->heartbeat_at->lt(now()->subMinutes(self::STALE_MINUTES));
    }
}
