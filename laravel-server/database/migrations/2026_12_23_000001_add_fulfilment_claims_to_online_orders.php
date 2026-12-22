<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('online_orders', function (Blueprint $table) {
            $table->uuid('claim_token')->nullable();
            $table->timestamp('claimed_at')->nullable();
            $table->timestamp('claim_expires_at')->nullable();
            $table->uuid('claimed_by_user_id')->nullable();
            $table->string('claimed_device_id', 100)->nullable();
            $table->string('claimed_device_label', 191)->nullable();
            $table->uuid('fulfilment_sale_id')->nullable()->index();
            $table->longText('fulfilment_snapshot')->nullable();
            $table->timestamp('fulfilled_at')->nullable();
            $table->uuid('fulfilled_by_user_id')->nullable();
            $table->string('fulfilled_device_id', 100)->nullable();
            $table->string('fulfilled_device_label', 191)->nullable();
            $table->uuid('fulfilled_claim_token')->nullable();
            $table->timestamp('sale_recorded_at')->nullable();
            $table->uuid('recovered_by_user_id')->nullable();
            $table->string('recovered_device_id', 100)->nullable();
            $table->timestamp('recovered_at')->nullable();
            $table->timestamp('orphan_notified_at')->nullable();
            $table->index(['store_id', 'order_status', 'sale_recorded_at'], 'online_orders_store_status_recorded_index');
        });

        Schema::table('notifications', function (Blueprint $table) {
            $table->uuid('store_id')->nullable()->index();
            $table->uuid('online_order_id')->nullable()->index();
        });

        Schema::create('online_order_duplicate_sales', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('online_order_id')->index();
            $table->uuid('store_id')->index();
            $table->uuid('sale_id')->unique();
            $table->string('device_id', 100)->nullable()->index();
            $table->string('device_label', 191)->nullable();
            $table->string('app_version', 32)->nullable();
            $table->json('refused_ids')->nullable();
            $table->timestamp('detected_at');
            $table->timestamp('repaired_at')->nullable();
            $table->uuid('repaired_by_user_id')->nullable();
            $table->string('repaired_device_id', 100)->nullable();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('online_order_duplicate_sales');

        Schema::table('notifications', function (Blueprint $table) {
            $table->dropIndex(['store_id']);
            $table->dropIndex(['online_order_id']);
            $table->dropColumn(['store_id', 'online_order_id']);
        });

        Schema::table('online_orders', function (Blueprint $table) {
            $table->dropIndex('online_orders_store_status_recorded_index');
            $table->dropIndex(['fulfilment_sale_id']);
            $table->dropColumn([
                'claim_token', 'claimed_at', 'claim_expires_at', 'claimed_by_user_id', 'claimed_device_id',
                'claimed_device_label', 'fulfilment_sale_id', 'fulfilment_snapshot', 'fulfilled_at',
                'fulfilled_by_user_id', 'fulfilled_device_id', 'fulfilled_device_label', 'fulfilled_claim_token',
                'sale_recorded_at', 'recovered_by_user_id', 'recovered_device_id', 'recovered_at', 'orphan_notified_at',
            ]);
        });
    }
};
