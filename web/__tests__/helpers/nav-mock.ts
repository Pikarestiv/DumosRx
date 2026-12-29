import * as React from "react";

export const nav = {
  url: "",
  pushes: [] as string[],
  listeners: new Set<() => void>(),
  replace(next: string) {
    nav.url = next.includes("?") ? next.slice(next.indexOf("?") + 1) : "";
    nav.listeners.forEach((l) => l());
  },
};

export const navigationMock = () => ({
  useSearchParams: () => {
    const s = React.useSyncExternalStore(
      (cb) => {
        nav.listeners.add(cb);
        return () => nav.listeners.delete(cb);
      },
      () => nav.url,
      () => nav.url,
    );
    return new URLSearchParams(s);
  },
  useRouter: () => ({ replace: (u: string) => nav.replace(u), push: (u: string) => {
      nav.pushes.push(u);
      nav.replace(u);
    } }),
  usePathname: () => "/admin/products",
});
