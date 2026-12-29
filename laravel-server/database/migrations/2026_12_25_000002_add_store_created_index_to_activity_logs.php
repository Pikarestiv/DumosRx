<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (Schema::hasIndex('activity_logs', ['store_id', 'created_at'])) {
            return;
        }

        Schema::table('activity_logs', function (Blueprint $table) {
            $table->index(['store_id', 'created_at']);
        });
    }

    public function down(): void
    {
        if (! Schema::hasIndex('activity_logs', ['store_id', 'created_at'])) {
            return;
        }

        Schema::table('activity_logs', function (Blueprint $table) {
            $table->dropIndex(['store_id', 'created_at']);
        });
    }
};
