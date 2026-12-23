<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('inventory_units', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('store_id')->nullable()->constrained()->nullOnDelete();
            $table->uuid('product_id');
            $table->uuid('stock_batch_id')->nullable();
            $table->string('imei_1', 32)->nullable();
            $table->string('imei_2', 32)->nullable();
            $table->string('serial_number', 100)->nullable();
            $table->uuid('source_unit_id')->nullable();
            $table->string('registered_via', 20)->nullable();
            $table->string('registered_reference_id', 100)->nullable();
            $table->uuid('registered_by')->nullable();
            $table->text('notes')->nullable();
            $table->string('identity_status', 20)->nullable();
            $table->uuid('identity_conflict_id')->nullable();
            $table->timestamps();
            $table->softDeletes();
            $table->integer('_version')->default(1);
            $table->boolean('_synced')->default(0);
            $table->timestamp('_synced_at')->nullable();
            $table->boolean('_deleted')->default(0);
            $table->index(['store_id', 'product_id']);
            $table->index(['store_id', 'stock_batch_id']);
            $table->index(['store_id', 'imei_1']);
            $table->index(['store_id', 'imei_2']);
            $table->index(['store_id', 'serial_number']);
            $table->index('source_unit_id');
            $table->index(['store_id', 'updated_at']);
        });

        Schema::create('inventory_unit_identifiers', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('owner_user_id');
            $table->string('kind', 10);
            $table->string('value', 100);
            $table->uuid('holder_unit_id')->nullable();
            $table->timestamps();
            $table->unique(['owner_user_id', 'kind', 'value']);
        });

        Schema::create('inventory_unit_conflicts', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('owner_user_id')->index();
            $table->string('type', 20);
            $table->string('kind', 10)->nullable();
            $table->string('value', 100)->nullable();
            $table->uuid('holder_unit_id')->nullable()->index();
            $table->uuid('conflicting_unit_id')->nullable()->index();
            $table->json('sale_ids')->nullable();
            $table->timestamp('detected_at');
            $table->timestamp('resolved_at')->nullable();
            $table->uuid('resolved_by_user_id')->nullable();
            $table->string('resolved_device_id', 100)->nullable();
            $table->string('resolved_device_label', 191)->nullable();
            $table->string('resolution', 30)->nullable();
            $table->text('note')->nullable();
            $table->json('override_snapshot')->nullable();
            $table->string('open_key', 191)->nullable()->unique();
            $table->timestamps();
        });

        Schema::table('products', function (Blueprint $table) {
            $table->string('unit_tracking', 20)->nullable();
        });

        Schema::table('stock_movements', function (Blueprint $table) {
            $table->uuid('inventory_unit_id')->nullable()->index();
        });

        Schema::table('stores', function (Blueprint $table) {
            $table->string('device_alert_emails', 30)->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('stores', fn (Blueprint $table) => $table->dropColumn('device_alert_emails'));
        Schema::table('stock_movements', function (Blueprint $table) {
            $table->dropIndex(['inventory_unit_id']);
            $table->dropColumn('inventory_unit_id');
        });
        Schema::table('products', fn (Blueprint $table) => $table->dropColumn('unit_tracking'));
        Schema::dropIfExists('inventory_unit_conflicts');
        Schema::dropIfExists('inventory_unit_identifiers');
        Schema::dropIfExists('inventory_units');
    }
};
