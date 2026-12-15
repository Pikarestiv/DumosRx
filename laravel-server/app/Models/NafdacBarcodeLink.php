<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/**
 * @property int $id
 * @property string $barcode
 * @property int $greenbook_product_id
 * @property string $normalized_nrn
 * @property string|null $store_id
 */
class NafdacBarcodeLink extends Model
{
    protected $table = 'nafdac_barcode_links';

    protected $fillable = [
        'barcode',
        'greenbook_product_id',
        'normalized_nrn',
        'store_id',
    ];

    protected $casts = [
        'greenbook_product_id' => 'integer',
    ];
}
