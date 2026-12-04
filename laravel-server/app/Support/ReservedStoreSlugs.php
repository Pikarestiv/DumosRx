<?php

namespace App\Support;

final class ReservedStoreSlugs
{
    public const ALL = ['api', 'app', 'care', 'dev', 'downloads', 'report', 'www', 'admin', 'mail', 'ftp', 'cpanel', 'webmail'];

    public const MESSAGE = 'That storefront address is reserved for a DumosRx service subdomain. Pick a different one.';

    public static function isReserved(?string $slug): bool
    {
        return $slug !== null && in_array($slug, self::ALL, true);
    }
}
