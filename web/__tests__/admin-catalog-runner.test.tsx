import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, renderHook, screen, waitFor } from "@testing-library/react";
import { useCatalogRunner } from "@/lib/hooks/use-catalog-runner";
import { catalogData, catalogRun, mutations, renderUi, request, resetCatalogMocks, row, state } from "./helpers/admin-catalog";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("next/navigation", async () => (await import("./helpers/nav-mock")).navigationMock());

const RUN_ID = "0b6f3f0e-6f5b-4a39-9a2f-3f1d6a7c9e11";
const ANOTHER = "Another window is running this. Press Continue to check again.";
const posts = () => mutations().filter((c) => String(c[0]).includes("catalog/runs"));
const running = (processed: number) => catalogRun({ processed });

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  return renderHook(() => useCatalogRunner(), { wrapper });
}

const tick = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

describe("catalog runner loop", () => {
  beforeEach(() => {
    resetCatalogMocks();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("waits before stepping again when a step returns an unchanged run", async () => {
    state.script = [running(10), running(10), running(10)];
    const { result } = setup();
    await act(async () => {
      void result.current.start("import_nafdac");
    });
    await tick(0);
    expect(posts()).toHaveLength(2);
    await tick(2499);
    expect(posts()).toHaveLength(2);
    await tick(1);
    expect(posts()).toHaveLength(3);
  });

  it("pauses after five unchanged responses with the fixed message and never steps again", async () => {
    state.script = Array.from({ length: 12 }, () => running(10));
    const { result } = setup();
    await act(async () => {
      void result.current.start("import_nafdac");
    });
    await tick(20000);
    expect(posts()).toHaveLength(6);
    expect(result.current.paused).toBe(ANOTHER);
    expect(result.current.isRunning).toBe(false);
    await tick(20000);
    expect(posts()).toHaveLength(6);
  });

  it("resets the unchanged count when progress changes", async () => {
    state.script = [running(10), running(10), running(20), running(30), running(30), running(30)];
    const { result } = setup();
    await act(async () => {
      void result.current.start("import_nafdac");
    });
    await tick(0);
    expect(posts()).toHaveLength(2);
    await tick(2500);
    expect(posts()).toHaveLength(5);
    await tick(2499);
    expect(posts()).toHaveLength(5);
    await tick(1);
    expect(posts()).toHaveLength(6);
  });

  it("sends nothing when unmounted during the wait", async () => {
    state.script = [running(10), running(10), running(10)];
    const { result, unmount } = setup();
    await act(async () => {
      void result.current.start("import_nafdac");
    });
    await tick(0);
    unmount();
    await tick(10000);
    expect(posts()).toHaveLength(2);
  });

  it("stops stepping when unmounted while a step is in flight", async () => {
    let finish: (value: unknown) => void = () => undefined;
    state.script = [running(10)];
    const original = request.getMockImplementation() as NonNullable<ReturnType<typeof request.getMockImplementation>>;
    request.mockImplementation((url: string, init?: { method?: string }) =>
      String(url).includes("/step") ? new Promise((resolve) => { finish = resolve; }) : original(url, init as never),
    );
    const { result, unmount } = setup();
    await act(async () => {
      void result.current.start("import_nafdac");
    });
    await tick(0);
    unmount();
    await act(async () => {
      finish(running(50));
      await vi.advanceTimersByTimeAsync(10000);
    });
    expect(posts()).toHaveLength(2);
  });

  it("auto-resumes the reported active run only once", async () => {
    state.data = catalogData({ active_run: running(10) });
    state.script = [catalogRun({ status: "succeeded", processed: 12000 })];
    setup();
    await tick(0);
    await tick(10000);
    expect(posts()).toHaveLength(1);
    expect(String(posts()[0][0])).toBe(`admin/catalog/runs/${RUN_ID}/step`);
  });

  it("turns a 404 on step into a fixed message and Continue starts a fresh run", async () => {
    state.script = [running(10), { reject: { response: { status: 404, data: { message: "SQLSTATE secret" } } } }];
    const { result } = setup();
    await act(async () => {
      void result.current.start("import_nafdac");
    });
    await tick(0);
    expect(result.current.paused).toBe("This run no longer exists. Start it again.");
    state.script = [catalogRun({ status: "succeeded" })];
    await act(async () => {
      result.current.resume();
    });
    await tick(0);
    expect(String(posts()[2][0])).toBe("admin/catalog/runs");
  });

  it.each([
    [403, "You do not have access to run this."],
    [422, "The server refused this run. Try again later."],
  ])("treats a %s without an error code as terminal with a fixed message", async (status, message) => {
    state.script = [running(10), { reject: { response: { status, data: { message: "SQLSTATE secret" } } } }];
    const { result } = setup();
    await act(async () => {
      void result.current.start("import_nafdac");
    });
    await tick(0);
    expect(result.current.outcome).toEqual({ status: "failed", message, refused: true });
    expect(result.current.paused).toBeNull();
  });
});

describe("catalog panel copy and warnings", () => {
  beforeEach(() => {
    resetCatalogMocks();
    state.list = [row("fam-1", "Panadol")];
  });

  it("warns about incomplete counts when the last rebuild failed", async () => {
    state.data = catalogData({
      last_runs: { import_suggestions: null, import_nafdac: null, refresh: null, reconcile: null, rebuild: { status: "failed", processed: 5, total: 9, error_code: "rebuild_failed", started_at: "2026-12-24T12:00:00Z", finished_at: "2026-12-24T12:01:00Z", summary: null } },
    });
    renderUi();
    expect(await screen.findByText("Matches are being rebuilt. Counts below may be incomplete.")).toBeInTheDocument();
  });

  it("gives Reconcile its own confirm text and Rebuild the archive note", async () => {
    renderUi();
    fireEvent.click(await screen.findByRole("button", { name: "Catalog data" }));
    fireEvent.click(await screen.findByRole("button", { name: "Reconcile stores" }));
    expect(await screen.findByText(/marks products no longer in a store as removed/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "Rebuild matches" }));
    expect(await screen.findByText(/archives auto-created variants and families left without matches/)).toBeInTheDocument();
  });
});
