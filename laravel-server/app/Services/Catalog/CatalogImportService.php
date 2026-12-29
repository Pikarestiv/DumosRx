<?php

namespace App\Services\Catalog;

use App\Models\Catalog\CatalogFieldValue;
use App\Models\Catalog\CatalogImport;
use App\Models\Catalog\CatalogImportRow;
use App\Models\Catalog\CatalogProduct;
use App\Models\Catalog\CatalogVariant;
use App\Models\NafdacProduct;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Facades\DB;
use InvalidArgumentException;
use Throwable;

class CatalogImportService
{
    private const FAMILY_FIELDS = ['brand', 'generic_name', 'strength', 'dosage_form'];

    public const CHUNK = 500;

    public function importSuggestions(string $path): CatalogImport
    {
        return $this->drain(fn (?CatalogImport $import, ?array $cursor) => $this->importSuggestionsBatch($import, $cursor, INF, $path));
    }

    public function importNafdac(): CatalogImport
    {
        return $this->drain(fn (?CatalogImport $import, ?array $cursor) => $this->importNafdacBatch($import, $cursor, INF));
    }

    public function importSuggestionsBatch(?CatalogImport $import, ?array $cursor, float $budgetSeconds, ?string $path = null, int $chunk = self::CHUNK): BatchResult
    {
        $seed = json_decode((string) file_get_contents($path ?? database_path('seeders/data/suggestions.json')), true, flags: JSON_THROW_ON_ERROR);
        $rows = array_map(fn (array $product) => [
            'brand' => $product['name'],
            'generic_name' => $product['generic_name'] ?? null,
            'strength' => $product['strength'] ?? null,
            'dosage_form' => $product['dosage_form'] ?? null,
            'manufacturer' => $product['manufacturer'] ?? null,
        ], $seed['products']);
        $offset = (int) ($cursor['offset'] ?? 0);

        return $this->batch($import, 'suggestions', count($rows), function (CatalogImport $import, CatalogStrengthSanity $sanity) use ($rows, $offset, $budgetSeconds, $chunk): array {
            $deadline = BatchResult::deadline($budgetSeconds);
            foreach (array_slice($rows, 0, $offset) as $row) {
                $this->warm($sanity, $row);
            }
            $position = $offset;
            do {
                foreach (array_slice($rows, $position, $chunk) as $row) {
                    $this->ingest($import, $sanity, 'Suggestions', $row);
                }
                $position = min($position + $chunk, count($rows));
            } while ($position < count($rows) && ! BatchResult::expired($deadline));

            return [$position, ['offset' => $position], $position >= count($rows)];
        });
    }

    public function importNafdacBatch(?CatalogImport $import, ?array $cursor, float $budgetSeconds, int $chunk = self::CHUNK): BatchResult
    {
        $after = isset($cursor['after']) ? (int) $cursor['after'] : null;

        return $this->batch($import, 'nafdac', NafdacProduct::count(), function (CatalogImport $import, CatalogStrengthSanity $sanity) use ($after, $budgetSeconds, $chunk): array {
            $deadline = BatchResult::deadline($budgetSeconds);
            if ($after !== null) {
                NafdacProduct::where('greenbook_product_id', '<=', $after)->lazyById(1000, 'greenbook_product_id')
                    ->each(fn (NafdacProduct $row) => $this->warm($sanity, $this->nafdacRow($row)));
            }
            do {
                $rows = NafdacProduct::query()->when($after !== null, fn ($q) => $q->where('greenbook_product_id', '>', $after))
                    ->orderBy('greenbook_product_id')->limit($chunk)->get();
                foreach ($rows as $row) {
                    $this->ingest($import, $sanity, 'NAFDAC', $this->nafdacRow($row));
                }
                $after = $rows->last()->greenbook_product_id ?? $after;
                $done = $rows->count() < $chunk;
            } while (! $done && ! BatchResult::expired($deadline));
            $processed = $after === null ? 0 : NafdacProduct::where('greenbook_product_id', '<=', $after)->count();

            return [$processed, ['after' => $after], $done];
        });
    }

