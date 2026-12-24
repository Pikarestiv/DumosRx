<?php

namespace App\Services\Catalog;

use App\Models\Catalog\CatalogAuditLog;
use Symfony\Component\HttpFoundation\StreamedResponse;
use Throwable;

class CatalogExportService
{
    public const SESSION_MINUTES = 60;

    public const FAILURE_MARKER = 'EXPORT FAILED: this file is incomplete. Do not use it.';

    public function __construct(
        private readonly CatalogExportQuery $query,
        private readonly CatalogStreamAbort $aborter,
        private readonly int $chunk = 500,
    ) {}

    /** @param array{include_price_stats: bool, include_store_names: bool, filters: array<string, ?string>} $options */
    public function csv(array $options, string $actorId): StreamedResponse
    {
        $log = CatalogAudit::export($actorId, ['format' => 'csv', ...$options, 'row_count' => null]);

        return response()->streamDownload(
            fn () => $this->stream($log, $options),
            'dumosrx-catalog-'.now()->utc()->format('Y-m-d-Hi').'.csv',
            ['Content-Type' => 'text/csv; charset=UTF-8', 'Cache-Control' => 'no-store', 'X-Accel-Buffering' => 'no'],
        );
    }

    /**
     * @param  array{include_price_stats: bool, include_store_names: bool, filters: array<string, ?string>}  $options
     * @return ?array<string, mixed>
     */
    public function json(array $options, ?string $exportId, ?string $after, int $limit, string $actorId): ?array
    {
        if ($exportId === null) {
            $total = $this->query->count($options['filters']);
            $log = CatalogAudit::export($actorId, ['format' => 'json', ...$options, 'row_count' => null]);

            return [
                'export_id' => $log->id,
                'columns' => CatalogExportQuery::columns($options['include_price_stats'], $options['include_store_names']),
                ...$this->page($options, null, $limit),
                'total_estimate' => $total,
            ];
        }
        $log = CatalogAuditLog::where('id', $exportId)->where('actor_id', $actorId)->where('action', CatalogAudit::EXPORT)
            ->where('created_at', '>=', now()->subMinutes(self::SESSION_MINUTES))->first();
        if ($log === null || ($log->properties['format'] ?? null) !== 'json') {
            return null;
        }

        return ['export_id' => $log->id, ...$this->page($log->properties, $after, $limit)];
    }

    private function page(array $options, ?string $after, int $limit): array
    {
        return $this->query->page($options['filters'], $after, $limit, (bool) $options['include_price_stats'], (bool) $options['include_store_names']);
    }

    private function stream(CatalogAuditLog $log, array $options): void
    {
        $out = fopen('php://output', 'w');
        $count = 0;
        $completed = false;
        try {
            fwrite($out, "\xEF\xBB\xBF");
            fputcsv($out, CatalogExportQuery::columns($options['include_price_stats'], $options['include_store_names']), ',', '"', '');
            $after = null;
            do {
                $page = $this->page($options, $after, $this->chunk);
                foreach ($page['rows'] as $row) {
                    fputcsv($out, array_map(fn ($value, $column) => in_array($column, CatalogExportQuery::NUMERIC, true) ? $value : CatalogCell::safe($value), $row, array_keys($row)), ',', '"', '');
                    $count++;
                }
                fflush($out);
                flush();
                $after = $page['next_after'];
            } while ($after !== null);
            $completed = true;
        } catch (Throwable $e) {
            CatalogSafeReport::report($e);
            fputcsv($out, [self::FAILURE_MARKER], ',', '"', '');
            fflush($out);
            flush();
        } finally {
            fclose($out);
            $log->update(['properties' => [...$log->properties, 'row_count' => $count, 'completed' => $completed]]);
        }
        if (! $completed) {
            $this->aborter->abort();
        }
    }
}
