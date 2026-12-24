<?php

namespace Tests\Feature\Admin;

use App\Mail\AdminCustomMail;
use App\Models\Store;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Mail;
use Tests\TestCase;

class AdminMailPlaceholdersTest extends TestCase
{
    use RefreshDatabase;

    private const TEMPLATE = ['subject' => 'Hi {{first_name}}', 'message' => 'Dear {{ name }}, thanks for running %store_name%.'];

    private User $superAdmin;

    protected function setUp(): void
    {
        parent::setUp();

        $this->withoutMiddleware([
            \App\Http\Middleware\CheckAccountStatus::class,
            \App\Http\Middleware\EnsureEmailIsVerified::class,
            \Illuminate\Routing\Middleware\ThrottleRequests::class,
        ]);

        $this->superAdmin = $this->makeUser('super@dumosrx.com', 'super_admin', 'Sam', 'Root');
        Mail::fake();
    }

    private function makeUser(string $email, string $role, string $first, string $last = '', ?string $storeId = null): User
    {
        return User::create([
            'first_name' => $first, 'last_name' => $last, 'email' => $email,
            'password' => bcrypt('password'), 'role' => $role, 'store_id' => $storeId,
        ]);
    }

    private function makeStore(User $owner, string $name, string $device): Store
    {
        return Store::create(['user_id' => $owner->id, 'name' => $name, 'device_id' => $device, 'status' => Store::STATUS_ACTIVE]);
    }

    private function send(array $payload)
    {
        return $this->actingAs($this->superAdmin)->postJson('/api/v1/admin/mail/send', array_merge(self::TEMPLATE, $payload))->assertOk();
    }

    /** @return array<string, array{subject: string, body: string}> */
    private function delivered(): array
    {
        return Mail::queued(AdminCustomMail::class)
            ->mapWithKeys(fn (AdminCustomMail $mail) => [$mail->to[0]['address'] => ['subject' => $mail->subjectLine, 'body' => $mail->messageBody]])
            ->all();
    }

    public function test_each_owner_gets_their_own_name_and_oldest_store(): void
    {
        $this->travelTo(now()->subDays(2));
        $ada = $this->makeUser('ada@shop.test', 'store_owner', 'Ada', 'Obi');
        $this->makeStore($ada, 'Agidi Pharmacy', 'DEV-A1');
        $this->travelBack();
        $this->makeStore($ada, 'Agidi Annex', 'DEV-A2');
        $this->makeStore($this->makeUser('bola@shop.test', 'store_owner', 'Bola', 'Ade'), 'Bola Meds', 'DEV-B1');

        $this->send(['target_type' => 'store_owners']);

        $this->assertSame([
            'ada@shop.test' => ['subject' => 'Hi Ada', 'body' => 'Dear Ada Obi, thanks for running Agidi Pharmacy.'],
            'bola@shop.test' => ['subject' => 'Hi Bola', 'body' => 'Dear Bola Ade, thanks for running Bola Meds.'],
        ], $this->delivered());
    }

    public function test_staff_get_the_store_they_work_at_and_storeless_users_the_fallback(): void
    {
        $owner = $this->makeUser('owner@shop.test', 'store_owner', 'Olu');
        $store = $this->makeStore($owner, 'Olu Chemist', 'DEV-O1');
        $this->makeUser('cashier@shop.test', 'cashier', 'Chi', 'Eze', $store->id);
        $this->makeUser('floater@shop.test', 'cashier', ' ');

        $this->send(['target_type' => 'staff']);

        $this->assertSame([
            'cashier@shop.test' => ['subject' => 'Hi Chi', 'body' => 'Dear Chi Eze, thanks for running Olu Chemist.'],
            'floater@shop.test' => ['subject' => 'Hi there', 'body' => 'Dear there, thanks for running your store.'],
        ], $this->delivered());
    }

