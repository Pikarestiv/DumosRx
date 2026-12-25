<?php

namespace Tests\Feature\Wrapped;

use App\Mail\WrappedYearMail;
use App\Models\User;
use Illuminate\Cache\ArrayStore;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Mail\PendingMail;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Mail;
use Mockery;
use RuntimeException;
use Tests\Concerns\BuildsWrappedSales;
use Tests\TestCase;

class SendWrappedYearInReviewTest extends TestCase
{
    use BuildsWrappedSales, RefreshDatabase;

    private function qualifyingOwner(string $email, string $storeName = 'Ada Stores'): User
    {
        $owner = $this->makeOwner(['email' => $email]);
        $this->makeSale($this->makeStore($owner, $storeName), '2026-06-01 10:00', 25000);

        return $owner;
    }

    public function test_it_refuses_to_mass_send_without_all_or_a_filter(): void
    {
        Mail::fake();
        $this->qualifyingOwner('owner@example.com');

        $this->artisan('wrapped:send')
            ->expectsOutputToContain('Refusing to send to everyone')
            ->assertExitCode(1);

        Mail::assertNothingSent();
    }

    public function test_dry_run_sends_nothing_and_lists_each_owner_with_why_they_are_skipped(): void
    {
        Mail::fake();
        $this->qualifyingOwner('owner@example.com');
        $this->makeStore($this->makeOwner(['email' => 'quiet@example.com']), 'Quiet Shop');

        $this->artisan('wrapped:send', ['--all' => true, '--dry-run' => true])
            ->expectsOutputToContain('owner@example.com')
            ->expectsOutputToContain('no completed sales in 2026')
            ->expectsOutputToContain('Dry run: nothing was sent.')
            ->expectsOutputToContain('Would send: 1, skipped: 1, failed: 0.')
            ->assertExitCode(0);

        Mail::assertNothingSent();

        $this->artisan('wrapped:send', ['--all' => true])->assertExitCode(0);
        Mail::assertSent(WrappedYearMail::class, fn ($mail) => $mail->hasTo('owner@example.com'));
    }

    public function test_test_mode_delivers_only_to_the_override_address_and_never_marks_the_owner_sent(): void
    {
        Mail::fake();
        $owner = $this->qualifyingOwner('owner@example.com');
        $storeId = $owner->stores()->value('id');

        $this->artisan('wrapped:send', ['--store' => [$storeId], '--to' => 'founder@example.com'])->assertExitCode(0);

        Mail::assertSent(WrappedYearMail::class, 1);
        Mail::assertSent(WrappedYearMail::class, fn ($mail) => $mail->hasTo('founder@example.com')
            && ! $mail->hasTo('owner@example.com')
            && $mail->envelope()->subject === '[TEST] Your Ada Stores 2026 with DumosRx');

        $this->artisan('wrapped:send', ['--store' => [$storeId]])->assertExitCode(0);
        Mail::assertSent(WrappedYearMail::class, fn ($mail) => $mail->hasTo('owner@example.com')
            && $mail->envelope()->subject === 'Your Ada Stores 2026 with DumosRx');
    }

    public function test_test_mode_requires_a_store_or_user_filter_and_a_valid_address(): void
    {
        Mail::fake();
        $owner = $this->qualifyingOwner('owner@example.com');

        $this->artisan('wrapped:send', ['--to' => 'founder@example.com'])->assertExitCode(1);
        $this->artisan('wrapped:send', ['--to' => 'founder@example.com', '--all' => true])->assertExitCode(1);
        $this->artisan('wrapped:send', ['--user' => [$owner->id], '--to' => 'not-an-email'])->assertExitCode(1);

        Mail::assertNothingSent();
    }

    public function test_placeholder_inactive_and_no_sales_owners_are_skipped_in_a_full_send(): void
    {
        Mail::fake();
        $this->qualifyingOwner('owner@example.com');
        $this->qualifyingOwner('staff-x@local.dumosrx.com');
        $inactive = $this->qualifyingOwner('inactive@example.com');
        $inactive->update(['is_active' => false]);
        $lastYear = $this->makeOwner(['email' => 'lastyear@example.com']);
        $this->makeSale($this->makeStore($lastYear), '2025-08-01 10:00', 5000);

        $this->artisan('wrapped:send', ['--all' => true])
            ->expectsOutputToContain('Sent: 1, skipped: 3, failed: 0.')
            ->assertExitCode(0);

        Mail::assertSent(WrappedYearMail::class, 1);
        Mail::assertSent(WrappedYearMail::class, fn ($mail) => $mail->hasTo('owner@example.com'));
    }

