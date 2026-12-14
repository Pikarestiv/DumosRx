<?php

namespace App\Services\Catalog;

use App\Models\NafdacProduct;
use App\Models\SystemConfig;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

class NafdacCatalogImportService
{
    public const VERSION_CONFIG_KEY = 'nafdac_catalog_version';

    /**
     * @param  array<int, array<string, mixed>>  $records
     * @return array{imported: int, unchanged: int, skipped: int, version: int}
     */
    public function importRecords(array $records): array
    {
        $currentVersion = (int) (SystemConfig::getVal(self::VERSION_CONFIG_KEY) ?? 0);
        $nextVersion = $currentVersion + 1;
        $now = now()->utc()->format('Y-m-d H:i:s');

        $candidates = [];
        $skipped = 0;

        foreach ($records as $record) {
            $id = (int) ($record['productId'] ?? 0);
            $name = $this->cleanText($record['productName'] ?? null, 255);
            $nrn = $this->cleanText($record['registrationNumber'] ?? null, 255);

            if ($id <= 0 || $name === null || $nrn === null) {
                $skipped++;

                continue;
            }

            $normalizedNrn = NafdacProduct::normalizeNrn($nrn);
            $normalizedName = NafdacProduct::normalizeName($name);
            if ($normalizedNrn === '' || $normalizedName === '') {
                $skipped++;

                continue;
            }

            $candidates[$id] = [
                'greenbook_product_id' => $id,
                'product_name' => $name,
                'normalized_name' => $normalizedName,
                'registration_number' => $nrn,
                'normalized_nrn' => Str::limit($normalizedNrn, 64, ''),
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
            return ['imported' => 0, 'unchanged' => 0, 'skipped' => $skipped, 'version' => $currentVersion];
        }

        $compareFields = [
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

        $existingById = NafdacProduct::query()
            ->select(['greenbook_product_id', ...$compareFields])
            ->get()
            ->keyBy('greenbook_product_id');

        $rows = [];
        $unchanged = 0;

        foreach ($candidates as $id => $row) {
            $existing = $existingById->get($id);
            if ($existing !== null && ! $this->hasChanged($existing, $row, $compareFields)) {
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

        if ($rows === []) {
            return ['imported' => 0, 'unchanged' => $unchanged, 'skipped' => $skipped, 'version' => $currentVersion];
        }

        $updateColumns = [...$compareFields, 'catalog_version', 'updated_at'];

        DB::transaction(function () use ($rows, $updateColumns, $nextVersion) {
            foreach (array_chunk($rows, 500) as $chunk) {
                NafdacProduct::upsert($chunk, ['greenbook_product_id'], $updateColumns);
            }
            SystemConfig::setVal(self::VERSION_CONFIG_KEY, $nextVersion);
        });

        return ['imported' => count($rows), 'unchanged' => $unchanged, 'skipped' => $skipped, 'version' => $nextVersion];
    }

    /**
     * @param  array<string, mixed>  $incoming
     * @param  array<int, string>  $fields
     */
    private function hasChanged(NafdacProduct $existing, array $incoming, array $fields): bool
    {
        foreach ($fields as $field) {
            if ($existing->getAttribute($field) !== $incoming[$field]) {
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
