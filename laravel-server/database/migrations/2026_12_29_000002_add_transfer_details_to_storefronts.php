<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('storefronts', function (Blueprint $table) {
            $table->string('transfer_bank_name', 100)->nullable()->after('payment_instructions');
            $table->string('transfer_account_number', 34)->nullable()->after('transfer_bank_name');
            $table->string('transfer_account_name', 120)->nullable()->after('transfer_account_number');
            $table->text('transfer_note')->nullable()->after('transfer_account_name');
        });
    }

    public function down(): void
    {
        Schema::table('storefronts', function (Blueprint $table) {
            $table->dropColumn(['transfer_bank_name', 'transfer_account_number', 'transfer_account_name', 'transfer_note']);
        });
    }
};
