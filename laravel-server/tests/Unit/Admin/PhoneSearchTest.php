<?php

namespace Tests\Unit\Admin;

use App\Services\Admin\StoreList\PhoneSearch;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\Attributes\Test;
use PHPUnit\Framework\TestCase;

class PhoneSearchTest extends TestCase
{
    /** @return array<string, array{string, ?string}> */
    public static function terms(): array
    {
        return [
            'local Nigerian with spaces' => ['0800 000 0011', '8000000011'],
            'Nigerian with plus and code' => ['+234 800 000 0011', '8000000011'],
            'Nigerian code without plus' => ['2348000000011', '8000000011'],
            'Nigerian with 00 prefix' => ['00234-800-000-0011', '8000000011'],
            'Cameroon with plus' => ['+237 6 77 12 34 56', '677123456'],
            'Cameroon code without plus' => ['237677123456', '677123456'],
            'a fragment of a number' => ['123 4567', '1234567'],
            'a fragment with a trunk zero drops it' => ['0803 1234', '8031234'],
            'seven national digits is enough' => ['1234567', '1234567'],
            'six digits is a text search, not a phone' => ['123456', null],
            'a calling code with little after it is not a phone' => ['+234 000', null],
            'a trunk zero with six digits after it is not a phone' => ['0000000', null],
            'letters only' => ['Ada Pharmacy', null],
            'empty' => ['', null],
            'a store id with digits stays a text search' => ['3f2a9c1e-1234-5678-9abc-def012345678', null],
            'a device id stays a text search' => ['DRX-20261224-0042', null],
        ];
    }

    #[Test]
    #[DataProvider('terms')]
    public function it_reduces_a_search_term_to_the_national_digits(string $term, ?string $expected): void
    {
        $this->assertSame($expected, PhoneSearch::digits($term));
    }

    /** @return array<string, array{?string, ?string, ?string}> */
    public static function numbers(): array
    {
        return [
            'local Nigerian' => ['0800 000 0011', 'NGN', '2348000000011'],
            'already international' => ['+234 800 000 0011', 'XAF', '2348000000011'],
            'with 00 prefix' => ['00237 677 123 456', 'NGN', '237677123456'],
            'local Cameroon' => ['677 123 456', 'XAF', '237677123456'],
            'Cameroon with code, no plus' => ['237677123456', 'XAF', '237677123456'],
            'a currency we have no code for' => ['0244 123 456', 'USD', null],
            'no currency falls back to NGN' => ['08000000011', null, '2348000000011'],
            'no phone' => [null, 'NGN', null],
            'blank phone' => ['  ', 'NGN', null],
            'too short to be a number' => ['0123', 'NGN', null],
        ];
    }

    #[Test]
    #[DataProvider('numbers')]
    public function it_builds_the_international_whatsapp_number(?string $phone, ?string $currency, ?string $expected): void
    {
        $this->assertSame($expected, PhoneSearch::international($phone, $currency));
    }
}
