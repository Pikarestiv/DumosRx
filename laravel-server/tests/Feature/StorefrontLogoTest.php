<?php

namespace Tests\Feature;

use App\Models\Store;
use App\Models\Storefront;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\Concerns\BuildsStorefrontPlans;
use Tests\TestCase;

/** A-456: the store logo served as a real image, so tabs and link-preview crawlers can fetch it. */
class StorefrontLogoTest extends TestCase
{
    use BuildsStorefrontPlans;
    use RefreshDatabase;

    private const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAEElEQVR4nGP4z8AARwzEcQCukw/x0F8jngAAAABJRU5ErkJggg==';

    private const GIF = 'R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';

    private const WEBP = 'UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoBAAEAAUAmJaQAA3AA/v02aAA=';

    private User $owner;

    private Store $store;

    protected function setUp(): void
    {
        parent::setUp();
        $this->grantStoreUrlToEveryPlan();
        $this->grantEveryStorefrontEntitlementToEveryPlan();
        [$this->owner, $this->store] = $this->storefrontOwner('divamax', 'pro', ['logo_url' => 'data:image/png;base64,'.self::PNG]);
        $this->storefrontRow($this->owner, $this->store);
    }

    private function logo(?string $value): void
    {
        $this->store->update(['logo_url' => $value]);
    }

    public function test_the_logo_is_served_as_a_cacheable_png_with_an_etag(): void
    {
        $response = $this->get('/api/v1/storefront/divamax/logo');

        $response->assertOk();
        $this->assertSame('image/png', $response->headers->get('Content-Type'));
        $this->assertSame(base64_decode(self::PNG), $response->getContent());
        $this->assertStringContainsString('public', $response->headers->get('Cache-Control'));
        $this->assertStringContainsString('max-age=86400', $response->headers->get('Cache-Control'));
        $this->assertSame('nosniff', $response->headers->get('X-Content-Type-Options'));
        $etag = $response->headers->get('ETag');
        $this->assertNotEmpty($etag);

        $this->get('/api/v1/storefront/divamax/logo', ['If-None-Match' => $etag])->assertStatus(304);
    }

    public function test_gif_and_webp_logos_are_served_with_their_own_type(): void
    {
        foreach (['image/gif' => self::GIF, 'image/webp' => self::WEBP] as $type => $data) {
            $this->logo("data:{$type};base64,{$data}");

            $response = $this->get('/api/v1/storefront/divamax/logo')->assertOk();
            $this->assertSame($type, $response->headers->get('Content-Type'));
        }
    }

    public function test_the_storefront_profile_logo_wins_over_the_branch_logo_like_the_header(): void
    {
        Storefront::where('slug', 'divamax')->update(['logo_url' => 'data:image/gif;base64,'.self::GIF]);

        $this->assertSame('image/gif', $this->get('/api/v1/storefront/divamax/logo')->headers->get('Content-Type'));
    }

    public function test_a_store_without_a_logo_or_with_an_https_logo_has_no_logo_to_serve(): void
    {
        foreach ([null, '', 'https://cdn.example.test/logo.png'] as $value) {
            $this->logo($value);
            $this->get('/api/v1/storefront/divamax/logo')->assertNotFound();
        }
    }

    public function test_svg_non_image_mislabelled_and_oversized_logos_are_never_served(): void
    {
        $refused = [
            'svg' => 'data:image/svg+xml;base64,'.base64_encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'),
            'html' => 'data:text/html;base64,'.base64_encode('<script>alert(1)</script>'),
            'html labelled png' => 'data:image/png;base64,'.base64_encode('<html><script>alert(1)</script></html>'),
            'gif labelled png' => 'data:image/png;base64,'.self::GIF,
            'not base64' => 'data:image/png,'.self::PNG,
            'oversized' => 'data:image/png;base64,'.self::PNG.str_repeat('A', 1024 * 1024),
        ];

        foreach ($refused as $case => $value) {
            $this->logo($value);
            $this->assertSame(404, $this->get('/api/v1/storefront/divamax/logo')->status(), "{$case} was served");
        }
    }

    public function test_an_unpublished_or_unknown_store_has_no_logo(): void
    {
        $this->store->update(['online_store_enabled' => false]);
        $this->get('/api/v1/storefront/divamax/logo')->assertNotFound();

        $this->get('/api/v1/storefront/nobody/logo')->assertNotFound();
    }

    public function test_the_storefront_payload_carries_an_absolute_versioned_logo_image_url_only_when_one_is_served(): void
    {
        $url = $this->getJson('/api/v1/storefront/divamax')->assertOk()->json('storefront.logo_image_url');
        $this->assertMatchesRegularExpression('#^'.preg_quote(url('/api/v1/storefront/divamax/logo'), '#').'\?v=[0-9a-f]{12}$#', $url);
        $this->get($url)->assertOk();

        $this->logo('data:image/gif;base64,'.self::GIF);
        $this->assertNotSame($url, $this->getJson('/api/v1/storefront/divamax')->json('storefront.logo_image_url'));

        $this->logo('data:image/svg+xml;base64,'.base64_encode('<svg/>'));
        $this->assertNull($this->getJson('/api/v1/storefront/divamax')->json('storefront.logo_image_url'));
    }

    public function test_multi_branch_storefront_falls_back_to_branch_logo_with_branch_query_param(): void
    {
        $this->logo(null);
        $branch = Store::create([
            'user_id' => $this->owner->id,
            'name' => 'Divamax Lekki',
            'store_slug' => 'divamax-lekki',
            'brand_slug' => 'divamax',
            'device_id' => 'DEV-LEKKI',
            'status' => 'Active',
            'online_store_enabled' => true,
            'logo_url' => 'data:image/gif;base64,'.self::GIF,
        ]);
        Storefront::where('slug', 'divamax')->update(['logo_url' => null]);

        $url = $this->getJson("/api/v1/storefront/divamax?branch={$branch->id}")
            ->assertOk()
            ->json('storefront.logo_image_url');

        $this->assertNotNull($url);
        $this->assertStringContainsString("branch={$branch->id}", $url);

        $imageRes = $this->get($url)->assertOk();
        $this->assertSame('image/gif', $imageRes->headers->get('Content-Type'));
    }
}
