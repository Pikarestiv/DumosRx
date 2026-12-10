<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('product_addons', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('store_id')->nullable()->index();
            $table->uuid('parent_product_id')->index();
            $table->uuid('addon_product_id')->index();
            $table->decimal('price_override', 10, 2)->nullable();
            $table->integer('sort_order')->default(0);
            $table->timestamps();
            $table->softDeletes();
            $table->integer('_version')->default(1);
            $table->boolean('_synced')->default(false);
            $table->timestamp('_synced_at')->nullable();
            $table->boolean('_deleted')->default(false);
            $table->unique(['parent_product_id', 'addon_product_id']);
        });

        Schema::table('sale_items', function (Blueprint $table) {
            $table->uuid('parent_line_id')->nullable()->after('product_id')->index();
        });

        Schema::table('online_order_items', function (Blueprint $table) {
            $table->uuid('parent_line_id')->nullable()->after('service_id')->index();
        });

        Schema::table('return_items', function (Blueprint $table) {
            $table->uuid('sale_item_id')->nullable()->after('return_id')->index();
        });
    }

    public function down(): void
    {
        Schema::table('return_items', function (Blueprint $table) {
            $table->dropIndex(['sale_item_id']);
            $table->dropColumn('sale_item_id');
        });

        Schema::table('online_order_items', function (Blueprint $table) {
            $table->dropIndex(['parent_line_id']);
            $table->dropColumn('parent_line_id');
        });

        Schema::table('sale_items', function (Blueprint $table) {
            $table->dropIndex(['parent_line_id']);
            $table->dropColumn('parent_line_id');
        });

        Schema::dropIfExists('product_addons');
    }
};
