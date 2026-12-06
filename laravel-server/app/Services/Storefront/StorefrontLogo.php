<?php

namespace App\Services\Storefront;

use App\Models\Store;
use App\Models\Storefront;
use App\Services\Web\SyncPayloadMapper;

/** The store logo as a fetchable image (laravel-server/AGENTS.md, "Storefront logo image"). */
class StorefrontLogo
{
    public static function source(Storefront $storefront, Store $branch): ?string
    {
        return $storefront->logo_url ?? $branch->logo_url;
    }

    /** @return array{mime: string, bytes: string}|null */
    public static function decode(?string $logo): ?array
    {
        if ($logo === null || strlen($logo) > SyncPayloadMapper::MAX_LOGO_BYTES
            || ! preg_match('#^data:(image/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/]+={0,2})$#', $logo, $match)) {
            return null;
        }

        $bytes = base64_decode($match[2], true);
        $info = $bytes === false ? false : @getimagesizefromstring($bytes);

        return $info !== false && $info['mime'] === $match[1] ? ['mime' => $match[1], 'bytes' => $bytes] : null;
    }

    public static function url(Storefront $storefront, Store $branch): ?string
    {
        $logo = self::source($storefront, $branch);
        if (! self::decode($logo)) {
            return null;
        }

        $query = '?v='.substr(sha1((string) $logo), 0, 12);
        if ($storefront->logo_url === null && $branch->logo_url !== null && $branch->store_slug !== $storefront->slug) {
            $query .= '&branch='.urlencode((string) $branch->id);
        }

        return url("/api/v1/storefront/{$storefront->slug}/logo").$query;
    }
}
