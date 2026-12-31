<?php

namespace Tests\Feature;

use App\Support\SentryRedactor;
use Illuminate\Database\QueryException;
use PDOException;
use RuntimeException;
use Sentry\Event;
use Sentry\ExceptionDataBag;
use Tests\TestCase;

class SentryRedactorTest extends TestCase
{
    private function eventFor(\Throwable ...$errors): Event
    {
        $event = Event::createEvent();
        $event->setExceptions(array_map(fn ($e) => new ExceptionDataBag($e), $errors));

        return $event;
    }

    public function test_a_query_exception_loses_its_sql_name_and_price(): void
    {
        $error = new QueryException('mysql', 'insert into catalog_products (brand, price) values (?, ?)', ['Secret Brand', 1234.5], new PDOException('SQLSTATE[23000]: Integrity constraint violation: 1048 Column brand cannot be null'));
        $this->assertStringContainsString('Secret Brand', $error->getMessage());

        $sent = SentryRedactor::beforeSend($this->eventFor($error), null);

        $value = $sent->getExceptions()[0]->getValue();
        foreach (['Secret Brand', '1234', 'insert into', 'Connection:'] as $leak) {
            $this->assertStringNotContainsString($leak, $value);
        }
        $this->assertStringContainsString('SQL statement omitted', $value);
    }

    public function test_a_wrapped_message_with_an_inline_connection_marker_is_truncated(): void
    {
        $event = $this->eventFor(new RuntimeException("SQLSTATE[HY000]: General error (Connection: mysql, SQL: select 'Secret Brand')"));

        $value = SentryRedactor::beforeSend($event, null)->getExceptions()[0]->getValue();

        $this->assertStringNotContainsString('Secret Brand', $value);
    }

    public function test_an_ordinary_exception_event_is_unchanged(): void
    {
        $event = $this->eventFor(new RuntimeException('Panadol is out of stock'));

        $this->assertSame('Panadol is out of stock', SentryRedactor::beforeSend($event, null)->getExceptions()[0]->getValue());
    }

    public function test_the_config_references_a_cacheable_callable(): void
    {
        $callback = config('sentry.before_send');

        $this->assertSame([SentryRedactor::class, 'beforeSend'], $callback);
        $this->assertSame($callback, eval('return '.var_export($callback, true).';'));
    }
}
