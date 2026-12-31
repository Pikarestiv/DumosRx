<?php

namespace App\Services\Catalog;

use App\Models\NafdacBarcodeLink;
use App\Models\NafdacProduct;
use App\Models\SystemConfig;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;
use Throwable;

class NafdacCatalogImportService
{
    public const VERSION_CONFIG_KEY = 'nafdac_catalog_version';

    private const COMPARE_FIELDS = [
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
    ];

    /**
     * @param  array<int, mixed>  $records
     * @return array{imported: int, unchanged: int, skipped: int, version: int}
     */
    public function importRecords(array $records, bool $markMissingWithdrawn = false): array
    {
        $result = Cache::lock('nafdac_catalog_import', 120)->block(30, function () use ($records, $markMissingWithdrawn): array {
            return $this->runImport($records, $markMissingWithdrawn);
        });
        rescue(fn () => CatalogMissingCounts::refresh(), fn (Throwable $e) => CatalogSafeReport::report($e), false);

        return $result;
    }

    /**
     * @param  array<int, mixed>  $records
     * @return array{imported: int, unchanged: int, skipped: int, version: int}
     */
    private function runImport(array $records, bool $markMissingWithdrawn): array
    {
        $candidates = [];
        $skipped = 0;

        foreach ($records as $record) {
            if (! is_array($record)) {
                $skipped++;

                continue;
            }

            $id = (int) ($record['productId'] ?? 0);
            $name = $this->cleanText($record['productName'] ?? null, 255);
            $nrn = $this->cleanText($record['registrationNumber'] ?? null, 255);

            if ($id <= 0 || $name === null || $nrn === null) {
                $skipped++;

                continue;
            }

            $normalizedNrn = Str::limit(NafdacProduct::normalizeNrn($nrn), 64, '');
            $normalizedName = Str::limit(NafdacProduct::normalizeName($name), 255, '');
            if (! NafdacProduct::isValidNormalizedNrn($normalizedNrn) || $normalizedName === '') {
                $skipped++;

                continue;
            }

            $candidates[$id] = [
                'greenbook_product_id' => $id,
                'product_name' => $name,
                'normalized_name' => $normalizedName,
                'registration_number' => $nrn,
                'normalized_nrn' => $normalizedNrn,
                'category' => $this->cleanText($record['category'] ?? ($record['productCategory'] ?? null), 80),
                'active_ingredients' => $this->cleanText($record['activeIngredients'] ?? null, 2000),
                'strength' => $this->cleanText($record['strength'] ?? null, 255),
                'dosage_form' => $this->cleanText($record['dosageForm'] ?? null, 120),
                'route' => $this->cleanText($record['route'] ?? null, 80),
                'pack_size' => $this->cleanText($record['packSize'] ?? null, 160),
                'manufacturer_name' => $this->cleanText($record['manufacturerName'] ?? null, 255),
                'applicant_name' => $this->cleanText($record['applicantName'] ?? null, 255),
                'marketing_category' => $this->cleanText($record['marketingCategory'] ?? null, 120),
                'atc_code' => $this->cleanText($record['atcCode'] ?? null, 32),
                'status' => $this->cleanText($record['status'] ?? null, 64),
            ];
        }

        if ($candidates === []) {
            $currentVersion = (int) (SystemConfig::getVal(self::VERSION_CONFIG_KEY) ?? 0);

            return ['imported' => 0, 'unchanged' => 0, 'skipped' => $skipped, 'version' => $currentVersion];
        }

        return DB::transaction(function () use ($candidates, $skipped, $markMissingWithdrawn): array {
            $lockedConfig = SystemConfig::query()
                ->where('key', self::VERSION_CONFIG_KEY)
                ->lockForUpdate()
                ->first();
            $currentVersion = $lockedConfig ? (int) $lockedConfig->value : (int) (SystemConfig::getVal(self::VERSION_CONFIG_KEY) ?? 0);
            $nextVersion = $currentVersion + 1;
            $now = now()->utc()->format('Y-m-d H:i:s');

            /** @var array<int, array<string, mixed>> $existingById */
            $existingById = [];
            $invalidIdsToPurge = [];
            $withdrawnIds = [];

            $cursor = DB::table('nafdac_products')
                ->select(['greenbook_product_id', ...self::COMPARE_FIELDS])
                ->cursor();

            foreach ($cursor as $existingRow) {
                $existingId = (int) $existingRow->greenbook_product_id;
                $rowArr = (array) $existingRow;
                if (! isset($candidates[$existingId])) {
                    $existingNrn = (string) ($rowArr['normalized_nrn'] ?? '');
                    if (! NafdacProduct::isValidNormalizedNrn($existingNrn)) {
                        $invalidIdsToPurge[] = $existingId;
                        if (($rowArr['status'] ?? null) !== 'Withdrawn') {
                            $withdrawnIds[] = $existingId;
                        }
                    } elseif ($markMissingWithdrawn && ($rowArr['status'] ?? null) !== 'Withdrawn') {
                        $withdrawnIds[] = $existingId;
                    }

                    continue;
                }
                $existingById[$existingId] = $rowArr;
            }

            $rows = [];
            $unchanged = 0;

            foreach ($candidates as $id => $row) {
                $existing = $existingById[$id] ?? null;
                if ($existing !== null && ! $this->hasChanged($existing, $row)) {
                    $unchanged++;

                    continue;
                }
                $rows[] = [
                    ...$row,
                    'catalog_version' => $nextVersion,
                    'created_at' => $now,
                    'updated_at' => $now,
                ];
            }

            if ($invalidIdsToPurge !== []) {
                foreach (array_chunk($invalidIdsToPurge, 500) as $idChunk) {
                    if (Schema::hasTable('nafdac_barcode_links')) {
                        NafdacBarcodeLink::query()->whereIn('greenbook_product_id', $idChunk)->delete();
                    }
                }
            }

            if ($rows === [] && $withdrawnIds === []) {
                return ['imported' => 0, 'unchanged' => $unchanged, 'skipped' => $skipped, 'version' => $currentVersion];
            }

            $updateColumns = [...self::COMPARE_FIELDS, 'catalog_version', 'updated_at'];
            foreach (array_chunk($rows, 500) as $chunk) {
                NafdacProduct::upsert($chunk, ['greenbook_product_id'], $updateColumns);
            }

            if ($withdrawnIds !== []) {
                foreach (array_chunk($withdrawnIds, 500) as $idChunk) {
                    NafdacProduct::query()
                        ->whereIn('greenbook_product_id', $idChunk)
                        ->update([
                            'status' => 'Withdrawn',
                            'catalog_version' => $nextVersion,
                            'updated_at' => $now,
                        ]);
                }
            }

            SystemConfig::setVal(self::VERSION_CONFIG_KEY, $nextVersion);

            return [
                'imported' => count($rows) + count($withdrawnIds),
                'unchanged' => $unchanged,
                'skipped' => $skipped,
                'version' => $nextVersion,
            ];
        });
    }

    /**
     * @param  array<string, mixed>  $existing
     * @param  array<string, mixed>  $incoming
     */
    private function hasChanged(array $existing, array $incoming): bool
    {
        foreach (self::COMPARE_FIELDS as $field) {
            if (($existing[$field] ?? null) !== $incoming[$field]) {
                return true;
            }
        }

        return false;
    }

    private function cleanText(mixed $value, int $maxLen): ?string
    {
        if (! is_string($value)) {
            return null;
        }
        $trimmed = trim((string) preg_replace('/\s+/', ' ', $value));
        if ($trimmed === '') {
            return null;
        }

        return mb_strlen($trimmed, 'UTF-8') > $maxLen
            ? mb_substr($trimmed, 0, $maxLen, 'UTF-8')
            : $trimmed;
    }
}
