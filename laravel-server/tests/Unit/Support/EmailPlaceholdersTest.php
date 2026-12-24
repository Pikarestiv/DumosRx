<?php

namespace Tests\Unit\Support;

use App\Support\EmailPlaceholders;
use PHPUnit\Framework\TestCase;

class EmailPlaceholdersTest extends TestCase
{
    private const VALUES = ['name' => 'Ada Obi', 'first_name' => 'Ada', 'store_name' => 'Agidi Pharmacy'];

    public function test_each_token_is_filled_whatever_its_spacing_or_case(): void
    {
        $text = '{{name}}|{{ first_name }}|{{STORE_NAME}}|{{  Name}}|%name%|%First_Name%|%store_name%|%user%|{{user}}';

        $this->assertSame(
            'Ada Obi|Ada|Agidi Pharmacy|Ada Obi|Ada Obi|Ada|Agidi Pharmacy|Ada Obi|Ada Obi',
            EmailPlaceholders::body($text, self::VALUES, false),
        );
    }

    public function test_a_body_without_tokens_is_returned_byte_for_byte(): void
    {
        $text = "Hello all,\r\n50% off until {date}, {{ }} and 100%% sure. <b>Bold</b> & co.";

        $this->assertSame($text, EmailPlaceholders::body($text, self::VALUES, true));
        $this->assertSame($text, EmailPlaceholders::body($text, self::VALUES, false));
        $this->assertSame($text, EmailPlaceholders::subject($text, self::VALUES));
    }

    public function test_percent_signs_in_ordinary_text_survive_next_to_an_alias(): void
    {
        $this->assertSame(
            'Get 50% off, 100% of Ada Obi wins, 20%name and name% stay',
            EmailPlaceholders::body('Get 50% off, 100% of %user% wins, 20%name and name% stay', self::VALUES, false),
        );
    }

    public function test_unknown_tokens_are_left_as_typed_and_reported_once(): void
    {
        $text = 'Hi {{foo}} {{ first name }} {{name}} {{foo}} %bar%';

        $this->assertSame('Hi {{foo}} {{ first name }} Ada Obi {{foo}} %bar%', EmailPlaceholders::body($text, self::VALUES, false));
        $this->assertSame(['{{foo}}', '{{ first name }}', '{{store}}'], EmailPlaceholders::unknown($text, 'Re: {{store}} {{foo}}'));
        $this->assertSame([], EmailPlaceholders::unknown('No tokens, 50% off %user%'));
    }

    public function test_html_mode_escapes_values_and_plain_mode_leaves_escaping_to_the_template(): void
    {
        $values = EmailPlaceholders::values('Eve', 'Eve', '<b onclick="x()">X</b> & Co');

        $this->assertSame('<p>&lt;b onclick=&quot;x()&quot;&gt;X&lt;/b&gt; &amp; Co</p>', EmailPlaceholders::body('<p>{{store_name}}</p>', $values, true));
        $this->assertSame('<b onclick="x()">X</b> & Co', EmailPlaceholders::body('{{store_name}}', $values, false));
    }

    public function test_subject_values_lose_line_breaks(): void
    {
        $values = EmailPlaceholders::values("Ada\r\nBcc: evil@x.test", 'Ada', "Shop\n");

        $this->assertSame('Hi Ada Bcc: evil@x.test of Shop', EmailPlaceholders::subject('Hi {{name}} of {{store_name}}', $values));
    }

    public function test_a_value_that_looks_like_a_token_is_not_expanded_again(): void
    {
        $values = EmailPlaceholders::values('Ada', 'Ada', '{{name}}');

        $this->assertSame('{{name}} by Ada', EmailPlaceholders::body('{{store_name}} by {{name}}', $values, false));
    }

    public function test_blank_or_missing_values_fall_back(): void
    {
        $this->assertSame(['name' => 'there', 'first_name' => 'there', 'store_name' => 'your store'], EmailPlaceholders::values(null, null, null));
        $this->assertSame(['name' => 'there', 'first_name' => 'there', 'store_name' => 'your store'], EmailPlaceholders::values('  ', '', ' '));
        $this->assertSame(['name' => 'Ada', 'first_name' => 'Ada', 'store_name' => 'Shop'], EmailPlaceholders::values(' Ada ', 'Ada', 'Shop'));
    }
}
