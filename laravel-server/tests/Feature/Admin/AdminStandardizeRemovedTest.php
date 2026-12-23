<?php

namespace Tests\Feature\Admin;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class AdminStandardizeRemovedTest extends TestCase
{
    use RefreshDatabase;

    public function test_standardize_route_is_gone(): void
    {
        $superAdmin = User::create([
            'first_name' => 'Super',
            'last_name' => 'Admin',
            'email' => 'super@dumosrx.com',
            'password' => bcrypt('password'),
            'role' => 'super_admin',
        ]);
        Sanctum::actingAs($superAdmin);

        $this->postJson('/api/v1/admin/products/standardize')->assertNotFound();
    }
}
