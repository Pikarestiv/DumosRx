<?php

namespace App\Services\Catalog;

final class BatchResult
{
    /** @param array<string, int> $summary */
    public function __construct(
        public readonly int $processed,
        public readonly ?int $total,
        public readonly ?array $nextCursor,
        public readonly bool $done,
        public readonly array $summary = [],
    ) {}

    public static function expired(float $deadline): bool
    {
        return (float) now()->getPreciseTimestamp(3) / 1000 >= $deadline;
    }

    public static function deadline(float $budgetSeconds): float
    {
        return (float) now()->getPreciseTimestamp(3) / 1000 + $budgetSeconds;
    }
}
