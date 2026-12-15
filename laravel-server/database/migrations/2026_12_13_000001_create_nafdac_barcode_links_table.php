<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('nafdac_barcode_links', function (Blueprint $table) {
            $table->id();
            $table->string('barcode', 64)->index();
            $table->unsignedBigInteger('greenbook_product_id')->index();
            $table->string('normalized_nrn', 64);
            $table->string('store_id', 64)->nullable();
            $table->timestamps();

            $table->unique(['barcode', 'store_id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('nafdac_barcode_links');
    }
};
