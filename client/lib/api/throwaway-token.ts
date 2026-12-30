import { apiClient } from "@/lib/api/client";
import { logCrash } from "@/lib/utils/error-logger";

const REQUEST_TIMEOUT_MS = 15_000;

function timeoutSignal(): AbortSignal | undefined {
  return typeof AbortSignal?.timeout === "function" ? AbortSignal.timeout(REQUEST_TIMEOUT_MS) : undefined;
}

/** Plain `fetch`, so the body (a password, say) and the token never reach `apiClient`'s request log. */
export function postWithToken(endpoint: string, body: unknown, token?: string) {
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

async function signOut(token: string, area: string, failureMessage: string) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await postWithToken("/logout", {}, token).catch(() => null);
    if (response?.ok || response?.status === 401) return;
  }
  await logCrash(new Error(failureMessage), false, { area }).catch(() => {});
}

/** Signs a token this device will not keep out on the server, in the background: two tries, then a crash report naming only `area`. */
export function revokeThrowawayToken(token: string, area: string, failureMessage: string): Promise<void> {
  return signOut(token, area, failureMessage).catch(() => {});
}
