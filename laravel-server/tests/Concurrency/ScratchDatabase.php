<?php

namespace Tests\Concurrency;

use Illuminate\Support\Facades\DB;
use PDO;
use RuntimeException;

final class ScratchDatabase
{
    public const NAME = 'dumosrx_concurrency_test';

    public const CONNECTION = 'concurrency';

    private static ?array $server = null;

    public static function use(): void
    {
        config([
            'database.connections.'.self::CONNECTION => array_merge(config('database.connections.mysql'), ['url' => null, 'database' => self::NAME]),
            'database.default' => self::CONNECTION,
        ]);
        DB::purge(self::CONNECTION);
        self::assertSelected();
    }

    public static function assertSelected(): void
    {
        $selected = DB::connection(self::CONNECTION)->selectOne('SELECT DATABASE() AS db')->db;
        if ($selected !== self::NAME || DB::getDefaultConnection() !== self::CONNECTION) {
            throw new RuntimeException("Refusing to run: the connection points at '{$selected}', not ".self::NAME.'.');
        }
    }

    public static function create(): void
    {
        self::drop();
        self::server()->exec('CREATE DATABASE `'.self::NAME.'` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
    }

    public static function drop(): void
    {
        self::server()->exec('DROP DATABASE IF EXISTS `'.self::NAME.'`');
    }

    private static function server(): PDO
    {
        $mysql = self::$server ??= config('database.connections.mysql');

        return new PDO("mysql:host={$mysql['host']};port={$mysql['port']}", $mysql['username'], $mysql['password'], [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
    }
}
