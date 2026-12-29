<?php

namespace App\Exceptions;

class CatalogRunRefused extends \RuntimeException
{
    public function __construct(public readonly string $errorCode)
    {
        parent::__construct(match ($errorCode) {
            'refresh_disabled' => 'Catalog refresh, reconcile and rebuild are turned off on this server.',
            default => 'Catalog imports are turned off in production while catalog refresh is off.',
        });
    }
}
