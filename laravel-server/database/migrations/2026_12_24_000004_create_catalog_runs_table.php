<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('catalog_runs', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->string('action', 32);
            $table->string('status', 16);
            $table->string('active_action', 32)->nullable()->unique();
            $table->json('cursor')->nullable();
            $table->unsignedBigInteger('processed')->default(0);
            $table->unsignedBigInteger('total')->nullable();
            $table->json('summary')->nullable();
            $table->string('error_code', 64)->nullable();
            $table->char('requested_by', 36);
            $table->timestamp('started_at')->nullable();
            $table->timestamp('heartbeat_at')->nullable();
            $table->timestamp('finished_at')->nullable();
            $table->timestamps();
            $table->index(['action', 'status']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('catalog_runs');
    }
};
