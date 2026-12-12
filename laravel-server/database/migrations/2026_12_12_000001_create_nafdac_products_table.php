<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('nafdac_products', function (Blueprint $table) {
            $table->unsignedBigInteger('greenbook_product_id')->primary();
            $table->string('product_name');
            $table->string('normalized_name')->index();
            $table->string('registration_number');
            $table->string('normalized_nrn', 64)->index();
            $table->string('category', 80)->nullable()->index();
            $table->string('active_ingredients')->nullable();
            $table->string('strength', 120)->nullable();
            $table->string('dosage_form', 120)->nullable();
            $table->string('route', 80)->nullable();
            $table->string('pack_size', 160)->nullable();
            $table->string('manufacturer_name')->nullable();
            $table->string('applicant_name')->nullable();
            $table->string('marketing_category', 120)->nullable();
            $table->string('atc_code', 32)->nullable();
            $table->string('status', 64)->nullable();
            $table->unsignedInteger('catalog_version')->default(1)->index();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('nafdac_products');
    }
};
