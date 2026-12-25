<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (DB::getDriverName() === 'sqlite') {
            Schema::table('subscriptions', function (Blueprint $table) {
                $table->string('status')->default('active')->change();
            });

            return;
        }

        DB::statement("ALTER TABLE subscriptions MODIFY status ENUM('active','expired','grace_period','cancelled','scheduled') NOT NULL DEFAULT 'active'");
    }

    public function down(): void
    {
        if (DB::getDriverName() === 'sqlite') {
            return;
        }

        DB::statement("UPDATE subscriptions SET status = 'cancelled' WHERE status = 'scheduled'");
        DB::statement("ALTER TABLE subscriptions MODIFY status ENUM('active','expired','grace_period','cancelled') NOT NULL DEFAULT 'active'");
    }
};
