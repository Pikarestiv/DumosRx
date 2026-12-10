<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('products', function (Blueprint $table) {
            $table->boolean('track_stock')->nullable()->after('show_online');
            $table->boolean('is_available')->nullable()->after('track_stock');
            $table->string('variant_group', 100)->nullable()->after('is_available');
            $table->boolean('is_addon')->nullable()->after('variant_group');
            $table->index(['store_id', 'variant_group']);
        });

        Schema::table('sale_items', function (Blueprint $table) {
            $table->string('product_name', 255)->nullable()->after('product_id');
        });
    }

    public function down(): void
    {
        Schema::table('sale_items', function (Blueprint $table) {
            $table->dropColumn('product_name');
        });

        Schema::table('products', function (Blueprint $table) {
            $table->dropIndex(['store_id', 'variant_group']);
            $table->dropColumn(['track_stock', 'is_available', 'variant_group', 'is_addon']);
        });
    }
};
