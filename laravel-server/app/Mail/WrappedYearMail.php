<?php

namespace App\Mail;

use App\Models\User;
use Illuminate\Mail\Mailable;
use Illuminate\Mail\Mailables\Content;
use Illuminate\Mail\Mailables\Envelope;

class WrappedYearMail extends Mailable
{
    /**
     * @param  array{stores: array<int, array<string, mixed>>, sales: int, revenue: array<string, float>}  $summary
     */
    public function __construct(
        public User $owner,
        public array $summary,
        public int $year,
        public bool $isTest = false,
    ) {}

    public function envelope(): Envelope
    {
        $stores = $this->summary['stores'];
        $subject = count($stores) === 1
            ? "Happy New Year! Your {$stores[0]['store_name']} {$this->year} with DumosRx"
            : "Happy New Year! Your {$this->year} with DumosRx";

        return new Envelope(subject: ($this->isTest ? '[TEST] ' : '').$subject);
    }

    public function content(): Content
    {
        return new Content(view: 'emails.wrapped.year-in-review');
    }
}
