<?php

namespace Tests\Unit\Support;

use App\Support\StorefrontTransferDetails;
use PHPUnit\Framework\TestCase;

class StorefrontTransferDetailsTest extends TestCase
{
    private const FULL = [
        'transfer_bank_name' => 'GTBank',
        'transfer_account_number' => '0123456789',
        'transfer_account_name' => 'Zobia Pharmacy Ltd',
        'transfer_note' => 'MTN MoMo: 0803 000 0000',
    ];

    public function test_every_field_composes_labelled_lines_then_the_note_after_a_blank_line(): void
    {
        $this->assertSame(
            "Bank: GTBank\nAccount number: 0123456789\nAccount name: Zobia Pharmacy Ltd\n\nMTN MoMo: 0803 000 0000",
            StorefrontTransferDetails::compose(self::FULL, 'en'),
        );
    }

    public function test_french_storefronts_get_french_labels(): void
    {
        $this->assertSame(
            "Banque : GTBank\nNuméro de compte : 0123456789\nTitulaire du compte : Zobia Pharmacy Ltd\n\nMTN MoMo: 0803 000 0000",
            StorefrontTransferDetails::compose(self::FULL, 'fr'),
        );
    }

    public function test_an_unknown_or_missing_locale_falls_back_to_english_labels(): void
    {
        $this->assertSame('Bank: GTBank', StorefrontTransferDetails::compose(['transfer_bank_name' => 'GTBank'], null));
        $this->assertSame('Bank: GTBank', StorefrontTransferDetails::compose(['transfer_bank_name' => 'GTBank'], 'de'));
    }

    public function test_empty_and_whitespace_fields_are_left_out(): void
    {
        $this->assertSame(
            "Bank: GTBank\nAccount name: Zobia",
            StorefrontTransferDetails::compose([
                'transfer_bank_name' => '  GTBank ', 'transfer_account_number' => '   ',
                'transfer_account_name' => 'Zobia', 'transfer_note' => '',
            ], 'en'),
        );
    }

    public function test_a_note_alone_is_the_whole_text_with_no_leading_blank_line(): void
    {
        $this->assertSame(
            'Orange Money: 690 00 00 00',
            StorefrontTransferDetails::compose(['transfer_note' => "Orange Money: 690 00 00 00\n"], 'fr'),
        );
    }

    public function test_all_empty_composes_to_null_so_transfer_stays_hidden(): void
    {
        $this->assertNull(StorefrontTransferDetails::compose([], 'en'));
        $this->assertNull(StorefrontTransferDetails::compose(array_fill_keys(StorefrontTransferDetails::FIELDS, null), 'en'));
        $this->assertNull(StorefrontTransferDetails::compose(['transfer_bank_name' => ' ', 'transfer_note' => "\n"], 'en'));
    }
}
