<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (Schema::hasIndex('sales', ['store_id', 'transaction_date'])) {
            return;
        }

        Schema::table('sales', function (Blueprint $table) {
            $table->index(['store_id', 'transaction_date']);
        });
    }

    public function down(): void
    {
        if (! Schema::hasIndex('sales', ['store_id', 'transaction_date'])) {
            return;
        }

        Schema::table('sales', function (Blueprint $table) {
            $table->dropIndex(['store_id', 'transaction_date']);
        });
    }
};
