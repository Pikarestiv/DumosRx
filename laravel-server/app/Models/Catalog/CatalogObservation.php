<?php

namespace App\Models\Catalog;

use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasOne;

class CatalogObservation extends Model
{
    use HasUuids;

    protected $table = 'catalog_observations';

    protected $guarded = [];

    public $timestamps = false;

    protected $casts = ['removed_at' => 'datetime', 'observed_at' => 'datetime', 'selling_price' => 'decimal:2'];

    public function match(): HasOne
    {
        return $this->hasOne(CatalogMatch::class, 'observation_id');
    }
}
