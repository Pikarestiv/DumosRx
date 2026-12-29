<?php

namespace Tests\Feature\Catalog;

use Illuminate\Support\Facades\File;
use Tests\TestCase;

class CatalogAuditSeamTest extends TestCase
{
    public function test_catalog_code_never_references_activity_logs(): void
    {
        $files = [
            ...File::allFiles(app_path('Services/Catalog')),
            ...File::glob(app_path('Http/Controllers/Api/Admin/AdminCatalog*.php')),
        ];
        $this->assertGreaterThan(5, count($files));

        $offenders = collect($files)
            ->filter(fn ($file) => preg_match('/ActivityLog|activity_logs/', File::get((string) $file)) === 1)
            ->map(fn ($file) => basename((string) $file))
            ->values()
            ->all();

        $this->assertSame([], $offenders);
    }
}
