<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('catalog_observations', function (Blueprint $table) {
            $table->decimal('selling_price', 14, 2)->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('catalog_observations', function (Blueprint $table) {
            $table->dropColumn('selling_price');
        });
    }
};
