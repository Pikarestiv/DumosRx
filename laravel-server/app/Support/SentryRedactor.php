<?php

namespace App\Support;

use Illuminate\Database\QueryException;
use PDOException;
use Sentry\Event;
use Sentry\EventHint;

final class SentryRedactor
{
    private const OMITTED = 'SQL statement omitted';

    public static function beforeSend(Event $event, ?EventHint $hint = null): Event
    {
        foreach ($event->getExceptions() as $exception) {
            $value = $exception->getValue();
            if (self::carriesSql($exception->getType(), $value)) {
                $exception->setValue(self::redact($value));
            }
        }

        return $event;
    }

    private static function carriesSql(string $type, string $value): bool
    {
        return is_a($type, QueryException::class, true) || is_a($type, PDOException::class, true)
            || str_contains($value, ' (Connection:') || str_starts_with($value, 'SQLSTATE');
    }

    private static function redact(string $value): string
    {
        $cut = strpos($value, ' (Connection:');
        $head = $cut === false ? $value : substr($value, 0, $cut);

        return preg_match('/^SQLSTATE\[[^\]]*\]/', $head, $state) === 1 ? $state[0].': '.self::OMITTED : self::OMITTED;
    }
}
