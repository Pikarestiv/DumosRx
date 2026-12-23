"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { toast } from "sonner";
import { hasUnsavedWork, reloadAfterFlush } from "@/lib/utils/reload-guard";
import { toastTiming } from "@/lib/utils/toast-timing";
// Side-effect import only:
// Rationale: docs/CLIENT_COMMENTS.md#line-components-pwa-registrar-tsx-L5
import "@/lib/hooks/use-install-prompt";
import { isDevelopment } from "@/lib/constants";

const UPDATE_REMINDER_MS = 15 * 60 * 1000;
const UPDATE_TOAST_ID = "app-update-ready";

// sw.js calls skipWaiting()/clients.claim() unconditionally on every install, so a new deploy's worker takes over an alrea…
// Rationale: docs/CLIENT_COMMENTS.md#line-components-pwa-registrar-tsx-L12
let hasPromptedForUpdate = false;

export function PwaRegistrar() {
  const pathname = usePathname();
  const lastPathname = useRef(pathname);
  const updateDeferred = useRef(false);

  useEffect(() => {
    if (lastPathname.current === pathname) return;
    lastPathname.current = pathname;
    if (updateDeferred.current && !hasUnsavedWork()) reloadAfterFlush();
  }, [pathname]);

  useEffect(() => {
    // precache-manifest.json is a build artifact that never exists under
    // `next dev` - see docs/FIXED_BUGS.md for why registering here 404s.
    if (isDevelopment) return;
    if (!("serviceWorker" in navigator)) return;

    // On a brand-new install (no prior service worker for this origin at all) there is no controller yet at page load; clients…
    // Rationale: docs/CLIENT_COMMENTS.md#line-components-pwa-registrar-tsx-L32
    const hadControllerAtLoad = !!navigator.serviceWorker.controller;

    const register = () => {
      navigator.serviceWorker
        .register("/sw.js")
        .then((registration) => {
          // This SPA's routing is entirely client-side once loaded, so a terminal left open across a shift (or, installed, across da…
          // Rationale: docs/CLIENT_COMMENTS.md#line-components-pwa-registrar-tsx-L45
          registration.update().catch(() => {});
          const handleVisibility = () => {
            if (document.visibilityState === "visible") {
              registration.update().catch(() => {});
            }
          };
          document.addEventListener("visibilitychange", handleVisibility);
        })
        .catch((err) => {
          console.error("Service worker registration failed", err);
        });
    };

    // On a warm load (e.g. served from the HTTP cache) `window` can fire "load" before this effect commits, so the listener be…
    // Rationale: docs/CLIENT_COMMENTS.md#line-components-pwa-registrar-tsx-L66
    let cleanup: (() => void) | undefined;
    if (document.readyState === "complete") {
      register();
    } else {
      window.addEventListener("load", register);
      cleanup = () => window.removeEventListener("load", register);
    }

    let reminder: ReturnType<typeof setTimeout> | undefined;
    const later = () => {
      updateDeferred.current = true;
      clearTimeout(reminder);
      reminder = setTimeout(showUpdateNotice, UPDATE_REMINDER_MS);
    };
    const showUpdateNotice = () => {
      toast("A new version is ready", {
        id: UPDATE_TOAST_ID,
        description: "Update now, or pick Later and it updates when you next change page.",
        ...toastTiming(Infinity),
        action: { label: "Update now", onClick: reloadAfterFlush },
        cancel: { label: "Later", onClick: later },
        onDismiss: later,
        classNames: { toast: "flex-wrap", content: "basis-full", actionButton: "mt-1", cancelButton: "mt-1" },
      });
    };

    const handleControllerChange = () => {
      if (!hadControllerAtLoad) return;
      if (hasPromptedForUpdate) return;
      hasPromptedForUpdate = true;
      showUpdateNotice();
    };
    navigator.serviceWorker.addEventListener("controllerchange", handleControllerChange);

    return () => {
      cleanup?.();
      clearTimeout(reminder);
      navigator.serviceWorker.removeEventListener("controllerchange", handleControllerChange);
    };
  }, []);

  return null;
}
