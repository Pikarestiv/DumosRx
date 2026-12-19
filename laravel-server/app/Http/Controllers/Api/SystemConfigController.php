<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\SystemConfig;
use App\Services\Storefront\StorefrontEntitlements;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;
use OpenApi\Attributes as OA;

class SystemConfigController extends Controller
{
    /** The only keys show() serves without a super_admin token.
     * Adding one: see "The other unauthenticated surface" in AGENTS.md. */
    private const PUBLIC_KEYS = [
        'subscription_plans',
        'global_suggestions',
        'require_email_verification',
        'public_registration_enabled',
        'smartsupp_key',
        'social_links',
    ];

    #[OA\Get(
        path: '/system-configs/{key}',
        summary: 'Get a platform configuration value by key',
        description: 'Public, no auth required, but only for the keys on the public allow-list (subscription_plans, global_suggestions, require_email_verification, public_registration_enabled, smartsupp_key, social_links). Any other key is 404 for everyone except a super_admin bearer token. subscription_plans also carries a computed, never-stored `storefront_entitlements` map keyed by plan.',
        tags: ['System Config'],
        parameters: [new OA\Parameter(name: 'key', in: 'path', required: true, schema: new OA\Schema(type: 'string'))],
        responses: [
            new OA\Response(response: 200, description: 'Value (null if the key doesn\'t exist)', content: new OA\JsonContent(properties: [
                new OA\Property(property: 'success', type: 'boolean'),
                new OA\Property(property: 'data', description: 'Arbitrary JSON value'),
            ])),
            new OA\Response(response: 404, description: 'The key is not publicly readable, or does not exist', content: new OA\JsonContent(properties: [
                new OA\Property(property: 'success', type: 'boolean'),
                new OA\Property(property: 'message', type: 'string'),
            ])),
        ],
    )]
    public function show(Request $request, $key)
    {
        // Route is outside auth:sanctum (it answers before login), so the
        // token is resolved explicitly rather than by middleware.
        $caller = $request->user('sanctum');
        $isPrivileged = $caller && $caller->hasRole('super_admin');

        if (! $isPrivileged && ! in_array($key, self::PUBLIC_KEYS, true)) {
            return response()->json([
                'success' => false,
                'message' => 'Configuration not found',
            ], 404);
        }

        $value = SystemConfig::getVal($key, null);

        if ($key === 'subscription_plans' && is_array($value)) {
            $value['storefront_entitlements'] = app(StorefrontEntitlements::class)->forEveryPlan($value);
        }

        return response()->json([
            'success' => true,
            'data' => $value,
        ]);
    }

    /** Highest price, in naira, this endpoint will store for a plan tier.
     * Mirrors MAX_PLAN_PRICE in web/components/admin/views/plan-tier-card.tsx. */
    private const MAX_PLAN_PRICE = 100000000;

    #[OA\Put(
        path: '/admin/system-configs/{key}',
        summary: 'Set a platform configuration value',
        tags: ['System Config'],
        security: [['sanctum' => []]],
        parameters: [new OA\Parameter(name: 'key', in: 'path', required: true, schema: new OA\Schema(type: 'string'))],
        requestBody: new OA\RequestBody(required: true, content: new OA\JsonContent(
            required: ['value'],
            properties: [new OA\Property(property: 'value', description: 'Arbitrary JSON value')],
        )),
        responses: [
            new OA\Response(response: 200, description: 'Updated', content: new OA\JsonContent(properties: [
                new OA\Property(property: 'success', type: 'boolean'),
                new OA\Property(property: 'message', type: 'string'),
                new OA\Property(property: 'data', description: 'The new value'),
            ])),
            new OA\Response(response: 401, ref: '#/components/responses/Unauthorized'),
            new OA\Response(response: 422, ref: '#/components/responses/ValidationError'),
        ],
    )]
    public function update(Request $request, $key)
    {
        $validated = $request->validate([
            'value' => 'present',
        ]);

        if ($key === config('storefront_entitlements.pro_allowed_presets_key')) {
            throw ValidationException::withMessages(['value' => 'Change the Pro storefront presets from Storefront presets in the admin panel, so the change is checked and logged.']);
        }

        if ($key === 'subscription_plans' && is_array($validated['value'])) {
            unset($validated['value']['storefront_entitlements']);
        }

        // This endpoint stores arbitrary JSON for arbitrary keys, so there is
        // no single schema to validate. `subscription_plans` is the one key
        // that carries money, though, and the superadmin plan editor was the
        // only thing standing between a cleared price field and a live ₦0 (or
        // negative) paid tier. Validate that key specifically.
        if ($key === 'subscription_plans') {
            $this->validatePlanPricing($request);
        }

        // The one platform-wide commission rate on every storefront sale
        // (semantics and cap rationale: laravel-server/AGENTS.md).
        if ($key === 'storefront_platform_fee_percentage') {
            $request->validate([
                'value' => 'required|numeric|min:0|max:50',
            ]);
        }

        $config = SystemConfig::setVal($key, $validated['value']);

        // Paystack bakes percentage_charge in at subaccount creation, so
        // existing ones need SyncSubaccountFeeRates to pick the new rate up.
        if ($key === 'storefront_platform_fee_percentage') {
            DB::table('stores')
                ->whereNotNull('paystack_subaccount_code')
                ->update(['paystack_fee_dirty_at' => now()]);
        }

        return response()->json([
            'success' => true,
            'message' => 'Configuration updated successfully',
            'data' => $config->value,
        ]);
    }

    /**
     * Schema check for the price fields inside the `subscription_plans` blob.
     *
     * Shape (see SystemConfigSeeder): value.tiers.<free|starter|pro|
     * enterprise>.{price_monthly, price_yearly, active, limits, features}.
     */
    private function validatePlanPricing(Request $request): void
    {
        $request->validate([
            'value' => 'required|array',
            'value.tiers' => 'required|array',
            'value.tiers.*.price_monthly' => 'required|numeric|min:0|max:'.self::MAX_PLAN_PRICE,
            'value.tiers.*.price_yearly' => 'required|numeric|min:0|max:'.self::MAX_PLAN_PRICE,
            'value.trial_days' => 'sometimes|integer|min:1|max:365',
            'value.tiers.*.limits.staff' => 'sometimes|integer|min:-1',
            'value.tiers.*.limits.stores' => 'sometimes|integer|min:-1',
        ]);

        $this->rejectZeroTierLimits($request);

        // min:0 above stops a negative price; this stops the other half of the
        // same bug - an *active, non-free* tier published at ₦0, which is what
        // `Number("") === 0` produced when the price field was cleared.
        foreach ((array) $request->input('value.tiers', []) as $tierKey => $tier) {
            if ($tierKey === 'free' || ! is_array($tier)) {
                continue;
            }
            if (! ($tier['active'] ?? false)) {
                continue;
            }

            foreach (['price_monthly', 'price_yearly'] as $field) {
                if ((float) ($tier[$field] ?? 0) <= 0) {
                    throw ValidationException::withMessages([
                        "value.tiers.{$tierKey}.{$field}" => "The {$tierKey} plan is active, so its {$field} must be greater than 0.",
                    ]);
                }
            }
        }
    }

    /**
     * A staff/store limit of 0 is never a real entitlement - it is what a
     * cleared number field used to publish. -1 means unlimited.
     */
    private function rejectZeroTierLimits(Request $request): void
    {
        foreach ((array) $request->input('value.tiers', []) as $tierKey => $tier) {
            if (! is_array($tier) || ! is_array($tier['limits'] ?? null)) {
                continue;
            }

            foreach (['staff', 'stores'] as $field) {
                if (array_key_exists($field, $tier['limits']) && (int) $tier['limits'][$field] === 0) {
                    throw ValidationException::withMessages([
                        "value.tiers.{$tierKey}.limits.{$field}" => "The {$tierKey} plan's {$field} limit must be -1 (unlimited) or at least 1.",
                    ]);
                }
            }
        }
    }
}
