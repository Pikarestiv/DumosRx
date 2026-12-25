<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * 'scheduled' marks a subscription an admin queued to start when the current
 * plan ends (DEC-032). subscriptions is server-only, never in the client's
 * local SQLite schema. SQLite enforces an enum as a CHECK constraint, so the
 * test database gets a plain string column instead.
 */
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
