<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('referral_credit_transactions', function (Blueprint $table) {
            $table->uuid('subscription_id')->nullable()->unique()->after('referred_user_id');
        });
    }

    public function down(): void
    {
        Schema::table('referral_credit_transactions', function (Blueprint $table) {
            $table->dropUnique(['subscription_id']);
            $table->dropColumn('subscription_id');
        });
    }
};
