import { useCallback, type Dispatch, type SetStateAction } from "react";
import { apiClient } from "@/lib/api/client";
import { withNetworkRetry } from "@/lib/api/retry-on-network-error";
import { clearImpersonatedSession } from "@/lib/utils/impersonation";
import { setStoredUser } from "@/lib/storage-keys";
import type { User } from "@/lib/context/auth-context";
import { failureMessage, holdCloudToken, type CloudLinkResult } from "@/lib/cloud-link-pending";

export type { CloudLinkResult } from "@/lib/cloud-link-pending";

interface CloudLinkState {
  user: User | null;
  setUser: Dispatch<SetStateAction<User | null>>;
  setIsCloudLinked: (linked: boolean) => void;
  setIsImpersonating: (impersonating: boolean) => void;
}

export function useCloudLink({ user, setUser, setIsCloudLinked, setIsImpersonating }: CloudLinkState) {
  const adoptCloudToken = useCallback(
    (token: string) => {
      apiClient.setToken(token);
      setIsCloudLinked(true);
      // A credentialed cloud link is by definition not a superadmin handoff, and it replaces whatever token an impersonated session was carrying.
      // Rationale: docs/CLIENT_LIB_COMMENTS.md#line-context-auth-context-tsx-L762
      clearImpersonatedSession();
      setIsImpersonating(false);
    },
    [setIsCloudLinked, setIsImpersonating],
  );

  const linkCloudAccount = useCallback(
    async (email: string, password: string): Promise<CloudLinkResult> => {
      try {
        if (user?.email && user.email.toLowerCase() !== email.toLowerCase()) {
          return {
            success: false,
            message: `Account mismatch. This device is already linked to ${user.email}. Please use that account.`,
          };
        }

        const response = await withNetworkRetry(() => apiClient.login(email, password));
        if (!response.token) {
          return { success: false, message: "Invalid credentials" };
        }
        return holdCloudToken(response.token, response.user?.store_id, email, () => {
          adoptCloudToken(response.token);
          if (user) {
            const updatedUser = { ...user, email };
            setUser(updatedUser);
            setStoredUser(updatedUser);
          }
          return { success: true, message: "Cloud account linked successfully!" };
        }).check();
      } catch (e) {
        return { success: false, message: failureMessage(e) };
      }
    },
    [user, setUser, adoptCloudToken],
  );

  const linkWithRelinkCode = useCallback(
    async (code: string): Promise<CloudLinkResult> => {
      try {
        const response = await apiClient.consumeRelinkCode(code.trim().toUpperCase());
        if (!response.token) {
          return { success: false, message: "Invalid or expired code." };
        }
        return holdCloudToken(response.token, response.store_id, response.user?.email ?? "the store owner's account", () => {
          adoptCloudToken(response.token);
          return { success: true, message: "Till re-linked to DumosRx Cloud!" };
        }).check();
      } catch (e) {
        return { success: false, message: failureMessage(e) };
      }
    },
    [adoptCloudToken],
  );

  return { linkCloudAccount, linkWithRelinkCode, linkWithToken: adoptCloudToken };
}
