import { useState } from "react";
import { toast } from "sonner";
import { useStoreDemoLinkMutation, useStoreOnboardingLinkMutation } from "@/lib/api/admin-hooks-stores";
import { useGenerateStoreRelinkCodeMutation } from "@/lib/api/admin-hooks-till-codes";
import { useResetUserPasswordMutation } from "@/lib/api/admin-hooks-users";
import { getAppURL } from "@/lib/constants";
import { appUrlEnvironmentMismatch } from "@/lib/app-url-environment";
import type { AdminStoreSummary } from "@/lib/types/admin";

export type SignInOption = "link" | "demo" | "code" | "password";

export type SignInResult =
  | { kind: "link"; url: string; expiresAt: string | null; mismatch: string | null }
  | { kind: "code"; code: string; expiresAt: string }
  | { kind: "password"; email: string };

export interface SignInPermissions {
  canImpersonate: boolean;
  canResetPasswords: boolean;
}

export function signInOptions(store: AdminStoreSummary, { canImpersonate, canResetPasswords }: SignInPermissions): SignInOption[] {
  const options: SignInOption[] = [];
  if (canImpersonate) options.push(store.is_demo ? "demo" : "link", "code");
  if (canResetPasswords && store.owner_id) options.push("password");
  return options;
}

function linkResult(key: string, expiresInSeconds?: number): SignInResult {
  const mismatch = appUrlEnvironmentMismatch();
  return {
    kind: "link",
    url: `${getAppURL()}/start#key=${encodeURIComponent(key)}`,
    expiresAt: expiresInSeconds ? new Date(Date.now() + expiresInSeconds * 1000).toISOString() : null,
    mismatch: mismatch
      ? `This link points at production (${mismatch.appUrl}), but you're on ${mismatch.apiEnv}, where it will not work. Set the App URL under "Server Config" first.`
      : null,
  };
}

const FAILURE_TITLES: Record<SignInOption, string> = {
  link: "Could not make the sign-in link",
  demo: "Could not get the demo link",
  code: "Could not make the code",
  password: "Could not send the reset link",
};

export function useHelpSignIn(store: AdminStoreSummary | null, permissions: SignInPermissions) {
  const options = store ? signInOptions(store, permissions) : [];
  const [picked, setPicked] = useState<SignInOption | null>(null);
  const [result, setResult] = useState<SignInResult | null>(null);
  const [linkMinutes, setLinkMinutes] = useState<number | null>(null);
  const onboardingLink = useStoreOnboardingLinkMutation();
  const demoLink = useStoreDemoLinkMutation();
  const relinkCode = useGenerateStoreRelinkCodeMutation();
  const resetPassword = useResetUserPasswordMutation();

  const option = picked && options.includes(picked) ? picked : (options[0] ?? null);
  const isPending = onboardingLink.isPending || demoLink.isPending || relinkCode.isPending || resetPassword.isPending;

  const issue = async (kind: SignInOption, mint: () => Promise<SignInResult>) => {
    if (isPending) return;
    try {
      setResult(await mint());
    } catch (err) {
      toast.error(FAILURE_TITLES[kind], { description: (err instanceof Error && err.message) || "Please try again." });
    }
  };

  const make = (regenerate = false) => {
    if (!store || !option) return;
    const run: Record<SignInOption, () => Promise<SignInResult>> = {
      link: async () => {
        const { key, expires_in } = await onboardingLink.mutateAsync(store.id);
        setLinkMinutes(Math.round(expires_in / 60));
        return linkResult(key, expires_in);
      },
      demo: async () => linkResult((await demoLink.mutateAsync({ id: store.id, regenerate })).key),
      code: async () => {
        const { code, expires_at } = await relinkCode.mutateAsync(store.id);
        return { kind: "code", code, expiresAt: expires_at };
      },
      password: async () => {
        const res = await resetPassword.mutateAsync({ id: store.owner_id as string, storeId: store.id });
        return { kind: "password", email: res?.email || store.email || "" };
      },
    };
    void issue(option, run[option]);
  };

  return {
    options,
    option,
    result,
    linkMinutes,
    isPending,
    pick: (next: SignInOption) => {
      setPicked(next);
      setResult(null);
    },
    make,
    clear: () => {
      setPicked(null);
      setResult(null);
    },
  };
}
