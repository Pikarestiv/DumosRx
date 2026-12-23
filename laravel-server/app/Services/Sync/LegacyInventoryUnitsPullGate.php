<?php

namespace App\Services\Sync;

/** Serves inventory_units only to bundles from INTRODUCED_IN, which know the table.
 * Retire once no active device reports an older X-App-Version; see laravel-server/AGENTS.md. */
final class LegacyInventoryUnitsPullGate
{
    public const INTRODUCED_IN = '0.0.44';

    public const TABLE = 'inventory_units';

    public static function tables(array $tables, ?string $appVersion): array
    {
        $legacy = ! $appVersion || version_compare($appVersion, self::INTRODUCED_IN, '<');

        return $legacy ? $tables : [...$tables, self::TABLE];
    }
}
