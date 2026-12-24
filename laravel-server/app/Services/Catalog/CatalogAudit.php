<?php

namespace App\Services\Catalog;

use App\Models\ActivityLog;
use App\Models\Catalog\CatalogDecision;

class CatalogAudit
{
    public static function record(string $action, CatalogDecision $decision, string $actorId, ?string $batchId = null): void
    {
        ActivityLog::create([
            'user_id' => $actorId,
            'action' => $action,
            'description' => 'Catalog decision '.$decision->type,
            'properties' => ['decision_id' => $decision->id, 'type' => $decision->type] + ($batchId === null ? [] : ['batch_id' => $batchId]),
        ]);
    }
}
