import { postWithToken as post, revokeThrowawayToken } from "@/lib/api/throwaway-token";

export type PinResetResult =
  | { kind: "reset" }
  | { kind: "wrong_password" }
  | { kind: "wrong_account" }
  | { kind: "throttled" }
  | { kind: "unreachable" }
  | { kind: "failed" };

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
    void revokeThrowawayToken(token, "pin-reset", "PIN reset sign-in was not signed out");
  }
}
