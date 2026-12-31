<?php

namespace App\Services\Admin\StoreStatus;

use App\Services\Admin\StockDivergenceService;
use Carbon\CarbonInterface;
use Illuminate\Support\Carbon;

final class SyncStateResolver
{
    public const AFTER_IT_SENDS = 'after_it_sends';

    public const NOT_MEASURED = 'not_measured';

    public const NOT_COMPARABLE = 'not_comparable';

    public const RED = 'red';

    public const AMBER = 'amber';

    public const CATCHING_UP = 'catching_up';

    public const AGREES = 'agrees';

    private const PRESENTATION = [
        'stuck' => ['red', 'Changes stuck'],
        'stock_differs_red' => ['red', 'Stock differs'],
        'differs' => ['amber', 'Differs'],
        'offline' => ['amber', 'Offline'],
        'catching_up' => ['neutral', 'Catching up'],
        'stopped_reporting' => ['neutral', 'Stopped reporting'],
        'no_local_copy' => ['neutral', 'No local copy'],
        'not_measured' => ['neutral', 'Not measured'],
        'agrees' => ['green', 'Agrees'],
    ];

    /** @param array{device_id: string, queue: ?array, stock: ?array, table: ?array, last_report_at: ?string} $row */
    public function classify(array $row, CarbonInterface $now): array
    {
        $stuckChanges = (int) ($row['queue']['stuck_count'] ?? 0);
        $stuck = $stuckChanges > 0;
        $instruments = array_filter([$row['stock'], $row['table']]);

        return [
            'device_id' => $row['device_id'],
            'stopped' => self::stopped($row['last_report_at'], $now),
            'stuck_changes' => $stuckChanges,
            'queue_depth' => (int) ($row['queue']['queue_depth'] ?? 0),
            'stock' => $this->stockVerdict($row['stock'], $stuck),
            'records' => $this->recordsVerdict($row['table'], $stuck),
            'measured' => $instruments !== [],
            'comparable' => array_filter($instruments, fn (array $report) => $this->comparable($report)) !== [],
            'stale' => array_filter($instruments, fn (array $report) => (bool) ($report['stale'] ?? false)) !== [],
            'lacks_copy' => $instruments !== [] && array_filter($instruments, fn (array $report) => ($report['has_local_copy'] ?? true) !== false) === [],
            'stale_disagreeing' => $this->staleStockDisagreed($row['stock']) || $this->staleTablesDisagreed($row['table']),
        ];
    }

    public static function stopped(?string $lastReportAt, CarbonInterface $now): bool
    {
        return $lastReportAt === null
            || Carbon::parse($lastReportAt)->lt($now->copy()->subDays((int) config('store_status.stopped_after_days')));
    }

