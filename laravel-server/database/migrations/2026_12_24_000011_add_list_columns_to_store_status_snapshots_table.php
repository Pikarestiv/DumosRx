<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('store_status_snapshots', function (Blueprint $table) {
            $table->decimal('sales_30d_amount', 18, 2)->nullable();
            $table->unsignedInteger('products_count')->nullable();
            $table->decimal('stock_at_cost', 18, 2)->nullable();
            $table->string('plan_name', 32)->nullable();
            $table->string('plan_state', 16)->nullable();
            $table->dateTime('plan_ends_at')->nullable();
            $table->boolean('plan_is_trial')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('store_status_snapshots', function (Blueprint $table) {
            $table->dropColumn(['sales_30d_amount', 'products_count', 'stock_at_cost', 'plan_name', 'plan_state', 'plan_ends_at', 'plan_is_trial']);
        });
    }
};
