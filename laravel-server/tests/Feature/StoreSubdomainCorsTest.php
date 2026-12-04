<?php

namespace Tests\Feature;

use Tests\TestCase;

class StoreSubdomainCorsTest extends TestCase
{
    private function preflight(string $origin)
    {
        return $this->call('OPTIONS', '/api/v1/storefront-slugs', [], [], [], [
            'HTTP_ORIGIN' => $origin,
            'HTTP_ACCESS_CONTROL_REQUEST_METHOD' => 'GET',
        ]);
    }

    public function test_a_store_subdomain_preflight_is_allowed_with_credentials(): void
    {
        $response = $this->preflight('https://koscent.dumosrx.com');

        $response->assertHeader('Access-Control-Allow-Origin', 'https://koscent.dumosrx.com');
        $response->assertHeader('Access-Control-Allow-Credentials', 'true');
    }

    public function test_a_store_subdomain_get_echoes_the_origin(): void
    {
        $response = $this->getJson('/api/v1/storefront-slugs', ['Origin' => 'https://koscent.dumosrx.com']);

        $response->assertHeader('Access-Control-Allow-Origin', 'https://koscent.dumosrx.com');
        $response->assertHeader('Access-Control-Allow-Credentials', 'true');
    }

    public function test_the_existing_explicit_origins_still_work(): void
    {
        $this->preflight('https://dumosrx.com')->assertHeader('Access-Control-Allow-Origin', 'https://dumosrx.com');
    }

    public function test_lookalike_insecure_and_foreign_origins_are_refused(): void
    {
        foreach ([
            'https://evil.com',
            'https://koscent.dumosrx.com.evil.com',
            'http://koscent.dumosrx.com',
            'https://evil-dumosrx.com',
            'https://koscent.dumosrx.com:8443',
            'https://a.b.dumosrx.com',
        ] as $origin) {
            $allowed = $this->preflight($origin)->headers->get('Access-Control-Allow-Origin');

            $this->assertNotSame($origin, $allowed, "{$origin} must not be allowed");
            $this->assertNotSame('*', $allowed);
        }
    }
}
