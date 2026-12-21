<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        $indexes = Schema::getIndexes('stock_batches');
        $hasPlainIndex = false;
        $uniqueNames = [];

        foreach ($indexes as $index) {
            if ($index['columns'] === ['product_id', 'batch_number']) {
                if ($index['unique']) {
                    $uniqueNames[] = $index['name'];
                } else {
                    $hasPlainIndex = true;
                }
            }
        }

        if (!$hasPlainIndex) {
            Schema::table('stock_batches', function (Blueprint $table): void {
                $table->index(['product_id', 'batch_number'], 'stock_batches_product_id_batch_number_index');
            });
        }

        foreach ($uniqueNames as $name) {
            Schema::table('stock_batches', function (Blueprint $table) use ($name): void {
                $table->dropUnique($name);
            });
        }
    }

    public function down(): void
    {
        $hasDuplicates = DB::table('stock_batches')
            ->select('product_id', 'batch_number')
            ->groupBy('product_id', 'batch_number')
            ->havingRaw('COUNT(*) > 1')
            ->exists();

        if ($hasDuplicates) {
            throw new RuntimeException('Cannot restore unique(product_id, batch_number) on stock_batches while duplicate rows exist.');
        }

        Schema::table('stock_batches', function (Blueprint $table): void {
            $table->unique(['product_id', 'batch_number'], 'inventories_medicine_id_batch_number_unique');
        });

        $indexes = Schema::getIndexes('stock_batches');
        foreach ($indexes as $index) {
            if ($index['columns'] === ['product_id', 'batch_number'] && !$index['unique']) {
                Schema::table('stock_batches', function (Blueprint $table) use ($index): void {
                    $table->dropIndex($index['name']);
                });
            }
        }
    }
};
