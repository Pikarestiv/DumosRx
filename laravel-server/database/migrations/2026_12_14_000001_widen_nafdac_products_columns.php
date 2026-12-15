<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('nafdac_products', function (Blueprint $table) {
            $table->text('active_ingredients')->nullable()->change();
            $table->string('strength', 255)->nullable()->change();
        });
    }

    public function down(): void
    {
        Schema::table('nafdac_products', function (Blueprint $table) {
            $table->string('active_ingredients')->nullable()->change();
            $table->string('strength', 120)->nullable()->change();
        });
    }
};
