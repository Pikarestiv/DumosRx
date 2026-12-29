<?php

namespace Tests\Feature\Admin;

use App\Models\ActivityLog;
use App\Models\Store;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\Attributes\Test;
use Tests\TestCase;

class AdminStorePurgeConfirmationTest extends TestCase
{
    use RefreshDatabase;

    private User $superAdmin;

    private Store $store;

    protected function setUp(): void
    {
        parent::setUp();

        $this->superAdmin = User::create([
            'first_name' => 'Super', 'last_name' => 'Admin',
            'email' => 'super@dumosrx.com', 'password' => bcrypt('password'),
            'role' => 'super_admin',
        ]);
        $owner = User::create([
            'first_name' => 'Ifeanyi', 'last_name' => 'Zobia',
            'email' => 'zobia@example.com', 'password' => bcrypt('password'),
            'role' => 'store_owner',
        ]);
        $this->store = Store::create([
            'user_id' => $owner->id,
            'name' => 'Zobia Pharmacy',
            'device_id' => 'DRX-ZOBIA-1',
            'status' => 'Active',
        ]);

        $this->withoutMiddleware([
            \App\Http\Middleware\CheckAccountStatus::class,
            \App\Http\Middleware\EnsureEmailIsVerified::class,
            \Illuminate\Routing\Middleware\ThrottleRequests::class,
        ]);
    }

    /** @return array<string, array{string}> */
    public static function storeNameForms(): array
    {
        return [
            'exact' => ['Zobia Pharmacy'],
            'lower case' => ['zobia pharmacy'],
            'upper case with spaces around' => ['  ZOBIA PHARMACY '],
        ];
    }

    #[Test]
    #[DataProvider('storeNameForms')]
    public function the_store_name_in_any_case_confirms_the_purge(string $typed)
    {
        $this->purge($typed)->assertOk();

        $this->assertDatabaseMissing('stores', ['id' => $this->store->id]);
    }

    #[Test]
    public function the_legacy_phrase_still_confirms_for_one_release()
    {
        $this->purge('DumosRx')->assertOk();

        $this->assertDatabaseMissing('stores', ['id' => $this->store->id]);
    }

    /** @return array<string, array{string}> */
    public static function wrongForms(): array
    {
        return [
            'another name' => ['Kamsi Mart'],
            'part of the name' => ['Zobia'],
            'legacy phrase in the wrong case' => ['dumosrx'],
            'blank' => ['   '],
        ];
    }

    #[Test]
    #[DataProvider('wrongForms')]
    public function anything_else_is_refused_and_deletes_nothing(string $typed)
    {
        $this->purge($typed)->assertStatus(422)->assertJsonValidationErrors('confirmation');

        $this->assertDatabaseHas('stores', ['id' => $this->store->id]);
        $this->assertSame(0, ActivityLog::where('action', 'STORE_PURGED')->count());
    }

    #[Test]
    public function a_wrong_confirmation_for_an_unknown_store_still_404s()
    {
        $this->actingAs($this->superAdmin)
            ->deleteJson('/api/v1/admin/stores/no-such-store/purge', ['confirmation' => 'anything'])
            ->assertNotFound();
    }

    #[Test]
    public function the_audit_row_names_the_actor_the_counts_and_which_confirmation_was_used()
    {
        $this->purge('zobia pharmacy')->assertOk();
        $byName = ActivityLog::where('action', 'STORE_PURGED')->sole();

        $this->assertSame($this->superAdmin->id, $byName->user_id);
        $this->assertSame('store_name', $byName->properties['confirmation']);
        $this->assertSame(1, $byName->properties['rows_removed']['stores']);
        $this->assertSame(1, $byName->properties['rows_removed']['users']);

        $otherOwner = User::create([
            'first_name' => 'Kamsi', 'last_name' => 'Okafor',
            'email' => 'kamsi@example.com', 'password' => bcrypt('password'),
            'role' => 'store_owner',
        ]);
        $second = Store::create(['user_id' => $otherOwner->id, 'name' => 'Kamsi Mart', 'device_id' => 'DRX-KAMSI', 'status' => 'Active']);
        $this->actingAs($this->superAdmin)
            ->deleteJson('/api/v1/admin/stores/'.$second->id.'/purge', ['confirmation' => 'DumosRx'])
            ->assertOk();

        $legacy = ActivityLog::where('action', 'STORE_PURGED')->where('description', 'like', '%Kamsi Mart%')->sole();
        $this->assertSame('legacy_phrase', $legacy->properties['confirmation']);
    }

    private function purge(string $typed)
    {
        return $this->actingAs($this->superAdmin)
            ->deleteJson('/api/v1/admin/stores/'.$this->store->id.'/purge', ['confirmation' => $typed]);
    }
}
