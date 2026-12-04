<?php

namespace App\Services\Referral;

use App\Models\ReferralCreditTransaction;
use App\Models\Subscription;
use App\Models\SystemConfig;
use App\Models\User;

class ReferralRewardService
{
    /**
     * @return array{eligible: bool, reason: ?string, referrer_name: ?string, reward_percentage: float}
     */
    public function preview(User $user, ?Subscription $subscription = null): array
    {
        $config = SystemConfig::getVal('referral_program', []) ?: [];
        $reason = $this->ineligibilityReason($user, $config, $subscription);

        return [
            'eligible' => $reason === null,
            'reason' => $reason,
            'referrer_name' => $user->referredBy?->name,
            'reward_percentage' => (float) ($config['reward_percentage'] ?? 10.0),
        ];
    }

    public function award(User $user, Subscription $subscription, float $paidAmount, string $planName): ?ReferralCreditTransaction
    {
        $preview = $this->preview($user, $subscription);
        $rewardAmount = $paidAmount * ($preview['reward_percentage'] / 100);
        $referrer = $user->referredBy;

        if (! $preview['eligible'] || ! $referrer || $rewardAmount <= 0) {
            return null;
        }

        if (ReferralCreditTransaction::where('subscription_id', $subscription->id)->exists()) {
            return null;
        }

        return $referrer->addCredits(
            $rewardAmount,
            'Referral reward from '.$user->name.' subscribing to '.$planName,
            $user->id,
            'earned',
            $subscription->id,
        );
    }

    private function ineligibilityReason(User $user, array $config, ?Subscription $subscription): ?string
    {
        if (! $user->referred_by_id || ! $user->referredBy) {
            return 'This account has no referrer.';
        }

        if (! ($config['enabled'] ?? false)) {
            return 'The referral program is disabled.';
        }

        if ($subscription?->is_trial) {
            return 'Trial subscriptions never earn a referral reward.';
        }

        $priorPaid = Subscription::where('user_id', $user->id)
            ->where('is_trial', false)
            ->when($subscription, fn ($query) => $query->where('id', '!=', $subscription->id))
            ->exists();

        if (($config['reward_trigger'] ?? 'recurring') === 'first' && $priorPaid) {
            return 'The reward is only paid on the first paid subscription, and this account already has one.';
        }

        return null;
    }
}
