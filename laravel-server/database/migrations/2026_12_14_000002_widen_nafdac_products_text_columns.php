<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('nafdac_products', function (Blueprint $table) {
            $table->string('product_name', 255)->change();
            $table->string('normalized_name', 255)->change();
            $table->string('registration_number', 255)->change();
            $table->string('manufacturer_name', 255)->nullable()->change();
            $table->string('applicant_name', 255)->nullable()->change();
        });
    }

    public function down(): void
    {
        Schema::table('nafdac_products', function (Blueprint $table) {
            $table->string('product_name')->change();
            $table->string('normalized_name')->change();
            $table->string('registration_number')->change();
            $table->string('manufacturer_name')->nullable()->change();
            $table->string('applicant_name')->nullable()->change();
        });
    }
};
