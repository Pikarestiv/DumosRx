<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('subscription_reminders', function (Blueprint $table) {
            $table->id();
            $table->foreignUuid('subscription_id')->constrained()->cascadeOnDelete();
            $table->smallInteger('milestone');
            $table->dateTime('end_date');
            $table->timestamp('sent_at')->nullable();

            $table->unique(['subscription_id', 'milestone', 'end_date']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('subscription_reminders');
    }
};
