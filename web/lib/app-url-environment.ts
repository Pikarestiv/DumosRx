import { getBaseURL } from "@/lib/api/base-client";
import { getAppURL, PRODUCTION_APP_URL } from "@/lib/constants";
import { getCurrentEnvironmentName } from "@/components/ui/server-selector";

export const isProductionApi = () => getCurrentEnvironmentName(getBaseURL()) === "Production Server";

const canonical =(url: string) => url.trim().replace(/\/+$/, "");

/** A non-production API session whose app links resolve to the production app. See docs/ADMIN_IMPERSONATION.md. */
export function appUrlEnvironmentMismatch(): { apiEnv: string; appUrl: string } | null {
  const apiEnv = getCurrentEnvironmentName(getBaseURL());
  const appUrl = getAppURL();

  if (apiEnv === "Production Server" || canonical(appUrl) !== PRODUCTION_APP_URL) return null;
  return { apiEnv, appUrl };
}
