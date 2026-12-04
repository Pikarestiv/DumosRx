import { getBaseURL } from "@/lib/api/base-client";
import { getAppURL, APP_URL } from "@/lib/constants";
import { getCurrentEnvironmentName } from "@/components/ui/server-selector";

/** A non-production API session whose "App URL" override was never set, so app links it builds point at production. See docs/ADMIN_IMPERSONATION.md. */
export function appUrlEnvironmentMismatch(): { apiEnv: string; appUrl: string } | null {
  const apiEnv = getCurrentEnvironmentName(getBaseURL());
  const appUrl = getAppURL();

  if (apiEnv === "Production Server" || appUrl !== APP_URL) return null;
  return { apiEnv, appUrl };
}
