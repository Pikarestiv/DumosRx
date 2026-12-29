<?php

namespace App\Services\Catalog;

use App\Exceptions\CatalogRunRefused;
use Illuminate\Database\QueryException;
use PDOException;
use ReflectionClass;
use ReflectionProperty;
use Throwable;

final class CatalogSafeReport
{
    public const MESSAGE = 'Catalog operation failed.';

    private const SAFE_MESSAGES = [CatalogRunRefused::class];

    public static function report(Throwable $e): void
    {
        report(self::sanitize($e));
    }

    public static function sanitize(Throwable $e): Throwable
    {
        $previous = $e->getPrevious() === null ? null : self::sanitize($e->getPrevious());
        $safe = (new ReflectionClass($e))->newInstanceWithoutConstructor();
        $base = $e instanceof \Exception ? \Exception::class : \Error::class;
        $set = fn (string $property, mixed $value) => (new ReflectionProperty($base, $property))->setValue($safe, $value);

        $set('message', self::message($e));
        $set('code', $e->getCode());
        $set('file', $e->getFile());
        $set('line', $e->getLine());
        $set('trace', array_map(fn (array $frame) => array_diff_key($frame, ['args' => true]), $e->getTrace()));
        $set('previous', $previous);
        if ($e instanceof PDOException && $safe instanceof PDOException) {
            $safe->errorInfo = [$e->errorInfo[0] ?? null, $e->errorInfo[1] ?? null, null];
        }
        if ($e instanceof QueryException && $safe instanceof QueryException) {
            $safe->connectionName = $e->connectionName;
            (new ReflectionProperty(QueryException::class, 'sql'))->setValue($safe, '');
            (new ReflectionProperty(QueryException::class, 'bindings'))->setValue($safe, []);
        }

        return $safe;
    }

    private static function message(Throwable $e): string
    {
        if ($e instanceof PDOException) {
            $state = $e->errorInfo[0] ?? $e->getCode();
            $driver = $e->errorInfo[1] ?? null;

            return 'Catalog operation failed (SQLSTATE '.$state.($driver === null ? '' : ', driver code '.$driver).').';
        }

        return in_array($e::class, self::SAFE_MESSAGES, true) ? $e->getMessage() : self::MESSAGE;
    }
}