    public function undo(CatalogImport $import): void
    {
        if ($import->reverted_at !== null) {
            throw new InvalidArgumentException('Import already undone.');
        }

        DB::transaction(function () use ($import): void {
            $import->rows()->orderByDesc('id')->get()->sortBy(fn (CatalogImportRow $r) => $r->owner_type === 'variant' ? 0 : 1)->each(function (CatalogImportRow $row): void {
                $row->action === 'created' ? $this->undoCreated($row) : $this->undoUpdated($row);
            });
            $import->update(['status' => 'reverted', 'reverted_at' => now()]);
        });
        rescue(fn () => CatalogMissingCounts::refresh(), fn (Throwable $e) => CatalogSafeReport::report($e), false);
    }

    private function drain(callable $batch): CatalogImport
    {
        $import = null;
        $cursor = null;
        do {
            $result = $batch($import, $cursor);
            $cursor = $result->nextCursor;
            $import ??= CatalogImport::findOrFail($cursor['import_id']);
        } while (! $result->done);

        return $import->refresh();
    }

    private function batch(?CatalogImport $import, string $source, int $total, callable $work): BatchResult
    {
        $import ??= CatalogImport::create(['source' => $source, 'status' => 'running']);
        $before = $import->rows()->count();

        try {
            [$processed, $cursor, $done] = $work($import, new CatalogStrengthSanity);
        } catch (Throwable $e) {
            $import->update(['status' => 'failed']);

            throw $e;
        }

        if ($done) {
            $import->update(['status' => 'completed']);
            rescue(fn () => CatalogMissingCounts::refresh(), fn (Throwable $e) => CatalogSafeReport::report($e), false);
        }

        return new BatchResult($processed, $total, ['import_id' => $import->id, ...$cursor], $done, ['records' => $import->rows()->count() - $before]);
    }

    private function nafdacRow(NafdacProduct $row): array
    {
        return [
            'brand' => $row->product_name,
            'generic_name' => $row->active_ingredients,
            'strength' => $row->strength,
            'dosage_form' => $row->dosage_form,
            'manufacturer' => $row->manufacturer_name,
            'pack_size' => $row->pack_size,
            'nafdac_number' => $row->registration_number,
            'greenbook_product_id' => (string) $row->greenbook_product_id,
        ];
    }

    private function warm(CatalogStrengthSanity $sanity, array $row): void
    {
        if (trim((string) $row['brand']) !== '') {
            $sanity->check($row);
        }
    }

    private function ingest(CatalogImport $import, CatalogStrengthSanity $sanity, string $source, array $row): void
    {
        if (trim((string) $row['brand']) === '') {
            return;
        }

        DB::transaction(function () use ($import, $sanity, $source, $row): void {
            $familyKey = CatalogIdentityKey::family($row);
            $family = CatalogProduct::where('identity_key', $familyKey)->first();

            if ($family === null) {
                $family = CatalogProduct::create([
                    'brand' => $row['brand'],
                    'generic_name' => $row['generic_name'],
                    'strength' => $row['strength'],
                    'dosage_form' => $row['dosage_form'],
                    'manufacturer' => $row['manufacturer'],
                    'identity_key' => $familyKey,
                    'origin' => 'import',
                ]);
                $ids = $this->writeFamilyValues($family, $source, $row, $sanity);
                $this->record($import, 'product', $family->id, 'created', ['field_value_ids' => $ids]);
            } else {
                $this->enrichFamily($import, $family, $source, $row, $sanity);
            }

            $this->ensureVariant($import, $family, $row);
        });
    }

    private function enrichFamily(CatalogImport $import, CatalogProduct $family, string $source, array $row, CatalogStrengthSanity $sanity): void
    {
        $ids = $this->writeFamilyValues($family, $source, $row, $sanity);
        $attributes = [];
        $written = [];

        if ($family->manufacturer === null && ($row['manufacturer'] ?? null) !== null && ! $this->hasYouValue('product', $family->id, 'manufacturer')) {
            $attributes = ['manufacturer' => null];
            $written = ['manufacturer' => $row['manufacturer']];
            $family->update($written);
        }

        if ($ids !== [] || $written !== []) {
            $this->record($import, 'product', $family->id, 'updated', ['attributes' => $attributes, 'written' => $written, 'field_value_ids' => $ids]);
        }
    }

