<?php

namespace App\Http\Middleware;

use App\Services\SubscriptionService;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class CheckSubscription
{
    /**
     * Handle an incoming request.
     *
     * @param  \Closure(\Illuminate\Http\Request): (\Symfony\Component\HttpFoundation\Response)  $next
     */
    public function handle(Request $request, Closure $next, ?string $feature = null): Response
    {
        $user = $request->user();

        if (! $user) {
            return $next($request);
        }

        // Super Admin bypasses all checks
        if ($user->hasRole('super_admin')) {
            return $next($request);
        }

        $subscriptionService = app(SubscriptionService::class);
        $owner = $subscriptionService->getSubscriptionOwner($user);

        // If a specific feature is requested
        if ($feature) {
            if (! $subscriptionService->hasFeature($user, $feature)) {
                return response()->json([
                    'success' => false,
                    'message' => "The '{$feature}' feature is not available on your current plan. Please upgrade.",
                    'code' => 'UPGRADE_REQUIRED',
                ], 403);
            }
        }

        return $next($request);
    }
}
