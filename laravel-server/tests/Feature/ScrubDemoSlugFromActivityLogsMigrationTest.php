<?php

namespace Tests\Feature;

use App\Models\ActivityLog;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

class ScrubDemoSlugFromActivityLogsMigrationTest extends TestCase
{
    use RefreshDatabase;

    private function runMigration(): void
    {
        (require database_path('migrations/2026_12_30_000001_scrub_demo_slug_from_activity_logs.php'))->up();
    }

    public function test_it_drops_the_slug_from_slug_change_rows_and_leaves_every_other_row_alone(): void
    {
        $admin = User::create([
            'first_name' => 'A', 'last_name' => 'D', 'email' => 'scrub@dumosrx.com',
            'password' => bcrypt('password'), 'role' => 'platform_admin',
        ]);
        $log = fn (string $action, string $description, ?array $properties = null) => ActivityLog::create([
            'user_id' => $admin->id, 'action' => $action, 'description' => $description,
            'properties' => $properties, 'details' => $properties ? json_encode($properties) : null,
        ]);
        $set = $log('ADMIN_DEMO_SLUG_CHANGED', 'Admin set the memorable demo link for Ada to /start/ada-demo', ['slug' => 'ada-demo']);
        $cleared = $log('ADMIN_DEMO_SLUG_CHANGED', 'Admin cleared the memorable demo link for Ada');
        $other = $log('ADMIN_DEMO_LINK_ISSUED', 'Note: moved to /start/keep-me', ['slug' => 'keep-me']);
        DB::table('activity_logs')->update(['updated_at' => '2026-12-01 10:00:00']);

        $this->runMigration();
        $this->runMigration();

        $this->assertSame('Admin set the memorable demo link for Ada', $set->fresh()->description);
        $this->assertNull($set->fresh()->properties);
        $this->assertNull($set->fresh()->details);
        $this->assertSame('2026-12-01 10:00:00', $set->fresh()->updated_at->format('Y-m-d H:i:s'));
        $this->assertSame('Admin cleared the memorable demo link for Ada', $cleared->fresh()->description);
        $this->assertSame('Note: moved to /start/keep-me', $other->fresh()->description);
        $this->assertSame(['slug' => 'keep-me'], $other->fresh()->properties);
        $this->assertStringNotContainsString('ada-demo', DB::table('activity_logs')->get()->toJson());
    }
}
