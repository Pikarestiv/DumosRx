<?php

namespace App\Models\Catalog;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class CatalogMatch extends Model
{
    protected $table = 'catalog_matches';

    protected $guarded = [];

    public $incrementing = false;

    public $timestamps = false;

    protected $primaryKey = 'observation_id';

    protected $keyType = 'string';

    protected $casts = ['differences' => 'array'];

    public function observation(): BelongsTo
    {
        return $this->belongsTo(CatalogObservation::class, 'observation_id');
    }

    public function variant(): BelongsTo
    {
        return $this->belongsTo(CatalogVariant::class, 'variant_id');
    }
}
