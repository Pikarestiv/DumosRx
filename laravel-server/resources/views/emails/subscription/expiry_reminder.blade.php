@extends('emails.layouts.master')

@php
    $verb = $isTrial ? 'ends' : 'expires';
    $lapsedVerb = $isTrial ? 'ended' : 'expired';
    $action = $isTrial ? 'set up your subscription' : 'sort out your renewal';
@endphp

@section('content')
    <h2>{{ $expired ? "Your {$planName} {$product} has {$lapsedVerb}" : "Your {$planName} {$product} is ending soon" }}</h2>

    <p>Hi {{ $owner->first_name ?: 'there' }},</p>

    @if ($expired)
        @if ($isTrial)
            <p>Your DumosRx {{ $planName }} trial {{ $lapsedVerb }} on <strong>{{ $expiresAt }}</strong>, and your account is now on the Free plan.</p>
        @else
            <p>Your DumosRx {{ $planName }} {{ $product }} {{ $lapsedVerb }} on <strong>{{ $expiresAt }}</strong>. {{ $planName }} features keep working until <strong>{{ $graceEndsAt }}</strong>. After that, your account moves to the Free plan.</p>
        @endif
    @elseif ($daysLeft <= 0)
        <p>Your DumosRx {{ $planName }} {{ $product }} {{ $verb }} today, <strong>{{ $expiresAt }}</strong>.</p>
    @elseif ($daysLeft === 1)
        <p>Your DumosRx {{ $planName }} {{ $product }} {{ $verb }} tomorrow, <strong>{{ $expiresAt }}</strong>. This is the last reminder before it {{ $verb }}.</p>
    @elseif ($daysLeft === 2)
        <p>Your DumosRx {{ $planName }} {{ $product }} {{ $verb }} in 2 days, on <strong>{{ $expiresAt }}</strong>. {{ $isTrial ? 'Subscribing' : 'Renewing' }} now keeps everything running without a break.</p>
    @else
        <p>This is a reminder that your DumosRx {{ $planName }} {{ $product }} {{ $verb }} in {{ $daysLeft }} days, on <strong>{{ $expiresAt }}</strong>.</p>
    @endif

    @unless ($expired)
        <p>{{ $isTrial ? 'If you do not choose a paid plan, your account moves to the Free plan as soon as the trial ends.' : 'If it is not renewed, your account moves to the Free plan after a short grace period.' }}</p>
    @endunless

    @if ($lostOnFree)
        <p>On the Free plan:</p>
        <ul>
            @foreach ($lostOnFree as $item)
                <li>{{ $item }}</li>
            @endforeach
        </ul>
    @else
        <p>Features and limits that are not part of the Free plan stop working.</p>
    @endif

    <p>You can compare what each plan includes on the <a href="{{ $pricingUrl }}">pricing page</a>.</p>

    <div style="text-align: center;">
        <a href="{{ $billingUrl }}" class="button">{{ $isTrial ? 'Choose a plan' : 'Renew your subscription' }}</a>
    </div>

    <p>You can also open Settings, then Billing, in the DumosRx app.</p>

    @if ($whatsappUrl)
        <p>Prefer not to deal with this yourself? <a href="{{ $whatsappUrl }}">Message your DumosRx account manager on WhatsApp</a> and we will {{ $action }} for you.</p>
    @endif

    <p style="color: #6b7280; font-size: 13px;">This is an automated notice sent to the owner of a DumosRx account.</p>
@endsection
