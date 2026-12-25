<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('sync_failures', function (Blueprint $table) {
            $table->string('device_id', 255)->nullable();
            $table->string('app_version', 32)->nullable();
            $table->index(['store_id', 'reason', 'created_at']);
            $table->index(['store_id', 'record_id']);
        });
    }

    public function down(): void
    {
        Schema::table('sync_failures', function (Blueprint $table) {
            $table->dropIndex(['store_id', 'record_id']);
            $table->dropIndex(['store_id', 'reason', 'created_at']);
            $table->dropColumn(['device_id', 'app_version']);
        });
    }
};
