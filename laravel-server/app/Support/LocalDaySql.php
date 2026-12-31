<?php

namespace App\Support;

use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

final class LocalDaySql
{
    public static function date(string $timezone, string $column = 'created_at'): string
    {
        $offset = (int) Carbon::now($timezone)->getOffset();

        if ($offset === 0) {
            return "DATE({$column})";
        }

        return match (DB::connection()->getDriverName()) {
            'sqlite' => "DATE({$column}, '{$offset} seconds')",
            'mysql', 'mariadb' => "DATE({$column} + INTERVAL {$offset} SECOND)",
            'pgsql' => "DATE({$column} + INTERVAL '{$offset} seconds')",
            default => "DATE({$column})",
        };
    }
}
