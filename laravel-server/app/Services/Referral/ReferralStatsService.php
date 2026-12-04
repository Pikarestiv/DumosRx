<?php

namespace App\Services\Referral;

use App\Models\ReferralCreditTransaction;
use App\Models\User;
use Illuminate\Support\Collection;

class ReferralStatsService
{
    public const REFERRAL_LIMIT = 50;

    public function forUser(User $user): array
    {
        $upline = $user->referredBy()->with('store')->first();

        $referralsQuery = User::where('referred_by_id', $user->id);

        return [
            'referral_code' => $user->referral_code,
            'referral_credits' => (float) $user->referral_credits,
            'referred_by' => $upline ? ['name' => $upline->name, 'store_name' => $upline->store?->name] : null,
            'referrals' => $this->referrals($user, (clone $referralsQuery)),
            'referrals_total' => $referralsQuery->count(),
            'transactions' => $this->transactions($user),
        ];
    }

    private function referrals(User $user, $query): Collection
    {
        $rewards = ReferralCreditTransaction::where('user_id', $user->id)
            ->whereIn('type', ['earned', 'admin_adjustment'])
            ->whereNotNull('referred_user_id')
            ->groupBy('referred_user_id')
            ->selectRaw('referred_user_id, SUM(amount) as total')
            ->pluck('total', 'referred_user_id');

        return $query
            ->with(['store', 'subscriptions' => fn ($q) => $q->where('status', 'active')->where('end_date', '>', now())])
            ->orderBy('created_at', 'desc')
            ->limit(self::REFERRAL_LIMIT)
            ->get()
            ->map(fn (User $referred) => [
                'id' => $referred->id,
                'name' => $referred->name,
                'store_name' => $referred->store ? $referred->store->name : 'N/A',
                'created_at' => $referred->created_at,
                'status' => $referred->subscriptions->isNotEmpty() ? 'active' : 'pending',
                'plan_status' => $this->planStatus($referred),
                'reward_earned' => round((float) ($rewards[$referred->id] ?? 0), 2),
            ]);
    }

    private function planStatus(User $referred): string
    {
        if ($referred->subscriptions->contains(fn ($sub) => ! $sub->is_trial)) {
            return 'paid';
        }

        return $referred->subscriptions->isNotEmpty() ? 'trial' : 'none';
    }

    private function transactions(User $user): Collection
    {
        return ReferralCreditTransaction::where('user_id', $user->id)
            ->with('referredUser')
            ->orderBy('created_at', 'desc')
            ->get()
            ->each(function (ReferralCreditTransaction $txn) {
                $txn->setAttribute('referred_user_name', $txn->referredUser?->name);
                $txn->unsetRelation('referredUser');
            });
    }
}
