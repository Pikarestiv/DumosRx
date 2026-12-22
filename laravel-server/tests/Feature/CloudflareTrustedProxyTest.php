<?php

namespace Tests\Feature;

use Illuminate\Http\Request;
use Illuminate\Support\Facades\Route;
use Tests\TestCase;

class CloudflareTrustedProxyTest extends TestCase
{
    private const CLOUDFLARE_V4 = '173.245.48.10';

    private const CLOUDFLARE_V6 = '2606:4700::6810:84e5';

    private const NOT_CLOUDFLARE = '198.51.100.20';

    protected function setUp(): void
    {
        parent::setUp();

        Route::middleware('throttle:sync')->get('/_test/client-ip', fn (Request $request) => response()->json([
            'ip' => $request->ip(),
            'secure' => $request->isSecure(),
        ]));
    }

    private function fromPeer(string $remoteAddr, array $headers = [])
    {
        return $this->withServerVariables(['REMOTE_ADDR' => $remoteAddr])
            ->withHeaders($headers)
            ->getJson('http://localhost/_test/client-ip');
    }

    public function test_a_cloudflare_ipv4_peer_resolves_to_the_forwarded_client_ip(): void
    {
        $this->fromPeer(self::CLOUDFLARE_V4, ['X-Forwarded-For' => '203.0.113.7'])
            ->assertOk()
            ->assertJsonPath('ip', '203.0.113.7');
    }

    public function test_a_cloudflare_ipv6_peer_resolves_to_the_forwarded_client_ip(): void
    {
        $this->fromPeer(self::CLOUDFLARE_V6, ['X-Forwarded-For' => '203.0.113.8'])
            ->assertOk()
            ->assertJsonPath('ip', '203.0.113.8');
    }

    public function test_a_client_forged_hop_before_cloudflare_is_ignored(): void
    {
        $this->fromPeer(self::CLOUDFLARE_V4, ['X-Forwarded-For' => '10.9.9.9, 203.0.113.7'])
            ->assertOk()
            ->assertJsonPath('ip', '203.0.113.7');
    }

    public function test_a_cloudflare_peer_forwarding_https_marks_the_request_secure(): void
    {
        $this->fromPeer(self::CLOUDFLARE_V4, ['X-Forwarded-For' => '203.0.113.7', 'X-Forwarded-Proto' => 'https'])
            ->assertOk()
            ->assertJsonPath('secure', true);
    }

    public function test_a_non_cloudflare_peer_with_a_forged_forwarded_for_keeps_its_own_ip(): void
    {
        $this->fromPeer(self::NOT_CLOUDFLARE, ['X-Forwarded-For' => '203.0.113.7', 'X-Forwarded-Proto' => 'https'])
            ->assertOk()
            ->assertJsonPath('ip', self::NOT_CLOUDFLARE)
            ->assertJsonPath('secure', false);
    }

    public function test_a_non_cloudflare_peer_without_forwarding_headers_keeps_its_own_ip(): void
    {
        $this->fromPeer(self::NOT_CLOUDFLARE)
            ->assertOk()
            ->assertJsonPath('ip', self::NOT_CLOUDFLARE);
    }

    public function test_two_clients_behind_the_same_cloudflare_ip_get_separate_sync_rate_limits(): void
    {
        $this->fromPeer(self::CLOUDFLARE_V4, ['X-Forwarded-For' => '203.0.113.7'])
            ->assertHeader('X-RateLimit-Remaining', '299');
        $this->fromPeer(self::CLOUDFLARE_V4, ['X-Forwarded-For' => '203.0.113.7'])
            ->assertHeader('X-RateLimit-Remaining', '298');

        $this->fromPeer(self::CLOUDFLARE_V4, ['X-Forwarded-For' => '203.0.113.9'])
            ->assertHeader('X-RateLimit-Remaining', '299');
    }

    public function test_a_forged_forwarded_for_from_a_non_cloudflare_peer_cannot_dodge_the_sync_rate_limit(): void
    {
        $this->fromPeer(self::NOT_CLOUDFLARE, ['X-Forwarded-For' => '203.0.113.7'])
            ->assertHeader('X-RateLimit-Remaining', '299');

        $this->fromPeer(self::NOT_CLOUDFLARE, ['X-Forwarded-For' => '203.0.113.9'])
            ->assertHeader('X-RateLimit-Remaining', '298');
    }
}