    private function ensureVariant(CatalogImport $import, CatalogProduct $family, array $row): void
    {
        $key = CatalogIdentityKey::variant($family->identity_key, $row);

        if (CatalogVariant::where('identity_key', $key)->exists()) {
            return;
        }

        $variant = CatalogVariant::create([
            'catalog_product_id' => $family->id,
            'pack_size' => $row['pack_size'] ?? null,
            'nafdac_number' => $row['nafdac_number'] ?? null,
            'greenbook_product_id' => $row['greenbook_product_id'] ?? null,
            'identity_key' => $key,
            'origin' => 'import',
        ]);
        $this->record($import, 'variant', $variant->id, 'created', null);
    }

    /**
     * @return list<string>
     */
    private function writeFamilyValues(CatalogProduct $family, string $source, array $row, CatalogStrengthSanity $sanity): array
    {
        $warning = $sanity->check($row);
        $ids = [];

        foreach ([...self::FAMILY_FIELDS, 'manufacturer'] as $field) {
            if (($row[$field] ?? null) === null || $row[$field] === '') {
                continue;
            }
            $exists = CatalogFieldValue::where(['owner_type' => 'product', 'owner_id' => $family->id, 'field' => $field])
                ->whereIn('source', [$source, 'You'])->exists();
            if ($exists) {
                continue;
            }
            $ref = trim(($row['greenbook_product_id'] ?? '').' '.($field === 'strength' ? (string) $warning : ''));
            $ids[] = $this->putValue('product', $family->id, $field, $row[$field], $source, $ref === '' ? null : $ref)->id;
        }

        return $ids;
    }

    private function putValue(string $type, string $id, string $field, ?string $value, string $source, ?string $ref): CatalogFieldValue
    {
        return CatalogFieldValue::create([
            'owner_type' => $type, 'owner_id' => $id, 'field' => $field,
            'value' => $value, 'source' => $source, 'source_ref' => $ref,
        ]);
    }

    private function hasYouValue(string $type, string $id, string $field): bool
    {
        return CatalogFieldValue::where(['owner_type' => $type, 'owner_id' => $id, 'field' => $field, 'source' => 'You'])->exists();
    }

    private function record(CatalogImport $import, string $type, string $id, string $action, ?array $before): void
    {
        CatalogImportRow::create(['import_id' => $import->id, 'owner_type' => $type, 'owner_id' => $id, 'action' => $action, 'before' => $before]);
    }

    private function undoCreated(CatalogImportRow $row): void
    {
        $model = $this->owner($row);
        if ($model === null) {
            return;
        }

        CatalogFieldValue::whereIn('id', $row->before['field_value_ids'] ?? [])->where('source', '!=', 'You')->delete();

        $keep = $this->hasAnyYouValue($row) || ($model instanceof CatalogProduct && $model->variants()->exists());
        if (! $keep) {
            CatalogFieldValue::where(['owner_type' => $row->owner_type, 'owner_id' => $row->owner_id])->where('source', '!=', 'You')->delete();
            $model->delete();
        }
    }

    private function undoUpdated(CatalogImportRow $row): void
    {
        $model = $this->owner($row);
        if ($model === null) {
            return;
        }

        CatalogFieldValue::whereIn('id', $row->before['field_value_ids'] ?? [])->where('source', '!=', 'You')->delete();

        foreach ($row->before['attributes'] ?? [] as $field => $prior) {
            $untouched = $model->getAttribute($field) === ($row->before['written'][$field] ?? null);
            if ($untouched && ! $this->hasYouValue($row->owner_type, $row->owner_id, $field)) {
                $model->update([$field => $prior]);
            }
        }
    }

    private function hasAnyYouValue(CatalogImportRow $row): bool
    {
        return CatalogFieldValue::where(['owner_type' => $row->owner_type, 'owner_id' => $row->owner_id, 'source' => 'You'])->exists();
    }

    private function owner(CatalogImportRow $row): ?Model
    {
        return ($row->owner_type === 'product' ? CatalogProduct::class : CatalogVariant::class)::find($row->owner_id);
    }
}
