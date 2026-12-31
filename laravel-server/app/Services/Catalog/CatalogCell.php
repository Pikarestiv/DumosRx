<?php

namespace App\Services\Catalog;

final class CatalogCell
{
    public static function safe(mixed $value): mixed
    {
        return is_string($value) && preg_match('/^[\s\x{FEFF}]*[=+\-@\t\r]/u', $value) !== 0 ? "'".$value : $value;
    }
}
