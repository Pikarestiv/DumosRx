export const RESERVED_SUBDOMAINS: readonly string[] = [
  "api",
  "app",
  "care",
  "dev",
  "downloads",
  "report",
  "www",
  "admin",
  "mail",
  "ftp",
  "cpanel",
  "webmail",
];

const STORE_HOST = /^([a-z0-9-]+)\.dumosrx\.com$/;

export function storeSubdomainLabel(hostname: string | null | undefined): string | null {
  const label = STORE_HOST.exec(hostname ?? "")?.[1];
  return label && !RESERVED_SUBDOMAINS.includes(label) ? label : null;
}

export function currentHostname(): string {
  return typeof window === "undefined" ? "" : window.location.hostname;
}

export function toStorefrontPathname(pathname: string, hostname: string): string {
  const label = storeSubdomainLabel(hostname);
  if (!label || pathname === "/s" || pathname.startsWith("/s/")) return pathname;
  return `/s/${label}${pathname.startsWith("/") ? "" : "/"}${pathname}`;
}

export function toHostPath(path: string, hostname: string): string {
  const label = storeSubdomainLabel(hostname);
  if (!label) return path;
  if (path === `/s/${label}`) return "/";
  return path.startsWith(`/s/${label}/`) ? path.slice(`/s/${label}`.length) : path;
}
