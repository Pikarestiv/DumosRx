"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";

import { toHostPath } from "@/lib/storefront-host";

export function SubdomainUrlCleaner() {
  const pathname = usePathname();

  useEffect(() => {
    const { pathname: path, search, hash, hostname } = window.location;
    const clean = toHostPath(path, hostname);
    if (clean !== path) window.history.replaceState(null, "", clean + search + hash);
  }, [pathname]);

  return null;
}
