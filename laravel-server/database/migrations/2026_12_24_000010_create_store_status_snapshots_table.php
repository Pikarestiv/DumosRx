<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('store_status_snapshots', function (Blueprint $table) {
            $table->uuid('store_id')->primary();
            $table->string('operating_status', 16);
            $table->string('sync_level', 24);
            $table->unsignedTinyInteger('needs_rank');
            $table->unsignedInteger('stuck_changes')->default(0);
            $table->unsignedSmallInteger('attention_devices')->default(0);
            $table->unsignedInteger('sales_30d_count')->default(0);
            $table->timestamp('contact_at')->nullable();
            $table->timestamp('last_sale_at')->nullable();
            $table->timestamp('computed_at');

            $table->foreign('store_id')->references('id')->on('stores')->cascadeOnDelete();
            $table->index(['needs_rank', 'sales_30d_count']);
            $table->index('operating_status');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('store_status_snapshots');
    }
};
