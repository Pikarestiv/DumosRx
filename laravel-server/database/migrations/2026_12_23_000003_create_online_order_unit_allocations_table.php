<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('online_order_unit_allocations', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('online_order_id');
            $table->uuid('online_order_item_id');
            $table->uuid('inventory_unit_id')->index();
            $table->uuid('claim_token');
            $table->string('picked_by', 10)->nullable();
            $table->timestamps();
            $table->unique(['online_order_id', 'inventory_unit_id'], 'ooua_order_unit_unique');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('online_order_unit_allocations');
    }
};
