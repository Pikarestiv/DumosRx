<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/**
 * @property int $greenbook_product_id
 * @property string $product_name
 * @property string $normalized_name
 * @property string $registration_number
 * @property string $normalized_nrn
 * @property string|null $category
 * @property string|null $active_ingredients
 * @property string|null $strength
 * @property string|null $dosage_form
 * @property string|null $route
 * @property string|null $pack_size
 * @property string|null $manufacturer_name
 * @property string|null $applicant_name
 * @property string|null $marketing_category
 * @property string|null $atc_code
 * @property string|null $status
 * @property int $catalog_version
 */
class NafdacProduct extends Model
{
    protected $table = 'nafdac_products';

    protected $primaryKey = 'greenbook_product_id';

    public $incrementing = false;

    protected $keyType = 'int';

    protected $fillable = [
        'greenbook_product_id',
        'product_name',
        'normalized_name',
        'registration_number',
        'normalized_nrn',
        'category',
        'active_ingredients',
        'strength',
        'dosage_form',
        'route',
        'pack_size',
        'manufacturer_name',
        'applicant_name',
        'marketing_category',
        'atc_code',
        'status',
        'catalog_version',
    ];

    protected $casts = [
        'greenbook_product_id' => 'integer',
        'catalog_version' => 'integer',
    ];

    public static function normalizeNrn(?string $raw): string
    {
        $stripped = preg_replace(
            '/^(?:NAFDAC\s*(?:REG(?:ISTRATION)?\.?\s*)?(?:NO\.?|NUMBER)?|REG(?:ISTRATION)?\.?\s*(?:NO\.?|NUMBER)|NRN)\s*[:#-]?\s*/i',
            '',
            trim((string) $raw),
        ) ?? '';

        return strtoupper((string) (preg_replace('/[^A-Z0-9]/i', '', $stripped) ?? ''));
    }

    public static function isValidNormalizedNrn(string $normalizedNrn): bool
    {
        return strlen($normalizedNrn) >= 4 && preg_match('/\d/', $normalizedNrn) === 1;
    }

    public static function normalizeName(?string $raw): string
    {
        $collapsed = preg_replace('/[^a-z0-9]+/i', ' ', strtolower(trim((string) $raw))) ?? '';

        return trim($collapsed);
    }
}
