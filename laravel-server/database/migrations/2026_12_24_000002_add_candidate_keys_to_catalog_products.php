<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('catalog_products', function (Blueprint $table) {
            $table->string('name_key', 100)->default('');
            $table->string('strength_key', 100)->default('');
            $table->index(['name_key', 'strength_key']);
        });
    }

    public function down(): void
    {
        Schema::table('catalog_products', function (Blueprint $table) {
            $table->dropIndex(['name_key', 'strength_key']);
            $table->dropColumn(['name_key', 'strength_key']);
        });
    }
};
