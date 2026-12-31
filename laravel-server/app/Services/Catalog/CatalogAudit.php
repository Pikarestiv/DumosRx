<?php

namespace App\Services\Catalog;

use App\Models\Catalog\CatalogAuditLog;
use App\Models\Catalog\CatalogDecision;

class CatalogAudit
{
    public const SUBJECT_DECISION = 'catalog_decision';

    public const EXPORT = 'CATALOG_EXPORT';

    public static function record(string $action, CatalogDecision $decision, string $actorId, ?string $batchId = null): void
    {
        CatalogAuditLog::create([
            'actor_id' => $actorId,
            'action' => $action,
            'subject_type' => self::SUBJECT_DECISION,
            'subject_id' => $decision->id,
            'batch_id' => $batchId,
            'properties' => ['type' => $decision->type],
        ]);
    }

    /** @param array<string, mixed> $properties */
    public static function export(string $actorId, array $properties): CatalogAuditLog
    {
        return CatalogAuditLog::create(['actor_id' => $actorId, 'action' => self::EXPORT, 'subject_type' => null, 'properties' => $properties]);
    }

    /** @param array<string, mixed> $changes */
    public static function updateExport(CatalogAuditLog $log, array $changes): void
    {
        $log->update(['properties' => [...$log->properties, ...$changes]]);
    }

    /** @param array<string, mixed> $attributes */
    public static function copyLegacy(array $attributes): void
    {
        CatalogAuditLog::create($attributes);
    }
}
