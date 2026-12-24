<?php

namespace App\Models\Catalog;

use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;

class CatalogRun extends Model
{
    use HasUuids;

    protected $table = 'catalog_runs';

    protected $guarded = [];

    protected $casts = [
        'cursor' => 'array',
        'summary' => 'array',
        'processed' => 'integer',
        'total' => 'integer',
        'started_at' => 'datetime',
        'heartbeat_at' => 'datetime',
        'finished_at' => 'datetime',
    ];

    /** @return array{id: string, action: string, status: string, processed: int, total: ?int, error_code: ?string, started_at: ?string, finished_at: ?string, summary: array<string, int>} */
    public function toPanel(): array
    {
        return [
            'id' => $this->id,
            'action' => $this->action,
            'status' => $this->status,
            'processed' => $this->processed,
            'total' => $this->total,
            'error_code' => $this->error_code,
            'started_at' => $this->started_at?->toIso8601ZuluString(),
            'finished_at' => $this->finished_at?->toIso8601ZuluString(),
            'summary' => $this->summary ?? [],
        ];
    }
}