    public function test_a_multi_store_owner_gets_one_email_covering_every_store_and_store_filters_narrow_it(): void
    {
        Mail::fake();
        $owner = $this->makeOwner(['email' => 'chain@example.com']);
        $ikeja = $this->makeStore($owner, 'Ikeja Branch');
        $lekki = $this->makeStore($owner, 'Lekki Branch');
        $this->makeSale($ikeja, '2026-03-01 10:00', 4000);
        $this->makeSale($lekki, '2026-03-02 10:00', 6000);

        $this->artisan('wrapped:send', ['--user' => [$owner->id], '--to' => 'founder@example.com'])->assertExitCode(0);
        $this->artisan('wrapped:send', ['--store' => [$lekki->id], '--to' => 'founder@example.com'])->assertExitCode(0);

        $sent = Mail::sent(WrappedYearMail::class);
        $this->assertCount(2, $sent);
        $this->assertSame(['Ikeja Branch', 'Lekki Branch'], array_column($sent[0]->summary['stores'], 'store_name'));
        $this->assertSame(['NGN' => 10000.0], $sent[0]->summary['revenue']);
        $this->assertSame('[TEST] Your 2026 with DumosRx', $sent[0]->envelope()->subject);
        $this->assertSame(['Lekki Branch'], array_column($sent[1]->summary['stores'], 'store_name'));
    }

    public function test_a_rerun_after_a_partial_failure_retries_only_the_owners_not_yet_mailed(): void
    {
        $this->qualifyingOwner('broken@example.com');
        $this->qualifyingOwner('fine@example.com');
        $delivered = [];
        $failBroken = true;

        Mail::shouldReceive('to')->andReturnUsing(function ($address) use (&$delivered, &$failBroken) {
            $pending = Mockery::mock(PendingMail::class);
            $pending->shouldReceive('send')->andReturnUsing(function () use ($address, &$delivered, $failBroken) {
                if ($failBroken && $address === 'broken@example.com') {
                    throw new \RuntimeException('SMTP failure');
                }
                $delivered[] = $address;
            });

            return $pending;
        });

        $this->artisan('wrapped:send', ['--all' => true])
            ->expectsOutputToContain('Sent: 1, skipped: 0, failed: 1.')
            ->assertExitCode(1)
            ->run();
        $this->assertSame(['fine@example.com'], $delivered);

        $failBroken = false;
        $this->artisan('wrapped:send', ['--all' => true])
            ->expectsOutputToContain('Sent: 1, skipped: 1, failed: 0.')
            ->assertExitCode(0);
        $this->assertSame(['fine@example.com', 'broken@example.com'], $delivered);
    }

    public function test_a_failed_sent_marker_write_still_counts_the_email_as_sent_and_is_reported(): void
    {
        Mail::fake();
        $this->qualifyingOwner('owner@example.com');
        Cache::extend('read-only', fn () => Cache::repository(new class extends ArrayStore
        {
            public function put($key, $value, $seconds)
            {
                throw new RuntimeException('cache down');
            }
        }));
        config(['cache.stores.read-only' => ['driver' => 'read-only'], 'cache.default' => 'read-only']);

        $this->artisan('wrapped:send', ['--all' => true])
            ->expectsOutputToContain('could not record it (cache down)')
            ->expectsOutputToContain('Sent: 1, skipped: 0, failed: 0.')
            ->assertExitCode(0);

        Mail::assertSent(WrappedYearMail::class, 1);
    }

    public function test_the_email_renders_the_owner_numbers_and_omits_rows_without_data(): void
    {
        $owner = $this->qualifyingOwner('owner@example.com');
        $summary = app(\App\Services\Wrapped\WrappedStatsService::class)->forOwner($owner, $owner->stores, 2026);

        $html = (new WrappedYearMail($owner, $summary, 2026))->render();

        $this->assertStringContainsString('You made <strong>1 sale</strong> at Ada Stores in 2026', $html);
        $this->assertStringContainsString('01/06/2026', $html);
        $this->assertStringContainsString('₦25,000', $html);
        $this->assertStringNotContainsString('Compared with 2025', $html);
        $this->assertStringNotContainsString('Your top sellers', $html);
    }
}
