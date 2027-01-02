<?php

use App\Http\Controllers\Api\Admin\AdminPlatformController;
use App\Http\Controllers\Api\Admin\AdminRoleController;
use App\Http\Controllers\Api\Admin\AdminStoreController;
use App\Http\Controllers\Api\Admin\AdminStoreDeletionController;
use App\Http\Controllers\Api\Admin\AdminUserController;
// Namespaced Controllers
use App\Http\Controllers\Api\Admin\MailController;
// Web Controllers
use App\Http\Controllers\Api\App\SyncController;
use App\Http\Controllers\Api\AuthController;
use App\Http\Controllers\Api\AuthHandoffController;
// Admin Controllers
use App\Http\Controllers\Api\BroadcastController;
use App\Http\Controllers\Api\SystemConfigController;
// App Controllers
use App\Http\Controllers\Api\Web\ActivityLogController;
use App\Http\Controllers\Api\Web\BackupController;
use App\Http\Controllers\Api\Web\DashboardController;
use App\Http\Controllers\Api\Web\NotificationController;
use App\Http\Controllers\Api\Web\SessionController;
use App\Http\Controllers\Api\Web\StaffController;
use App\Http\Controllers\Api\Web\StoreController;
use App\Http\Controllers\Api\Web\StorePaymentAccountController;
use App\Http\Controllers\Api\Web\SubscriptionController;
use Illuminate\Support\Facades\Route;

