import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, act, fireEvent, cleanup } from "@testing-library/react";

let currentPath = "/pos";
vi.mock("next/navigation", () => ({
  usePathname: () => currentPath,
}));

const REMINDER_MS = 15 * 60 * 1000;

class FakeServiceWorkerContainer extends EventTarget {
  controller: object | null;
  constructor(controller: object | null) {
    super();
    this.controller = controller;
  }
  register = vi.fn(() => Promise.resolve({ update: () => Promise.resolve() }));
  takeOver() {
    this.controller = {};
    this.dispatchEvent(new Event("controllerchange"));
  }
}

describe("PwaRegistrar asks before applying a new version", () => {
  const reload = vi.fn();
  let sw: FakeServiceWorkerContainer;
  let reloadGuard: typeof import("@/lib/utils/reload-guard");
  let sonner: typeof import("sonner") | undefined;
  const cleanups: (() => void)[] = [];

  const settle = (ms = 0) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
  const notice = () => screen.queryByText("A new version is ready");

  async function mount(hadController = true) {
    sw = new FakeServiceWorkerContainer(hadController ? {} : null);
    Object.defineProperty(navigator, "serviceWorker", { value: sw, configurable: true });
    const { PwaRegistrar } = await import("@/components/pwa-registrar");
    reloadGuard = await import("@/lib/utils/reload-guard");
    sonner = await import("sonner");
    const { Toaster } = sonner;
    const view = render(<><Toaster /><PwaRegistrar /></>);
    await settle();
    return {
      async takeOver() {
        act(() => sw.takeOver());
        await settle();
      },
      async navigate(path: string) {
        currentPath = path;
        view.rerender(<><Toaster /><PwaRegistrar /></>);
        await settle();
      },
      async click(name: string) {
        fireEvent.click(screen.getByRole("button", { name }));
        await settle(1000);
      },
    };
  }

  beforeEach(() => {
    vi.useFakeTimers();
    vi.resetModules();
    currentPath = "/pos";
    reload.mockReset();
    Object.defineProperty(window, "location", {
      value: { ...window.location, reload },
      writable: true,
    });
  });

  afterEach(() => {
    cleanups.splice(0).forEach((fn) => fn());
    act(() => { sonner?.toast.dismiss(); });
    cleanup();
    vi.useRealTimers();
  });

  it("shows a persistent notice instead of reloading when a new worker takes over", async () => {
    const app = await mount();

    await app.takeOver();
    await settle(60 * 60 * 1000);

    expect(notice()).not.toBeNull();
    expect(reload).not.toHaveBeenCalled();
  });

  it("flushes registered saves before reloading when the user picks Update now", async () => {
    const app = await mount();
    const events: string[] = [];
    reload.mockImplementation(() => events.push("reload"));
    cleanups.push(reloadGuard.registerBeforeReload(() => { events.push("saved"); return Promise.resolve(); }));
    await app.takeOver();

    await app.click("Update now");

    expect(events).toEqual(["saved", "reload"]);
  });

  it("hides the notice on Later and brings it back after 15 minutes", async () => {
    const app = await mount();
    await app.takeOver();

    await app.click("Later");
    expect(notice()).toBeNull();

    await settle(REMINDER_MS - 2000);
    expect(notice()).toBeNull();
    await settle(2000);
    expect(notice()).not.toBeNull();
    expect(reload).not.toHaveBeenCalled();
  });

  it("updates on the next page change after Later when nothing is unsaved", async () => {
    const app = await mount();
    await app.takeOver();
    await app.click("Later");

    await app.navigate("/products");

    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("keeps the old page on a page change while unsaved work is registered", async () => {
    const app = await mount();
    await app.takeOver();
    await app.click("Later");
    const unregister = reloadGuard.registerUnsavedWork(() => true);

    await app.navigate("/products");
    expect(reload).not.toHaveBeenCalled();

    unregister();
    await app.navigate("/settings");
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("does not update on a page change when the user has not answered the notice", async () => {
    const app = await mount();
    await app.takeOver();

    await app.navigate("/products");

    expect(reload).not.toHaveBeenCalled();
    expect(notice()).not.toBeNull();
  });

  it("stays silent on a first install, when no worker controlled the page at load", async () => {
    const app = await mount(false);

    await app.takeOver();
    await app.navigate("/products");

    expect(notice()).toBeNull();
    expect(reload).not.toHaveBeenCalled();
  });

  it("shows one notice however many times the controller changes", async () => {
    const app = await mount();
    await app.takeOver();
    await app.click("Later");

    await app.takeOver();
    await app.takeOver();

    expect(notice()).toBeNull();
  });
});
