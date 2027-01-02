import { hasPermission } from "@/lib/hooks/use-permissions";
import { DID_YOU_KNOW_TIPS } from "./did-you-know-tips-catalog";

export interface FeatureGateSnapshot {
  canUseProformaQuotes: boolean;
  canUseAuditMode: boolean;
  canUseAdvancedReports: boolean;
  canUseProcurement: boolean;
  canUseExpenses: boolean;
  canUseResellerCommission: boolean;
  canUseAiAssistant: boolean;
  canAccessLoyaltyProgramPlan: boolean;
  canUseEcommerce: boolean;
  canCreateCustomPermissionGroups: boolean;
  canManageMultiStore: boolean;
}

export type DidYouKnowTipAction = "open-assistant";

export interface DidYouKnowTipDefinition {
  id: string;
  title: string;
  description: string;
  permission: string | string[];
  pharmacyOnly?: boolean;
  storeTypes?: readonly string[];
  href?: string;
  action?: DidYouKnowTipAction;
  actionLabel?: string;
  gate?: {
    key: keyof FeatureGateSnapshot;
    planLabel: string;
  };
}

export interface ResolvedDidYouKnowTip extends DidYouKnowTipDefinition {
  isPlanLocked: boolean;
  planBadge: string | null;
}

export { DID_YOU_KNOW_TIPS };

export function selectVisibleDidYouKnowTips(params: {
  user: { role: string; id?: string } | null | undefined;
  permissionGroup: { permissions: string[]; userId?: string } | null | undefined;
  storeType?: string | null;
  gates: FeatureGateSnapshot;
}): ResolvedDidYouKnowTip[] {
  const { user, permissionGroup, storeType, gates } = params;
  if (!user || !user.role) return [];

  return DID_YOU_KNOW_TIPS.filter((tip) => {
    if (tip.pharmacyOnly && storeType !== "pharmacy") return false;
    if (tip.storeTypes && !(storeType && tip.storeTypes.includes(storeType))) return false;
    return hasPermission(user, permissionGroup, tip.permission, "all");
  }).map((tip) => {
    const isPlanLocked = Boolean(tip.gate && !gates[tip.gate.key]);
    return {
      ...tip,
      isPlanLocked,
      planBadge: isPlanLocked && tip.gate ? `Available only on ${tip.gate.planLabel}` : null,
    };
  });
}

export function shuffleDidYouKnowTips<T>(
  tips: readonly T[],
  rng: () => number = Math.random,
): T[] {
  const copy = [...tips];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}
