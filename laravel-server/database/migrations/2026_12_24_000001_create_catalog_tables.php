<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('catalog_products', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->string('brand')->nullable();
            $table->string('generic_name')->nullable();
            $table->string('strength', 255)->nullable();
            $table->string('dosage_form', 255)->nullable();
            $table->string('category', 100)->nullable();
            $table->string('manufacturer')->nullable();
            $table->string('status', 20)->default('active');
            $table->uuid('merged_into_id')->nullable();
            $table->char('identity_key', 64)->unique();
            $table->string('origin', 20)->default('auto');
            $table->timestamps();
            $table->index('status');
            $table->index('merged_into_id');
        });

        Schema::create('catalog_variants', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('catalog_product_id')->constrained('catalog_products')->cascadeOnDelete();
            $table->string('pack_size', 255)->nullable();
            $table->string('barcode', 255)->nullable();
            $table->string('nafdac_number', 255)->nullable();
            $table->string('greenbook_product_id', 64)->nullable();
            $table->string('status', 20)->default('active');
            $table->uuid('merged_into_id')->nullable();
            $table->char('identity_key', 64)->unique();
            $table->string('origin', 20)->default('auto');
            $table->timestamps();
            $table->index('catalog_product_id');
            $table->index('barcode');
            $table->index('nafdac_number');
            $table->index('greenbook_product_id');
            $table->index('merged_into_id');
        });

        Schema::create('catalog_observations', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('store_id');
            $table->uuid('store_product_id');
            $table->string('name');
            $table->string('generic_name')->nullable();
            $table->string('strength', 255)->nullable();
            $table->string('dosage_form', 255)->nullable();
            $table->string('pack_size', 255)->nullable();
            $table->string('barcode', 255)->nullable();
            $table->string('nafdac_number', 255)->nullable();
            $table->string('manufacturer')->nullable();
            $table->char('fingerprint', 64);
            $table->timestamp('removed_at')->nullable();
            $table->timestamp('observed_at');
            $table->unique(['store_id', 'store_product_id']);
            $table->index('barcode');
            $table->index('nafdac_number');
            $table->index('fingerprint');
        });

        Schema::create('catalog_matches', function (Blueprint $table) {
            $table->uuid('observation_id')->primary();
            $table->uuid('variant_id')->nullable();
            $table->enum('confidence', ['high', 'possible', 'conflict', 'none']);
            $table->json('differences')->nullable();
            $table->foreign('observation_id')->references('id')->on('catalog_observations')->cascadeOnDelete();
            $table->foreign('variant_id')->references('id')->on('catalog_variants')->nullOnDelete();
            $table->index(['variant_id']);
            $table->index('confidence');
        });

        Schema::create('catalog_decisions', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->enum('type', ['same', 'different', 'ignore', 'override', 'merge']);
            $table->json('target');
            $table->uuid('actor_id')->nullable();
            $table->timestamp('reverted_at')->nullable();
            $table->timestamps();
            $table->index('type');
        });

        Schema::create('catalog_field_values', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->string('owner_type', 20);
            $table->uuid('owner_id');
            $table->string('field', 50);
            $table->text('value')->nullable();
            $table->enum('source', ['You', 'NAFDAC', 'Suggestions', 'Store']);
            $table->text('source_ref')->nullable();
            $table->index(['owner_type', 'owner_id', 'field']);
        });

        Schema::create('catalog_imports', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->string('source', 50);
            $table->string('status', 20);
            $table->timestamp('reverted_at')->nullable();
            $table->timestamps();
        });

        Schema::create('catalog_import_rows', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('import_id')->constrained('catalog_imports')->cascadeOnDelete();
            $table->string('owner_type', 20);
            $table->uuid('owner_id');
            $table->enum('action', ['created', 'updated']);
            $table->json('before')->nullable();
            $table->index('import_id');
            $table->index(['owner_type', 'owner_id']);
        });

        Schema::create('catalog_refresh_state', function (Blueprint $table) {
            $table->uuid('store_id')->primary();
            $table->timestamp('watermark_at')->nullable();
            $table->timestamp('last_reconciled_at')->nullable();
        });
    }

    public function down(): void
    {
        foreach (['refresh_state', 'import_rows', 'imports', 'field_values', 'decisions', 'matches', 'observations', 'variants', 'products'] as $name) {
            Schema::dropIfExists('catalog_'.$name);
        }
    }
};
