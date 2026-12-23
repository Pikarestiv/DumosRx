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

class CatalogImportService
{
    private const FAMILY_FIELDS = ['brand', 'generic_name', 'strength', 'dosage_form'];

    private CatalogStrengthSanity $sanity;

    public function importSuggestions(string $path): CatalogImport
    {
        $seed = json_decode((string) file_get_contents($path), true, flags: JSON_THROW_ON_ERROR);

        return $this->run('suggestions', function (CatalogImport $import) use ($seed): void {
            foreach ($seed['products'] as $product) {
                $this->ingest($import, 'Suggestions', [
                    'brand' => $product['name'],
                    'generic_name' => $product['generic_name'] ?? null,
                    'strength' => $product['strength'] ?? null,
                    'dosage_form' => $product['dosage_form'] ?? null,
                    'manufacturer' => $product['manufacturer'] ?? null,
                ]);
            }
        });
    }

    public function importNafdac(): CatalogImport
    {
        return $this->run('nafdac', function (CatalogImport $import): void {
            NafdacProduct::query()->chunkById(500, function ($chunk) use ($import): void {
                foreach ($chunk as $row) {
                    $this->ingest($import, 'NAFDAC', [
                        'brand' => $row->product_name,
                        'generic_name' => $row->active_ingredients,
                        'strength' => $row->strength,
                        'dosage_form' => $row->dosage_form,
                        'manufacturer' => $row->manufacturer_name,
                        'pack_size' => $row->pack_size,
                        'nafdac_number' => $row->registration_number,
                        'greenbook_product_id' => (string) $row->greenbook_product_id,
                    ]);
                }
            }, 'greenbook_product_id');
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
    }

    private function run(string $source, callable $work): CatalogImport
    {
        $this->sanity = new CatalogStrengthSanity;
        $import = CatalogImport::create(['source' => $source, 'status' => 'running']);
        $work($import);
        $import->update(['status' => 'completed']);

        return $import;
    }

    private function ingest(CatalogImport $import, string $source, array $row): void
    {
        if (trim((string) $row['brand']) === '') {
            return;
        }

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
            $this->record($import, 'product', $family->id, 'created', null);
            $this->writeFamilyValues($family, $source, $row);
        } elseif ($family->manufacturer === null && ($row['manufacturer'] ?? null) !== null) {
            $this->fillManufacturer($import, $family, $source, $row);
        }

        $this->ensureVariant($import, $family, $row);
    }

    private function fillManufacturer(CatalogImport $import, CatalogProduct $family, string $source, array $row): void
    {
        if ($this->hasYouValue('product', $family->id, 'manufacturer')) {
            return;
        }

        $value = $this->putValue('product', $family->id, 'manufacturer', $row['manufacturer'], $source, $row['greenbook_product_id'] ?? null);
        $family->update(['manufacturer' => $row['manufacturer']]);
        $this->record($import, 'product', $family->id, 'updated', ['attributes' => ['manufacturer' => null], 'field_value_ids' => [$value->id]]);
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

    private function writeFamilyValues(CatalogProduct $family, string $source, array $row): void
    {
        $warning = $this->sanity->check($row);

        foreach ([...self::FAMILY_FIELDS, 'manufacturer'] as $field) {
            if (($row[$field] ?? null) === null || $row[$field] === '') {
                continue;
            }
            $ref = trim(($row['greenbook_product_id'] ?? '').' '.($field === 'strength' ? (string) $warning : ''));
            $this->putValue('product', $family->id, $field, $row[$field], $source, $ref === '' ? null : $ref);
        }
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

        CatalogFieldValue::where(['owner_type' => $row->owner_type, 'owner_id' => $row->owner_id])->where('source', '!=', 'You')->delete();

        $keep = $this->hasAnyYouValue($row) || ($model instanceof CatalogProduct && $model->variants()->exists());
        if (! $keep) {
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
        $model->update($row->before['attributes'] ?? []);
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