    public function test_all_platform_admins_and_specific_audiences_personalise_each_recipient(): void
    {
        $agent = $this->makeUser('agent@dumosrx.com', 'agent', 'Ngozi', 'Kalu');

        $this->send(['target_type' => 'platform_admins']);
        $this->assertSame('Dear Ngozi Kalu, thanks for running your store.', $this->delivered()['agent@dumosrx.com']['body']);
        $this->assertSame('Hi Sam', $this->delivered()['super@dumosrx.com']['subject']);

        Mail::fake();
        $this->send(['target_type' => 'specific', 'user_ids' => [$agent->id]]);
        $this->assertSame(['agent@dumosrx.com' => ['subject' => 'Hi Ngozi', 'body' => 'Dear Ngozi Kalu, thanks for running your store.']], $this->delivered());

        Mail::fake();
        $this->send(['target_type' => 'all']);
        $this->assertSame(['Hi Ngozi', 'Hi Sam'], collect($this->delivered())->sortKeys()->pluck('subject')->all());
    }

    public function test_custom_addresses_get_the_fallbacks(): void
    {
        $this->send(['target_type' => 'custom', 'emails' => ['guest@example.com']]);

        $this->assertSame(['guest@example.com' => ['subject' => 'Hi there', 'body' => 'Dear there, thanks for running your store.']], $this->delivered());
    }

    public function test_a_hostile_store_name_cannot_inject_markup_into_an_html_campaign(): void
    {
        $owner = $this->makeUser('eve@shop.test', 'store_owner', 'Eve');
        $this->makeStore($owner, '<img src=x onerror=alert(1)><b>X', 'DEV-E1');

        $this->send(['target_type' => 'store_owners', 'is_html' => true, 'message' => '<p>{{store_name}}</p>']);

        $html = Mail::queued(AdminCustomMail::class)->first()->render();
        $this->assertStringContainsString('<p>&lt;img src=x onerror=alert(1)&gt;&lt;b&gt;X</p>', $html);
        $this->assertStringNotContainsString('<img', $html);
        $this->assertStringNotContainsString('<b>X', $html);
    }

    public function test_a_hostile_name_is_escaped_in_a_plain_text_campaign(): void
    {
        $this->makeUser('eve@shop.test', 'store_owner', '<script>x</script>');

        $this->send(['target_type' => 'store_owners', 'message' => 'Hi {{first_name}}']);

        $html = Mail::queued(AdminCustomMail::class)->first()->render();
        $this->assertStringContainsString('Hi &lt;script&gt;x&lt;/script&gt;', $html);
        $this->assertStringNotContainsString('<script>x', $html);
    }

    public function test_a_body_without_tokens_reaches_every_recipient_unchanged(): void
    {
        $this->makeUser('owner@shop.test', 'store_owner', 'Olu');
        $message = "Prices drop 50% off today.\nSee {{ }} and %bar%.";

        $this->send(['target_type' => 'all', 'subject' => 'Sale: 100% real', 'message' => $message]);

        $this->assertSame(
            ['owner@shop.test' => ['subject' => 'Sale: 100% real', 'body' => $message], 'super@dumosrx.com' => ['subject' => 'Sale: 100% real', 'body' => $message]],
            collect($this->delivered())->sortKeys()->all(),
        );
    }

    public function test_preview_fills_sample_values_and_reports_unknown_tokens(): void
    {
        $response = $this->actingAs($this->superAdmin)->postJson('/api/v1/admin/mail/preview', [
            'subject' => 'Hi {{first_name}} {{nick}}', 'message' => 'Dear {{name}} of {{store_name}}, {{foo}}',
        ])->assertOk();

        $this->assertSame('Hi Ada {{nick}}', $response->json('data.subject'));
        $this->assertStringContainsString('Dear Ada Obi of Sample Store, {{foo}}', $response->json('data.html'));
        $this->assertSame(['{{nick}}', '{{foo}}'], $response->json('data.unknown_placeholders'));
        $this->assertSame(['name' => 'Ada Obi', 'first_name' => 'Ada', 'store_name' => 'Sample Store'], $response->json('data.sample_values'));
        Mail::assertNothingQueued();
    }

    public function test_test_send_uses_the_sample_values_and_says_so(): void
    {
        $response = $this->actingAs($this->superAdmin)->postJson('/api/v1/admin/mail/test', self::TEMPLATE + ['email' => 'me@dumosrx.com'])->assertOk();

        $this->assertSame(['me@dumosrx.com' => ['subject' => 'Hi Ada', 'body' => 'Dear Ada Obi, thanks for running Sample Store.']], $this->delivered());
        $this->assertSame('Sample Store', $response->json('data.sample_values.store_name'));
        $this->assertSame([], $response->json('data.unknown_placeholders'));
    }
}
