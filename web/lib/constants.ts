import { resolveAppOverride } from "./api/server-environments";

export const APP_NAME = "DumosRx";
export const APP_VERSION = "v0.0.43"; // DumosRx current version (update when bumping version)
export const GITHUB_REPO = "Pikarestiv/DumosRx";

export const WEB_APP_URL = process.env.NEXT_PUBLIC_WEB_APP_URL || "https://dumosrx.com";
export const WEB_APP_HOST = new URL(WEB_APP_URL).host.replace(/^www\./, "");
export const WEB_APP_DASHBOARD_URL = process.env.NEXT_PUBLIC_WEB_APP_DASHBOARD_URL || "https://app.dumosrx.com/dashboard";
export const PRODUCTION_APP_URL = "https://app.dumosrx.com";
export const APP_URL = process.env.NEXT_PUBLIC_APP_URL || PRODUCTION_APP_URL;

const APP_URL_STORAGE_KEY = "dumos_app_url";

export const getAppURL = () => {
  if (typeof window === "undefined") return APP_URL;

  return resolveAppOverride(localStorage.getItem(APP_URL_STORAGE_KEY), {
    isProduction: process.env.NODE_ENV === "production",
    fallback: APP_URL,
  });
};

export const setAppURL = (url: string) => {
  if (typeof window === "undefined") return;
  if (url) {
    localStorage.setItem(APP_URL_STORAGE_KEY, url);
  } else {
    localStorage.removeItem(APP_URL_STORAGE_KEY);
  }
};
export const STOREFRONT_BASE_URL = process.env.NEXT_PUBLIC_STOREFRONT_BASE_URL || "dumosrx.com/s";
export const SYSTEM_EMAIL = "system-logs@dumosrx.com";
export const SUPPORT_EMAIL = "support@dumosrx.com";
export const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || "https://api.dumosrx.com/api/v1";
export const DOWNLOAD_URL = process.env.NEXT_PUBLIC_DOWNLOAD_URL || "https://downloads.dumosrx.com";
export const SENTRY_ISSUES_URL =
  process.env.NEXT_PUBLIC_SENTRY_ISSUES_URL ||
  "https://sentry.io/organizations/dumos-technologies/issues/";

export const TRIAL_DURATIONS = [
  "1 day",
  "3 days",
  "7 days",
  "14 days",
  "21 days",
  "1 month",
  "3 months",
  "6 months",
  "1 year"
];
