<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('catalog_audit_logs', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->char('actor_id', 36)->nullable();
            $table->string('action', 40);
            $table->string('subject_type', 40)->nullable();
            $table->char('subject_id', 36)->nullable();
            $table->char('batch_id', 36)->nullable();
            $table->json('properties')->nullable();
            $table->timestamp('created_at')->nullable();
            $table->index('created_at');
            $table->index('batch_id');
            $table->index('actor_id');
            $table->index('action');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('catalog_audit_logs');
    }
};
