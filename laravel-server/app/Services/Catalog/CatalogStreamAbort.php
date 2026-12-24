<?php

namespace App\Services\Catalog;

class CatalogStreamAbort
{
    private const POOLED_SAPIS = ['fpm-fcgi', 'cgi-fcgi', 'litespeed'];

    private const SIGKILL = 9;

    public function abort(): void
    {
        if (in_array(PHP_SAPI, self::POOLED_SAPIS, true) && function_exists('posix_kill') && function_exists('posix_getpid')) {
            posix_kill(posix_getpid(), self::SIGKILL);
        }
    }
}
