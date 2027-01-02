<?php

return [
    /*
    |--------------------------------------------------------------------------
    | Super Admin Emails
    |--------------------------------------------------------------------------
    |
    | A comma-separated list of emails that should receive critical system
    | alerts such as new registrations, first-time syncs, and payments.
    |
    */
    'admin_emails' => explode(',', env('ADMIN_EMAILS', 'admin@dumosrx.com, josh@dumostech.com')),

    /*
    |--------------------------------------------------------------------------
    | Sentry Admin API
    |--------------------------------------------------------------------------
    |
    | Internal integration token (event:read/project:read scope) used to pull
    | recent issues into the super-admin dashboard. Distinct from
    | SENTRY_LARAVEL_DSN (config/sentry.php), which is for this app's own
    | crash reporting, not reading issues back out.
    |
    */
    'whatsapp_chat_base_url' => env('WHATSAPP_CHAT_BASE_URL', 'https://wa.me/'),

    'sentry' => [
        'api_token' => env('SENTRY_API_TOKEN'),
        'org_slug' => env('SENTRY_ORG_SLUG', 'dumos-technologies'),
    ],

    /*
    |--------------------------------------------------------------------------
    | GitHub Actions (storefront rebuild)
    |--------------------------------------------------------------------------
    |
    | Personal access token (classic, `repo` scope) used to trigger a
    | repository_dispatch event when a store's storefront needs rebuilding.
    | See App\Console\Commands\RebuildStorefrontIfDirty.
    |
    | storefront_event picks which site rebuilds: `storefront-changed`
    | (default) is deploy-web.yml / dumosrx.com, `storefront-changed-dev` is
    | deploy-dev.yml / dev.dumosrx.com. Set it on the dev API's .env.
    |
    */
    'github' => [
        'token' => env('GITHUB_TOKEN'),
        // "owner/repo" - no default; must be set explicitly in .env.
        'repo' => env('GITHUB_REPO'),
        'storefront_event' => env('STOREFRONT_REBUILD_EVENT', 'storefront-changed'),
    ],

    /*
    |--------------------------------------------------------------------------
    | Storefront rebuild confirmation (inbound)
    |--------------------------------------------------------------------------
    |
    | The inbound counterpart to the outbound GitHub token above: the shared
    | secret deploy-web.yml presents (X-Storefront-Rebuild-Token) to confirm a
    | storefront rebuild actually shipped, so storefront_dirty_at is cleared on
    | success rather than on GitHub merely accepting the dispatch. Must match
    | the workflow's STOREFRONT_REBUILD_TOKEN repository secret.
    |
    | Unset (the default) keeps the older, optimistic clear-on-dispatch
    | behaviour, so the two sides can be configured in either order without a
    | window where every scheduled run re-dispatches a rebuild.
    |
    | rebuild_confirmation_timeout: how long to wait for a confirmation before
    | assuming the workflow died and re-dispatching. Longer than a full
    | build+FTP deploy takes.
    |
    */
    /*
    |--------------------------------------------------------------------------
    | Health Sync (stock quantity reconciliation)
    |--------------------------------------------------------------------------
    |
    | Hard off, with no env override on purpose: POST /app/sync/reconcile-
    | quantities adopts a DEVICE's stock figure as truth, and on 2026-10-10 one
    | run from a half-rebuilt till removed 13,104 real units from a live store
    | (docs/KNOWN_BUGS.md A-214, A-213). The endpoint and its tests are kept so
    | the behaviour stays specified; only the test suite flips this on.
    | Restore condition: the derived-quantity spec's `opening_quantity` work
    | dissolving the A-148 class this endpoint exists for.
    |
    */
    'health_sync_enabled' => false,

    'storefront' => [
        'rebuild_token' => env('STOREFRONT_REBUILD_TOKEN'),
        'rebuild_confirmation_timeout' => (int) env('STOREFRONT_REBUILD_TIMEOUT_MINUTES', 45),
        'unpaid_hold_minutes' => [
            'transfer' => (int) env('STOREFRONT_TRANSFER_HOLD_MINUTES', 1440),
            'in_store' => (int) env('STOREFRONT_PICKUP_HOLD_MINUTES', 1440),
        ],
        'unrecorded_reservation_hours' => (int) env('STOREFRONT_UNRECORDED_RESERVATION_HOURS', 24),
    ],

    'client_app_url' => env('CLIENT_APP_URL', 'https://app.dumosrx.com'),

    'onboarding_link_ttl_minutes' => (int) env('ONBOARDING_LINK_TTL_MINUTES', 30),

    'sync_timing_slow_ms' => (int) env('SYNC_TIMING_SLOW_MS', 1500),

    'sync_timing_sample_one_in' => (int) env('SYNC_TIMING_SAMPLE_ONE_IN', 20),

    'wrapped' => [
        'bcc' => env('WRAPPED_BCC'),
    ],
];
