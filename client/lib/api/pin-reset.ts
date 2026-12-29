import { apiClient } from "@/lib/api/client";
import { logCrash } from "@/lib/utils/error-logger";

const REQUEST_TIMEOUT_MS = 15_000;

export type PinResetResult =
  | { kind: "reset" }
  | { kind: "wrong_password" }
  | { kind: "wrong_account" }
  | { kind: "throttled" }
  | { kind: "unreachable" }
  | { kind: "failed" };

function timeoutSignal(): AbortSignal | undefined {
  return typeof AbortSignal?.timeout === "function"
    ? AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    : undefined;
}

function post(endpoint: string, body: unknown, token?: string) {
  return fetch(`${apiClient.getBaseURL()}${endpoint}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      ...(token && { Authorization: `Bearer ${token}` }),
    },
    body: JSON.stringify(body ?? {}),
    signal: timeoutSignal(),
  });
}

async function signOut(token: string) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await post("/logout", {}, token).catch(() => null);
    if (response?.ok || response?.status === 401) return;
  }
  await logCrash(new Error("PIN reset sign-in was not signed out"), false, { area: "pin-reset" }).catch(() => {});
}

export async function resetPinWithPassword(
  email: string,
  password: string,
  newPin: string,
  expectedUserId: string,
): Promise<PinResetResult> {
  let signIn: Response;
  try {
    // No device_id: /logout's endLineage would otherwise delete this device's own grace token.
    signIn = await post("/login", { email: email.trim(), password, device_name: "PIN reset" });
  } catch {
    return { kind: "unreachable" };
  }

  if (signIn.status === 422) return { kind: "wrong_password" };
  if (signIn.status === 429) return { kind: "throttled" };
  if (!signIn.ok) return { kind: "failed" };

  const body = (await signIn.json().catch(() => null)) as
    | { token?: string; user?: { id?: string } }
    | null;
  const token = body?.token;
  if (!token) return { kind: "failed" };

  try {
    if (String(body?.user?.id ?? "") !== expectedUserId) return { kind: "wrong_account" };

    const saved = await post("/profile/set-pin", { pin: newPin }, token).catch(() => null);
    if (saved?.status === 429) return { kind: "throttled" };
    return saved?.ok ? { kind: "reset" } : { kind: "failed" };
  } finally {
    await signOut(token);
  }
}
