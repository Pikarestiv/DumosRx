<?php

namespace App\Services\Catalog;

use App\Models\Catalog\CatalogAuditLog;
use App\Models\Catalog\CatalogDecision;

class CatalogAudit
{
    public const SUBJECT_DECISION = 'catalog_decision';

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
}