Route::prefix('v1')->group(function () {
    // Public Routes. Laravel 11+ has no default `throttle:api` floor, so each
    // one carries its own named limiter. See AGENTS.md for this whole block.
    Route::middleware('throttle:public-read')->group(function () {
        Route::get('/system-configs/{key}', [SystemConfigController::class, 'show']);
        // Serves the marketing Downloads page, which is anonymous by
        // definition - see docs/DOWNLOADS_MANIFEST.md.
        Route::get('/downloads/manifest', [\App\Http\Controllers\Api\Public\DownloadsController::class, 'manifest']);
        Route::get('/announcements', [BroadcastController::class, 'index']);
    });
    Route::middleware('throttle:public-write')->group(function () {
        Route::post('/support', [\App\Http\Controllers\Api\Web\FeedbackController::class, 'store']);
    });
    Route::middleware('throttle:auth')->group(function () {
        Route::post('/login', [AuthController::class, 'login']);
        Route::post('/register', [AuthController::class, 'register']);
        Route::post('/forgot-password', [AuthController::class, 'forgotPassword']);
        Route::post('/reset-password', [AuthController::class, 'resetPassword']);
        Route::post('/verify-email', [AuthController::class, 'verifyEmail']);
        Route::post('/resend-verification', [AuthController::class, 'resendVerification']);
    });
    // Own (more generous) limiter: this fires automatically on every
    // /admin/login and /admin/* mount to check for an existing session, not
    // just on a real login attempt - sharing the 5/min `auth` bucket let
    // background checks starve real logins. See the 'session-refresh'
    // limiter in AppServiceProvider.
    Route::middleware('throttle:session-refresh')->group(function () {
        // Cookie-authenticated (no bearer token - the admin panel's access
        // token is memory-only and doesn't survive a reload). See AuthController.
        Route::post('/admin/session/refresh', [AuthController::class, 'refreshAdminSession']);
    });
    // Own (more generous) limiter: one impersonation round trip is already 6
    // handoff calls from a single IP, which the 5/min `auth` limiter would
    // starve. See the 'handoff' limiter in AppServiceProvider.
    Route::middleware('throttle:till-session')->group(function () {
        Route::post('/app/admin-till-session', [\App\Http\Controllers\Api\App\AdminTillSessionController::class, 'create']);
    });
    Route::middleware('throttle:till-session-end')->group(function () {
        Route::post('/app/admin-till-session/end', [\App\Http\Controllers\Api\App\AdminTillSessionController::class, 'end']);
        Route::post('/app/admin-till-session/server-time', [\App\Http\Controllers\Api\App\AdminTillSessionController::class, 'serverTime']);
    });
    Route::middleware('throttle:relink')->group(function () {
        Route::post('/app/relink-code/consume', [\App\Http\Controllers\Api\App\TillRelinkController::class, 'consume']);
    });
    Route::middleware('throttle:handoff')->group(function () {
        Route::post('/auth/handoff', [AuthHandoffController::class, 'create']);
        Route::post('/auth/handoff/consume', [AuthHandoffController::class, 'consume']);
        Route::post('/auth/demo-link/consume', [\App\Http\Controllers\Api\DemoLinkController::class, 'consume'])->middleware('throttle:demo-slug');
        Route::post('/auth/demo-link/peek', [\App\Http\Controllers\Api\DemoLinkController::class, 'peek'])->middleware('throttle:demo-slug');
    });
    // Documented via App\OpenApi\ClosureRoutes (swagger-php doesn't scan inline
    // closure docblocks; see that file for why).
    Route::get('/health', function (\Illuminate\Http\Request $request, \App\Services\Admin\AdminMaintenanceService $maintenance) {
        $body = ['status' => 'ok', 'timestamp' => now()];

        // Opt-in: every till hits this endpoint to anchor its clock, and the
        // schema comparison costs two queries plus a migrations-dir scan.
        if ($request->boolean('schema')) {
            $body['schema_current'] = $maintenance->migrationStatus()['pending_count'] === 0;
        }

        return response()->json($body);
    });

    // Client-side error telemetry - must stay public since it needs to report
    // failures that happen before login (e.g. the system-config fetch on app boot).
    Route::middleware('throttle:client-error-log')->group(function () {
        Route::post('/logs/client-error', [ActivityLogController::class, 'logClientError']);
    });

    // Tracking Routes
    Route::post('/track/download', [\App\Http\Controllers\Api\TrackController::class, 'download']);

    // Public Storefront. Every route here is unauthenticated and Laravel 11
    // applies no default `throttle:api` floor, so each one carries its own
    // named limiter (defined in AppServiceProvider): generous on the reads,
    // tight on order placement, separate again for the step that spends the
    // platform's Paystack quota.
    Route::middleware('throttle:storefront-read')->group(function () {
        Route::get('/storefront-slugs', [\App\Http\Controllers\Api\Public\StorefrontController::class, 'slugs']);
        Route::get('/storefront/{store_slug}', [\App\Http\Controllers\Api\Public\StorefrontController::class, 'show']);
        Route::get('/storefront/{store_slug}/logo', [\App\Http\Controllers\Api\Public\StorefrontController::class, 'logo'])->middleware('cache.headers:public;max_age=86400;etag');
        Route::get('/storefront/{store_slug}/services', [\App\Http\Controllers\Api\Public\StorefrontServicesController::class, 'index']);
        Route::get('/storefront/{store_slug}/products', [\App\Http\Controllers\Api\Public\StorefrontController::class, 'products']);
        Route::get('/storefront/{store_slug}/orders/{identifier}', [\App\Http\Controllers\Api\Public\StorefrontController::class, 'trackOrder']);
    });
    // Step 1 of the online-payment flow: mints the payment reference
    // server-side and reserves it for this cart/store. Throttled on its own
    // (unlike the rest of the storefront): it's an unauthenticated endpoint
    // that makes an outbound call to Paystack on every hit, so it's the one
    // place a stranger can spend the platform's provider quota.
    Route::middleware('throttle:storefront-checkout')->group(function () {
        Route::post('/storefront/{store_slug}/checkout/initialize', [\App\Http\Controllers\Api\Public\StorefrontController::class, 'initializeCheckout']);
    });
    Route::middleware('throttle:storefront-order')->group(function () {
        Route::post('/storefront/{store_slug}/checkout', [\App\Http\Controllers\Api\Public\StorefrontController::class, 'checkout']);
        Route::post('/storefront/{store_slug}/prescriptions', [\App\Http\Controllers\Api\Public\StorefrontController::class, 'uploadPrescription']);
    });

    // Called by .github/workflows/deploy-web.yml once a storefront rebuild has
    // actually shipped; authenticated by a shared secret header, not Sanctum
    // (the workflow has no user). See RebuildStorefrontIfDirty.
    Route::middleware('throttle:storefront-read')->group(function () {
        Route::post('/internal/storefront/rebuild-complete', [\App\Http\Controllers\Api\Internal\StorefrontRebuildController::class, 'complete']);
    });

    // Webhooks (Public)
    Route::middleware('throttle:webhooks')->group(function () {
        Route::post('/webhooks/paystack', [\App\Http\Controllers\Api\Web\PaymentController::class, 'handlePaystack']);
        Route::post('/webhooks/flutterwave', [\App\Http\Controllers\Api\Web\PaymentController::class, 'handleFlutterwave']);
    });

    // Protected Routes
    Route::middleware(['auth:sanctum', 'account_status', \App\Http\Middleware\EnsureEmailIsVerified::class])->group(function () {
        Route::middleware('throttle:60,1')->group(function () {
            Route::post('/logout', [AuthController::class, 'logout']);
            Route::get('/user', [AuthController::class, 'user']);
            Route::get('/account-manager', [\App\Http\Controllers\Api\AccountManagerController::class, 'show']);
            Route::post('/refresh', [AuthController::class, 'refresh']);
            Route::prefix('profile')->group(function () {
                Route::post('/update', [AuthController::class, 'updateProfile']);
                Route::post('/set-pin', [AuthController::class, 'updatePin']);
                Route::post('/change-password', [AuthController::class, 'changePassword']);
                Route::post('/request-deletion', [AuthController::class, 'requestDeletion']);
                Route::post('/cancel-deletion', [AuthController::class, 'cancelDeletion']);
            });

            Route::post('/app/relink-code', [\App\Http\Controllers\Api\App\TillRelinkController::class, 'create']);

            Route::prefix('sessions')->group(function () {
                Route::get('/', [SessionController::class, 'index']);
                Route::post('/revoke-all', [SessionController::class, 'revokeAll']);
                Route::delete('/{id}', [SessionController::class, 'destroy']);
                Route::put('/{id}/name', [SessionController::class, 'rename']);
            });

            // --- WEB DASHBOARD ROUTES ---
            Route::prefix('dashboard')->group(function () {
                Route::get('/summary', [DashboardController::class, 'summary']);
                Route::get('/stats', [DashboardController::class, 'stats']);
                Route::get('/widget-snapshot', [DashboardController::class, 'widgetSnapshot']);
                Route::get('/branches-today', [\App\Http\Controllers\Api\Web\BranchesTodayController::class, 'index']);
                Route::post('/reset', [DashboardController::class, 'resetData']);
                Route::post('/send-summary', [\App\Http\Controllers\Api\StoreSummaryController::class, 'sendSummary'])->middleware('subscription:web_dashboard');
            });
            Route::get('/alerts', [NotificationController::class, 'index']);
            Route::post('/alerts/read-all', [NotificationController::class, 'markAllAsRead']);
            Route::post('/alerts/{id}/read', [NotificationController::class, 'markAsRead']);

            // Purchase Orders
            Route::get('/purchase-orders', [\App\Http\Controllers\Api\App\PurchaseOrderController::class, 'index']);

            Route::apiResource('staff', StaffController::class)->middleware(['permission:manage_staff', 'subscription']);
            Route::get('stores/check-slug', [StoreController::class, 'checkSlug']);
            Route::get('stores/{store}/payment-banks', [StorePaymentAccountController::class, 'paymentBanks']);
            Route::post('stores/{store}/payment-account/resolve', [StorePaymentAccountController::class, 'resolvePaymentAccount'])
                ->middleware('throttle:bank-account-resolve');
            Route::post('stores/{store}/payment-account', [StorePaymentAccountController::class, 'createPaymentAccount']);
            Route::apiResource('stores', StoreController::class);

            Route::prefix('subscription')->group(function () {
                Route::get('/status', [SubscriptionController::class, 'status']);
                Route::post('/verify-license', [SubscriptionController::class, 'verifyLicense']);
                Route::middleware('billing')->group(function () {
                    Route::post('/validate-coupon', [SubscriptionController::class, 'validateCoupon']);
                    Route::post('/pay', [SubscriptionController::class, 'initiatePayment']);
                    Route::post('/verify', [SubscriptionController::class, 'verifyPayment']);
                    Route::get('/billing-history', [SubscriptionController::class, 'billingHistory']);
                    Route::get('/referral-stats', [SubscriptionController::class, 'getReferralStats']);
                });
            });

            // Backups
            Route::prefix('backups')->middleware('subscription')->group(function () {
                Route::post('/upload', [BackupController::class, 'upload']);
                Route::get('/', [BackupController::class, 'list']);
                Route::get('/{backup}/download', [BackupController::class, 'download']);
            });

            // Activity Logs
            Route::get('/logs', [ActivityLogController::class, 'index'])->middleware(['permission:view_reports', 'subscription']);

            // Publicly accessible within authenticated session (for impersonation return)
            Route::post('/admin/restore-session', [AdminStoreController::class, 'restoreSession']);

            Route::middleware(['permission:manage_platform', 'subscription'])->prefix('admin')->group(function () {
                // Self-service only: admin_id always comes from the authenticated
                // caller, never from input, so no admin can mint a credential that
                // acts as another admin.
                Route::get('/till-codes/mine', [\App\Http\Controllers\Api\Admin\AdminTillCodeController::class, 'mine']);
                // Deliberately super_admin-only and audited: see the spec's
                // "Super-admin visibility" section for why codes are recoverable.
                Route::get('/till-codes/all', [\App\Http\Controllers\Api\Admin\AdminTillCodeController::class, 'all'])
                    ->middleware('role:super_admin');
                Route::post('/till-codes', [\App\Http\Controllers\Api\Admin\AdminTillCodeController::class, 'issue']);
                Route::delete('/till-codes/{id}', [\App\Http\Controllers\Api\Admin\AdminTillCodeController::class, 'revoke']);

                // super_admin-only actions (stricter than the group's manage_platform
                // permission, which platform_admin/agent can also hold) get the
                // check via route middleware instead of a per-method guard clause.
                Route::get('/summary', [AdminPlatformController::class, 'summary'])->middleware('role:super_admin');
                Route::get('/stores', [AdminStoreController::class, 'stores'])->middleware('permission:view_platform_data');
                Route::post('/stores', [AdminStoreController::class, 'registerStore']);
                // Must stay above /stores/{id}: a literal segment registered after
                // the wildcard would be swallowed by it.
                Route::get('/stores/export', [\App\Http\Controllers\Api\Admin\AdminListExportController::class, 'stores'])->middleware(['role:super_admin', 'throttle:admin-list-export']);
                Route::get('/stores/registered-by-me', [AdminStoreController::class, 'storesRegisteredByMe'])
                    ->middleware('permission:create_accounts');
                Route::get('/stores/{id}', [AdminStoreController::class, 'storeDetail'])->middleware('permission:view_platform_data');
                Route::get('/stores/{id}/activity', [\App\Http\Controllers\Api\Admin\AdminStoreActivityController::class, 'index'])->middleware('permission:view_platform_data');
                Route::put('/stores/{id}', [\App\Http\Controllers\Api\Admin\AdminStoreProfileController::class, 'update'])->middleware('role:super_admin');
                Route::post('/stores/{id}/suspend', [AdminStoreController::class, 'suspendStore'])->middleware('permission:manage_account_status');
                Route::post('/stores/{id}/unsuspend', [AdminStoreController::class, 'unsuspendStore'])->middleware('permission:manage_account_status');
                Route::post('/stores/{id}/mark-demo', [AdminStoreController::class, 'markStoreDemo'])->middleware('role:super_admin');
                Route::post('/stores/{id}/unmark-demo', [AdminStoreController::class, 'unmarkStoreDemo'])->middleware('role:super_admin');
                Route::put('/stores/{id}/storefront', [\App\Http\Controllers\Api\Admin\AdminStoreStorefrontController::class, 'update'])->middleware('permission:manage_account_status');
                Route::put('/stores/{id}/storefront/theme', [\App\Http\Controllers\Api\Admin\AdminStoreStorefrontController::class, 'updateTheme'])->middleware('role:super_admin');
                Route::put('/stores/{id}/storefront/settings', [\App\Http\Controllers\Api\Admin\AdminStoreStorefrontController::class, 'updateSettings'])->middleware('role:super_admin');
                Route::post('/storefront/rebuild', [\App\Http\Controllers\Api\Admin\AdminStoreStorefrontController::class, 'rebuild'])->middleware('role:super_admin');
                Route::get('/storefront/pro-presets', [\App\Http\Controllers\Api\Admin\AdminStorefrontPresetController::class, 'show'])->middleware('role:super_admin');
                Route::put('/storefront/pro-presets', [\App\Http\Controllers\Api\Admin\AdminStorefrontPresetController::class, 'update'])->middleware('role:super_admin');
                Route::post('/stores/{id}/grant-trial', [AdminStoreController::class, 'grantTrial'])->middleware('permission:grant_trials');
                Route::post('/stores/{id}/activate-plan', [AdminStoreController::class, 'activatePlan'])->middleware('permission:grant_trials');
                Route::get('/stores/{id}/plan-schedule', [\App\Http\Controllers\Api\Admin\AdminPlanScheduleController::class, 'forStore'])->middleware('permission:grant_trials');
                Route::post('/stores/{id}/end-trial', [\App\Http\Controllers\Api\Admin\AdminPlanScheduleController::class, 'endStoreTrial'])->middleware('permission:grant_trials');
                Route::get('/stores/{id}/referral-reward-preview', [\App\Http\Controllers\Api\Admin\AdminReferralRewardController::class, 'forStore'])->middleware('permission:grant_trials');
                Route::get('/stores/{id}/billing-history', [AdminStoreController::class, 'billingHistory'])->middleware('permission:view_platform_revenue');
                Route::get('/stores/{id}/purge-preview', [AdminStoreDeletionController::class, 'purgePreview'])->middleware('role:super_admin');
                Route::delete('/stores/{id}/purge', [AdminStoreDeletionController::class, 'purgeStore'])->middleware('role:super_admin');
                Route::delete('/stores/{id}', [AdminStoreDeletionController::class, 'archiveStore'])->middleware('role:super_admin');
                Route::post('/stores/{id}/restore', [AdminStoreDeletionController::class, 'restoreStore'])->middleware('role:super_admin');
                Route::post('/users/{id}/grant-trial', [AdminUserController::class, 'grantUserTrial'])->middleware('permission:grant_trials');
                Route::post('/users/{id}/activate-plan', [AdminUserController::class, 'activateUserPlan'])->middleware('permission:grant_trials');
                Route::get('/users/{id}/plan-schedule', [\App\Http\Controllers\Api\Admin\AdminPlanScheduleController::class, 'forUser'])->middleware('permission:grant_trials');
                Route::post('/users/{id}/end-trial', [\App\Http\Controllers\Api\Admin\AdminPlanScheduleController::class, 'endUserTrial'])->middleware('permission:grant_trials');
                Route::get('/users/{id}/referral-reward-preview', [\App\Http\Controllers\Api\Admin\AdminReferralRewardController::class, 'forUser'])->middleware('permission:grant_trials');
                Route::prefix('catalog')->middleware(['role:super_admin', 'can:manage,App\Models\Catalog\CatalogProduct'])->group(function () {
                    Route::get('/', [\App\Http\Controllers\Api\Admin\AdminCatalogController::class, 'index']);
                    Route::get('/missing-counts', [\App\Http\Controllers\Api\Admin\AdminCatalogController::class, 'missingCounts']);
                    Route::get('/possible-matches', [\App\Http\Controllers\Api\Admin\AdminCatalogController::class, 'possibleMatches']);
                    Route::post('/families/merge', [\App\Http\Controllers\Api\Admin\AdminCatalogController::class, 'mergeFamilies']);
                    Route::post('/variants/merge', [\App\Http\Controllers\Api\Admin\AdminCatalogController::class, 'mergeVariants']);
                    Route::get('/families/{id}', [\App\Http\Controllers\Api\Admin\AdminCatalogController::class, 'show'])->whereUuid('id');
                    Route::patch('/families/{id}', [\App\Http\Controllers\Api\Admin\AdminCatalogController::class, 'overrideFamily'])->whereUuid('id');
                    Route::patch('/variants/{id}', [\App\Http\Controllers\Api\Admin\AdminCatalogController::class, 'overrideVariant'])->whereUuid('id');
                    Route::post('/families/{id}/archive', [\App\Http\Controllers\Api\Admin\AdminCatalogController::class, 'archiveFamily'])->whereUuid('id');
                    Route::post('/variants/{id}/archive', [\App\Http\Controllers\Api\Admin\AdminCatalogController::class, 'archiveVariant'])->whereUuid('id');
                    Route::get('/decisions/recent', [\App\Http\Controllers\Api\Admin\AdminCatalogDecisionController::class, 'recent']);
                    Route::post('/decisions', [\App\Http\Controllers\Api\Admin\AdminCatalogDecisionController::class, 'store']);
                    Route::delete('/decisions/{id}', [\App\Http\Controllers\Api\Admin\AdminCatalogDecisionController::class, 'destroy'])->whereUuid('id');
                    Route::post('/decisions/bulk', [\App\Http\Controllers\Api\Admin\AdminCatalogBulkDecisionController::class, 'store']);
                    Route::delete('/decisions/batches/{batchId}', [\App\Http\Controllers\Api\Admin\AdminCatalogBulkDecisionController::class, 'destroy'])->whereUuid('batchId');
                    Route::get('/data', [\App\Http\Controllers\Api\Admin\AdminCatalogRunController::class, 'data']);
                    Route::post('/runs', [\App\Http\Controllers\Api\Admin\AdminCatalogRunController::class, 'start']);
                    Route::post('/runs/{id}/step', [\App\Http\Controllers\Api\Admin\AdminCatalogRunController::class, 'step'])->whereUuid('id');
                    Route::post('/export', [\App\Http\Controllers\Api\Admin\AdminCatalogExportController::class, 'store'])->middleware('throttle:catalog-export');
                });
                Route::get('/users', [AdminUserController::class, 'users'])->middleware('permission:view_platform_data');
                Route::get('/users/export', [\App\Http\Controllers\Api\Admin\AdminListExportController::class, 'users'])->middleware(['role:super_admin', 'throttle:admin-list-export']);
                Route::get('/users/{id}', [\App\Http\Controllers\Api\Admin\AdminUserDetailController::class, 'show'])->middleware('permission:view_platform_data');
                Route::get('/users/{id}/permissions', [AdminUserController::class, 'effectivePermissions'])->middleware('role:super_admin');
                Route::get('/users/{id}/devices', [AdminUserController::class, 'devices'])->middleware('permission:view_platform_data');
                Route::post('/users', [AdminUserController::class, 'createPlatformAdmin'])->middleware('role:super_admin');
                Route::get('/health', [AdminPlatformController::class, 'health'])->middleware('permission:view_platform_health');
                Route::get('/errors', [AdminPlatformController::class, 'errors'])->middleware('permission:view_platform_health');
                Route::get('/subscriptions/lifecycle', [\App\Http\Controllers\Api\Admin\AdminSubscriptionController::class, 'lifecycle'])->middleware('permission:view_subscriptions');
                Route::get('/subscriptions/{bucket}', [\App\Http\Controllers\Api\Admin\AdminSubscriptionController::class, 'bucket'])->middleware('permission:view_subscriptions');
                Route::get('/sync/health', [\App\Http\Controllers\Api\Admin\AdminSyncHealthController::class, 'summary'])->middleware('permission:view_platform_health');
                Route::get('/sync/stores/{id}', [\App\Http\Controllers\Api\Admin\AdminSyncHealthController::class, 'store'])->middleware('permission:view_platform_health');
                Route::get('/stores/{id}/stock-divergence', [\App\Http\Controllers\Api\Admin\AdminSyncHealthController::class, 'stockDivergence'])->middleware('permission:view_platform_health');
                Route::delete('/stores/{id}/stock-divergence/{deviceId}', [\App\Http\Controllers\Api\Admin\AdminSyncHealthController::class, 'deleteStockReport'])->middleware('role:super_admin');
                Route::put('/stores/{id}/devices/{deviceId}/nickname', [\App\Http\Controllers\Api\Admin\AdminSyncHealthController::class, 'renameDevice'])->middleware('role:super_admin');
                Route::get('/stores/{id}/table-agreement', [\App\Http\Controllers\Api\Admin\AdminSyncHealthController::class, 'tableAgreement'])->middleware('permission:view_platform_health');
                Route::delete('/stores/{id}/table-agreement/{deviceId}', [\App\Http\Controllers\Api\Admin\AdminSyncHealthController::class, 'deleteTableReport'])->middleware('role:super_admin');

                Route::get('/stores/{id}/queue-state', [\App\Http\Controllers\Api\Admin\AdminSyncHealthController::class, 'queueState'])->middleware('permission:view_platform_health');
                Route::get('/stores/{id}/sync-devices', [\App\Http\Controllers\Api\Admin\AdminSyncHealthController::class, 'syncDevices'])->middleware('permission:view_platform_health');
                Route::delete('/stores/{id}/sync-devices/{deviceId}', [\App\Http\Controllers\Api\Admin\AdminSyncHealthController::class, 'forgetSyncDevice'])->middleware('role:super_admin');
                // Acting ON a customer device is super_admin-only and never
                // delegatable — see laravel-server/AGENTS.md.
                Route::get('/stores/{id}/sync-commands', [\App\Http\Controllers\Api\Admin\AdminSyncCommandController::class, 'index'])->middleware('role:super_admin');
                Route::post('/stores/{id}/sync-commands', [\App\Http\Controllers\Api\Admin\AdminSyncCommandController::class, 'store'])->middleware('role:super_admin');

                Route::get('/maintenance/migrations', [\App\Http\Controllers\Api\Admin\AdminMaintenanceController::class, 'migrations'])->middleware('role:super_admin');
                Route::post('/maintenance/migrations/run', [\App\Http\Controllers\Api\Admin\AdminMaintenanceController::class, 'runMigrations'])->middleware('role:super_admin');
                Route::post('/maintenance/roles/sync', [\App\Http\Controllers\Api\Admin\AdminMaintenanceController::class, 'syncRoles'])->middleware('role:super_admin');
                Route::get('/maintenance/backup', [\App\Http\Controllers\Api\Admin\AdminMaintenanceController::class, 'backupStatus'])->middleware('role:super_admin');
                Route::post('/maintenance/backup/run', [\App\Http\Controllers\Api\Admin\AdminMaintenanceController::class, 'runBackup'])->middleware('role:super_admin');
                Route::put('/maintenance/backup/schedule', [\App\Http\Controllers\Api\Admin\AdminMaintenanceController::class, 'updateBackupSchedule'])->middleware('role:super_admin');

                Route::get('/trends', [\App\Http\Controllers\Api\Admin\AdminTrendsController::class, 'index'])->middleware('permission:view_platform_revenue');
                Route::get('/downloads/manifest', [AdminPlatformController::class, 'downloadsManifest'])->middleware('role:super_admin');
                Route::get('/client/version', [AdminPlatformController::class, 'clientVersion'])->middleware('role:super_admin');
                Route::put('/users/{id}', [AdminUserController::class, 'updateUser'])->middleware('role:super_admin');
                Route::delete('/users/{id}', [AdminUserController::class, 'deleteUser'])->middleware('role:super_admin');
                Route::post('/users/{id}/deactivate', [AdminUserController::class, 'deactivateUser'])->middleware('permission:manage_account_status');
                Route::post('/users/{id}/reactivate', [AdminUserController::class, 'reactivateUser'])->middleware('permission:manage_account_status');
                Route::post('/users/{id}/reset-password', [AdminUserController::class, 'forcePasswordReset'])->middleware(['permission:reset_user_passwords', 'throttle:admin-password-reset']);
                Route::post('/users/{id}/notify', [AdminUserController::class, 'notifyUser'])->middleware('permission:send_notifications');
                Route::post('/users/bulk-notify', [AdminUserController::class, 'bulkNotify'])->middleware('permission:send_notifications');
                Route::get('/search', [AdminPlatformController::class, 'search'])->middleware('role:super_admin');
                Route::get('/activity-logs', [AdminPlatformController::class, 'activityLogs'])->middleware('permission:view_platform_data');
                Route::get('/activity-feed', [\App\Http\Controllers\Api\Admin\AdminActivityFeedController::class, 'index'])->middleware('permission:view_platform_data');
                Route::get('/my-referrals', [AdminUserController::class, 'myReferrals']);
                Route::get('/referral-code/check', [AdminUserController::class, 'checkReferralCode']);
                Route::post('/referral-code', [AdminUserController::class, 'updateReferralCode']);
                Route::post('/stores/{id}/impersonate', [AdminStoreController::class, 'impersonateStore'])->middleware('permission:impersonate_store');
                Route::post('/stores/{id}/relink-code', [\App\Http\Controllers\Api\Admin\AdminStoreRelinkController::class, 'generate'])->middleware('permission:impersonate_store');
                Route::get('/stores/{id}/demo-link', [\App\Http\Controllers\Api\Admin\AdminStoreDemoLinkController::class, 'show'])->middleware(['permission:impersonate_store', 'throttle:admin-demo-link']);
                Route::post('/stores/{id}/demo-link', [\App\Http\Controllers\Api\Admin\AdminStoreDemoLinkController::class, 'generate'])->middleware(['permission:impersonate_store', 'throttle:admin-demo-link']);
                Route::post('/stores/{id}/onboarding-link', [\App\Http\Controllers\Api\Admin\AdminStoreDemoLinkController::class, 'onboarding'])->middleware('permission:impersonate_store');
                Route::put('/stores/{id}/account-manager', [AdminStoreController::class, 'updateAccountManager'])->middleware('role:super_admin');
                Route::put('/stores/{id}/referrer', [AdminStoreController::class, 'updateReferrer'])->middleware('role:super_admin');
                Route::get('/account-managers', [AdminStoreController::class, 'accountManagerCandidates'])->middleware('role:super_admin');
                Route::get('/roles', [AdminRoleController::class, 'index'])->middleware('role:super_admin');
                Route::post('/roles', [AdminRoleController::class, 'store'])->middleware('role:super_admin');
                Route::put('/roles/{role}/permissions', [AdminRoleController::class, 'updatePermissions'])->middleware('role:super_admin');
                Route::delete('/roles/{role}', [AdminRoleController::class, 'destroy'])->middleware('role:super_admin');
                Route::put('/users/{id}/permission-overrides', [AdminRoleController::class, 'updateUserPermissionOverrides'])->middleware('role:super_admin');

                // Email Templates
                Route::apiResource('email-templates', \App\Http\Controllers\Api\Admin\EmailTemplateController::class)
                    ->only(['index', 'show', 'update'])
                    ->middleware('role:super_admin');

                // Feedback
                Route::get('/feedback', [\App\Http\Controllers\Api\Web\FeedbackController::class, 'index'])->middleware('role:super_admin');
                Route::post('/feedback/{id}/status', [\App\Http\Controllers\Api\Web\FeedbackController::class, 'updateStatus'])->middleware('role:super_admin');

                // Broadcasts
                Route::prefix('announcements')->middleware(['permission:send_notifications'])->group(function () {
                    Route::get('/', [BroadcastController::class, 'adminIndex']);
                    Route::post('/preview-email', [BroadcastController::class, 'previewEmail']);
                    Route::post('/test-email', [BroadcastController::class, 'sendTestEmail']);
                    Route::post('/', [BroadcastController::class, 'store']);
                    Route::put('/{id}', [BroadcastController::class, 'update']);
                    Route::patch('/{id}/toggle', [BroadcastController::class, 'toggle']);
                    Route::delete('/{id}', [BroadcastController::class, 'destroy']);
                });

                // Emails
                Route::post('/mail/send', [MailController::class, 'send'])->middleware('role:super_admin');
                Route::post('/mail/preview', [MailController::class, 'preview'])->middleware('role:super_admin');
                Route::post('/mail/test', [MailController::class, 'sendTest'])->middleware('role:super_admin');
                Route::get('/mail/recipient-count', [MailController::class, 'recipientCount'])->middleware('role:super_admin');

                // System Configs
                Route::put('/system-configs/{key}', [SystemConfigController::class, 'update'])->middleware('role:super_admin');

                // Revenue (Marketing > Revenue tab)
                Route::get('/marketing/revenue', [\App\Http\Controllers\Api\Admin\RevenueController::class, 'overview'])->middleware('permission:view_platform_revenue');

                // Coupons
                Route::middleware('role:super_admin')->group(function () {
                    Route::get('/coupons', [\App\Http\Controllers\Api\Admin\CouponController::class, 'index']);
                    Route::post('/coupons', [\App\Http\Controllers\Api\Admin\CouponController::class, 'store']);
                    Route::put('/coupons/{coupon}', [\App\Http\Controllers\Api\Admin\CouponController::class, 'update']);
                    Route::put('/coupons/{coupon}/toggle', [\App\Http\Controllers\Api\Admin\CouponController::class, 'toggleActive']);
                    Route::get('/coupons/{coupon}/usages', [\App\Http\Controllers\Api\Admin\CouponController::class, 'usages']);
                    Route::delete('/coupons/{coupon}', [\App\Http\Controllers\Api\Admin\CouponController::class, 'destroy']);
                });

                // Referrals
                // The read endpoints stay on the group's manage_platform check:
                // agents legitimately review their own referral pipeline there.
                // Adjusting credit balances and rewriting the reward settings are
                // a different matter - an agent holding manage_platform could
                // otherwise award themselves credits.
                Route::get('/referrals/summary', [\App\Http\Controllers\Api\Admin\ReferralController::class, 'getSummary']);
                Route::get('/referrals', [\App\Http\Controllers\Api\Admin\ReferralController::class, 'getReferrals']);
                Route::get('/referrals/transactions', [\App\Http\Controllers\Api\Admin\ReferralController::class, 'getTransactions']);
                Route::post('/referrals/adjust-credits', [\App\Http\Controllers\Api\Admin\ReferralController::class, 'adjustCredits'])->middleware('role:super_admin');
                Route::get('/referrals/settings', [\App\Http\Controllers\Api\Admin\ReferralController::class, 'getSettings'])->middleware('role:super_admin');
                Route::put('/referrals/settings', [\App\Http\Controllers\Api\Admin\ReferralController::class, 'updateSettings'])->middleware('role:super_admin');
            });
            // --- APP / TERMINAL ROUTES ---
            Route::prefix('app')->middleware('subscription')->group(function () {
                // Online Orders
                Route::get('/online-orders', [\App\Http\Controllers\Api\OnlineOrderController::class, 'index']);
                Route::post('/online-orders/{id}/ready', [\App\Http\Controllers\Api\OnlineOrderController::class, 'markReady']);
                Route::post('/online-orders/{id}/fulfill', [\App\Http\Controllers\Api\OnlineOrderController::class, 'markFulfilled']);
                require __DIR__.'/app-online-orders.php';

                // Staff email pre-check
                Route::get('/staff/email-available', [\App\Http\Controllers\Api\App\StaffEmailController::class, 'available'])->middleware('permission:manage_staff');

                // Storefront look (owner only)
                Route::get('/storefront-settings', [\App\Http\Controllers\Api\App\StorefrontSettingsController::class, 'show']);
                Route::put('/storefront-settings', [\App\Http\Controllers\Api\App\StorefrontSettingsController::class, 'update']);
                Route::post('/storefront/rebuild', [\App\Http\Controllers\Api\App\StorefrontOwnerRebuildController::class, 'store'])->middleware('throttle:storefront-owner-rebuild');
                Route::post('/storefront/opt-in', [\App\Http\Controllers\Api\App\StorefrontOptInController::class, 'store']);

                // Audit Sessions (Multi-Till Cloud Backing)
                Route::get('/audit-sessions/active', [\App\Http\Controllers\Api\App\AuditSessionController::class, 'active']);
                Route::post('/audit-sessions', [\App\Http\Controllers\Api\App\AuditSessionController::class, 'start']);
                Route::post('/audit-sessions/{session}/heartbeat', [\App\Http\Controllers\Api\App\AuditSessionController::class, 'heartbeat']);
                Route::post('/audit-sessions/{session}/sync-items', [\App\Http\Controllers\Api\App\AuditSessionController::class, 'syncItems']);
                Route::post('/audit-sessions/{session}/takeover', [\App\Http\Controllers\Api\App\AuditSessionController::class, 'takeover']);
                Route::post('/audit-sessions/{session}/complete', [\App\Http\Controllers\Api\App\AuditSessionController::class, 'complete']);
                Route::post('/audit-sessions/{session}/abandon', [\App\Http\Controllers\Api\App\AuditSessionController::class, 'abandon']);

                Route::get('/product-images/config', [\App\Http\Controllers\Api\App\ProductImageController::class, 'config']);
                Route::middleware('throttle:product-images')->group(function () {
                    Route::post('/products/{product}/image/presign', [\App\Http\Controllers\Api\App\ProductImageController::class, 'presign']);
                    Route::post('/products/{product}/image/confirm', [\App\Http\Controllers\Api\App\ProductImageController::class, 'confirm']);
                    Route::delete('/products/{product}/image', [\App\Http\Controllers\Api\App\ProductImageController::class, 'destroy']);
                });
            });
        });

        Route::prefix('app/catalog/nafdac')->middleware('throttle:sync')->group(function () {
            Route::get('/', [\App\Http\Controllers\Api\App\NafdacCatalogController::class, 'index']);
            Route::get('/barcode-lookup', [\App\Http\Controllers\Api\App\NafdacCatalogController::class, 'lookupBarcodeQuery']);
            Route::get('/barcode/{barcode}', [\App\Http\Controllers\Api\App\NafdacCatalogController::class, 'lookupBarcode'])->where('barcode', '.*');
            Route::post('/barcode-link', [\App\Http\Controllers\Api\App\NafdacCatalogController::class, 'linkBarcode']);
        });

        Route::prefix('app/sync')->middleware(['sync_timing', 'subscription', 'throttle:sync'])->group(function () {
            Route::post('/push', [SyncController::class, 'push']);
            Route::post('/pull', [SyncController::class, 'pull']);
            Route::get('/counts', [SyncController::class, 'counts']);
            Route::get('/peer-freshness', [SyncController::class, 'peerFreshness']);
            Route::post('/reconcile-quantities', [SyncController::class, 'reconcileQuantities']);
        });

    });
});
