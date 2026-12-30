<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasTable('activity_logs')) {
            return;
        }

        $cleared = array_fill_keys(array_filter(['properties', 'details'], fn ($column) => Schema::hasColumn('activity_logs', $column)), null);

        DB::table('activity_logs')
            ->where('action', 'ADMIN_DEMO_SLUG_CHANGED')
            ->select(['id', 'description'])
            ->chunkById(200, function ($rows) use ($cleared) {
                foreach ($rows as $row) {
                    DB::table('activity_logs')->where('id', $row->id)->update([
                        'description' => $row->description === null ? null : preg_replace('# to /start/\S*$#', '', $row->description),
                        ...$cleared,
                    ]);
                }
            });
    }

    public function down(): void {}
};