    /** @param list<array{device_id: string, queue: ?array, stock: ?array, table: ?array, last_report_at: ?string}> $rows */
    public function resolve(array $rows, ?CarbonInterface $contactAt, CarbonInterface $now): array
    {
        $devices = array_map(fn (array $row) => $this->classify($row, $now), $rows);
        $live = array_filter($devices, fn (array $d) => ! $d['stopped']);
        $stopped = array_filter($devices, fn (array $d) => $d['stopped']);
        $stuck = array_filter($live, fn (array $d) => $d['stuck_changes'] > 0);
        $red = array_filter($live, fn (array $d) => $d['stock'] === self::RED);
        $amber = array_filter($live, fn (array $d) => $d['stock'] !== self::RED && in_array(self::AMBER, [$d['stock'], $d['records']], true));
        $catchingUp = array_filter($live, fn (array $d) => $d['records'] === self::CATCHING_UP && ! in_array($d['stock'], [self::RED, self::AMBER], true));
        $measured = array_filter($devices, fn (array $d) => $d['measured']);
        $noneComparable = array_filter($measured, fn (array $d) => $d['comparable']) === [];

        $counts = [
            'devices' => count($devices),
            'reporting' => count($live),
            'stuck_devices' => count($stuck),
            'stuck_changes' => array_sum(array_column($stuck, 'stuck_changes')),
            'red_devices' => count($red),
            'amber_devices' => count($amber),
            'catching_up_devices' => count($catchingUp),
            'stale_disagreeing' => count(array_filter($live, fn (array $d) => $d['stale_disagreeing'])),
            'stopped_devices' => count($stopped),
            'unsent_on_stopped' => array_sum(array_column($stopped, 'queue_depth')),
        ];

        $level = match (true) {
            $stuck !== [] => 'stuck',
            $red !== [] => 'stock_differs_red',
            $amber !== [] => 'differs',
            $contactAt === null || $contactAt->lt($now->copy()->subHours((int) config('store_status.offline_after_hours'))) => 'offline',
            $catchingUp !== [] => 'catching_up',
            $measured !== [] && $noneComparable && array_filter($measured, fn (array $d) => $d['stale']) !== [] => 'stopped_reporting',
            $measured !== [] && $noneComparable && array_filter($measured, fn (array $d) => ! $d['lacks_copy']) === [] => 'no_local_copy',
            $measured === [] => 'not_measured',
            default => 'agrees',
        };

        [$tone, $label] = self::PRESENTATION[$level];

        return [
            'level' => $level,
            'tone' => $tone,
            'label' => $label,
            'badge' => match ($level) {
                'stuck' => $counts['stuck_changes'].' stuck',
                'stock_differs_red', 'differs' => ($counts['red_devices'] + $counts['amber_devices']).' differ',
                default => null,
            },
            'counts' => $counts,
            'contact_at' => $contactAt?->toIso8601String(),
            'table_check_blind_spot' => true,
        ];
    }

    private function comparable(array $report): bool
    {
        return ! ($report['stale'] ?? false) && ($report['has_local_copy'] ?? true) !== false;
    }

    private function stockVerdict(?array $stock, bool $stuck): string
    {
        return match (true) {
            $stock === null => self::NOT_MEASURED,
            $stuck => self::AFTER_IT_SENDS,
            ! $this->comparable($stock) => self::NOT_COMPARABLE,
            ! ($stock['diverged'] ?? false) => self::AGREES,
            $this->valueOffBeyondRatio($stock) => self::RED,
            default => self::AMBER,
        };
    }

    private function valueOffBeyondRatio(array $stock): bool
    {
        $base = max(abs((float) ($stock['server_value_sum'] ?? 0)), abs((float) ($stock['device_value_sum'] ?? 0)));

        return ($stock['value_delta'] ?? null) !== null
            && $base > 0
            && abs((float) $stock['value_delta']) > (float) config('store_status.stock_value_red_ratio') * $base;
    }

    private function recordsVerdict(?array $table, bool $stuck): string
    {
        return match (true) {
            $table === null => self::NOT_MEASURED,
            $stuck => self::AFTER_IT_SENDS,
            ! $this->comparable($table) => self::NOT_COMPARABLE,
            (bool) ($table['diverged'] ?? false) => self::AMBER,
            array_filter((array) ($table['tables'] ?? []), fn ($t) => ($t['verdict'] ?? self::AGREES) !== self::AGREES) !== [] => self::CATCHING_UP,
            default => self::AGREES,
        };
    }

    private function staleStockDisagreed(?array $stock): bool
    {
        return $stock !== null
            && ($stock['stale'] ?? false)
            && ($stock['has_local_copy'] ?? true) !== false
            && (abs((float) ($stock['quantity_delta'] ?? 0)) > StockDivergenceService::EPSILON || (int) ($stock['batch_delta'] ?? 0) !== 0);
    }

    private function staleTablesDisagreed(?array $table): bool
    {
        return $table !== null
            && ($table['stale'] ?? false)
            && ($table['has_local_copy'] ?? true) !== false
            && array_filter((array) ($table['tables'] ?? []), fn ($t) => ($t['verdict'] ?? null) === 'diverged') !== [];
    }
}
