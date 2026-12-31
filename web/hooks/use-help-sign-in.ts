import { useEffect, useRef, useState } from "react";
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
  if (store.owner_id === null) return options;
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

interface IssuedResult {
  storeId: string;
  option: SignInOption;
  value: SignInResult;
}

export function useHelpSignIn(store: AdminStoreSummary | null, permissions: SignInPermissions, preset?: SignInOption) {
  const options = store ? signInOptions(store, permissions) : [];
  const [picked, setPicked] = useState<SignInOption | null>(null);
  const [issued, setIssued] = useState<IssuedResult | null>(null);
  const [linkMinutes, setLinkMinutes] = useState<number | null>(null);
  const session = useRef(0);
  const inFlight = useRef<number | null>(null);
  const onboardingLink = useStoreOnboardingLinkMutation();
  const demoLink = useStoreDemoLinkMutation();
  const relinkCode = useGenerateStoreRelinkCodeMutation();
  const resetPassword = useResetUserPasswordMutation();

  useEffect(() => () => {
    session.current += 1;
  }, []);

  const fallback = preset && options.includes(preset) ? preset : (options[0] ?? null);
  const option = picked && options.includes(picked) ? picked : fallback;
  const result = issued && issued.storeId === store?.id && issued.option === option ? issued.value : null;
  const isPending = onboardingLink.isPending || demoLink.isPending || relinkCode.isPending || resetPassword.isPending;

  const forget = () => {
    session.current += 1;
    setIssued(null);
  };

  const issue = async (storeId: string, kind: SignInOption, mint: () => Promise<SignInResult>) => {
    const token = session.current;
    if (inFlight.current === token) return;
    inFlight.current = token;
    try {
      const value = await mint();
      if (token !== session.current) return;
      if (value.kind === "link" && kind === "link" && value.expiresAt) {
        setLinkMinutes(Math.round((new Date(value.expiresAt).getTime() - Date.now()) / 60000));
      }
      setIssued({ storeId, option: kind, value });
    } catch (err) {
      if (token !== session.current) return;
      toast.error(FAILURE_TITLES[kind], { description: (err instanceof Error && err.message) || "Please try again." });
    } finally {
      if (inFlight.current === token) inFlight.current = null;
    }
  };

  const make = (regenerate = false) => {
    if (!store || !option) return;
    const run: Record<SignInOption, () => Promise<SignInResult>> = {
      link: async () => {
        const { key, expires_in } = await onboardingLink.mutateAsync(store.id);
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
    void issue(store.id, option, run[option]);
  };

  return {
    options,
    option,
    result,
    linkMinutes,
    isPending,
    pick: (next: SignInOption) => {
      setPicked(next);
      forget();
    },
    make,
    clear: () => {
      setPicked(null);
      forget();
    },
  };
}
