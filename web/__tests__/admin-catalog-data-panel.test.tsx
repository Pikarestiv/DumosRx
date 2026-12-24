import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, renderHook, screen, waitFor, within } from "@testing-library/react";
import { useCatalogRunner } from "@/lib/hooks/use-catalog-runner";
import { asRole, catalogData, catalogRun, mutations, nav, renderUi, request, resetCatalogMocks, state, row } from "./helpers/admin-catalog";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("next/navigation", async () => (await import("./helpers/nav-mock")).navigationMock());

const SQLSTATE = "SQLSTATE[HY000]: General error: 1205 Lock wait timeout (connection 10.0.4.7)";
const RUN_ID = "0b6f3f0e-6f5b-4a39-9a2f-3f1d6a7c9e11";

const runPosts = () => mutations().filter((c) => String(c[0]).includes("catalog/runs"));
const dataGets = () => request.mock.calls.filter((c) => String(c[0]).endsWith("catalog/data")).length;

async function openPanel() {
  const toggle = await screen.findByRole("button", { name: "Catalog data" });
  if (toggle.getAttribute("aria-expanded") !== "true") fireEvent.click(toggle);
  return screen.findByText("Families");
}

async function runAction(label: string) {
  fireEvent.click(await screen.findByRole("button", { name: label }));
  fireEvent.click(await screen.findByRole("button", { name: "Run" }));
}

describe("catalog data panel", () => {
  beforeEach(() => {
    resetCatalogMocks();
    state.list = [row("fam-1", "Panadol")];
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("shows the counts and each action's last run with a badge and a fixed message", async () => {
    state.data = catalogData({
      last_runs: {
        import_suggestions: null,
        import_nafdac: { status: "succeeded", processed: 12000, total: 12000, error_code: null, started_at: "2026-12-24T10:00:00Z", finished_at: "2026-12-24T10:05:00Z", summary: { records: 12000 } },
        refresh: { status: "failed", processed: 4, total: 5, error_code: "stores_failed", started_at: "2026-12-24T11:00:00Z", finished_at: "2026-12-24T11:02:00Z", summary: { stores: 5, failed_stores: 2 } },
        reconcile: { status: "failed", processed: 0, total: 5, error_code: "refresh_failed", started_at: "2026-12-24T11:00:00Z", finished_at: "2026-12-24T11:02:00Z", summary: null },
        rebuild: { status: "abandoned", processed: 10, total: null, error_code: null, started_at: "2026-12-24T12:00:00Z", finished_at: null, summary: null },
      },
    });
    renderUi();
    await openPanel();
    expect(screen.getByText("4,500")).toBeInTheDocument();
    for (const label of ["Variants", "Observed store products", "Possible matches", "Conflicts", "Unmatched"]) {
      expect(screen.getAllByText(label).length).toBeGreaterThan(0);
    }
    expect(screen.getByText("Succeeded")).toBeInTheDocument();
    expect(screen.getAllByText("Failed")).toHaveLength(2);
    expect(screen.getByText("Abandoned")).toBeInTheDocument();
    expect(screen.getByText("2 stores could not be read")).toBeInTheDocument();
    expect(screen.getByText("Reading the stores failed. Try again.")).toBeInTheDocument();
    expect(screen.getByText("Never run")).toBeInTheDocument();
    expect(screen.getAllByText(/\d{2}\/\d{2}\/2026 \d{2}:\d{2}/, { selector: "span" })).toHaveLength(4);
  });

  it("shows the empty-catalog card for an empty unfiltered catalog and its button opens the panel", async () => {
    state.list = [];
    state.data = catalogData({ counts: { families: 0, variants: 0, observations: 0, possible: 0, conflict: 0, unmatched: 0 } });
    renderUi();
    expect(await screen.findByText("The catalog is empty. Import the NAFDAC list and refresh from your stores to fill it.")).toBeInTheDocument();
    expect(screen.queryByText("No products match these filters")).not.toBeInTheDocument();
    expect(screen.queryByText("Families")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Open Catalog data" }));
    expect(await screen.findByText("Families")).toBeInTheDocument();
  });

  it("keeps the filtered-empty message when filters are active", async () => {
    state.list = [];
    state.data = catalogData({ counts: { families: 0, variants: 0, observations: 0, possible: 0, conflict: 0, unmatched: 0 } });
    nav.url = "search=zzz";
    renderUi();
    expect(await screen.findByText("No products match these filters")).toBeInTheDocument();
    expect(screen.queryByText(/The catalog is empty/)).not.toBeInTheDocument();
  });

  it("keeps the filtered-empty message when the catalog has families", async () => {
    state.list = [];
    renderUi();
    expect(await screen.findByText("No products match these filters")).toBeInTheDocument();
  });

  it("asks for confirmation naming what the action does and posts nothing on cancel", async () => {
    renderUi();
    await openPanel();
    fireEvent.click(screen.getByRole("button", { name: "Refresh from stores" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/never prices or stock, and never changes any store/)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(runPosts()).toHaveLength(0);

    fireEvent.click(screen.getByRole("button", { name: "Rebuild matches" }));
    expect(await screen.findByText(/will be incomplete until it finishes/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.click(await screen.findByRole("button", { name: "Import NAFDAC" }));
    expect(await screen.findByText(/can be undone only from the server command line/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(runPosts()).toHaveLength(0);
  });

  it("starts a run then steps it sequentially until it succeeds, then refreshes the catalog queries", async () => {
    state.script = [
      catalogRun({ processed: 4000 }),
      catalogRun({ processed: 8000 }),
      catalogRun({ processed: 12000, status: "succeeded", finished_at: "2026-12-24T10:05:00Z", summary: { records: 12000 } }),
    ];
    renderUi();
    await openPanel();
    const listGets = () => request.mock.calls.filter((c) => String(c[0]) === "admin/catalog").length;
    const listBefore = listGets();
    await runAction("Import NAFDAC");
    await waitFor(() => expect(runPosts()).toHaveLength(3));
    expect(runPosts().map((c) => [String(c[0]), (c[1] as { body?: unknown }).body])).toEqual([
      ["admin/catalog/runs", { action: "import_nafdac" }],
      [`admin/catalog/runs/${RUN_ID}/step`, undefined],
      [`admin/catalog/runs/${RUN_ID}/step`, undefined],
    ]);
    await waitFor(() => expect(listGets()).toBeGreaterThan(listBefore));
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
  });

  it("starts only one run when start is called twice in the same tick", async () => {
    state.script = [catalogRun({ action: "rebuild", status: "succeeded", processed: 5, total: 5 })];
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    const { result } = renderHook(() => useCatalogRunner(), { wrapper });
    await act(() => {
      void result.current.start("rebuild");
      void result.current.start("rebuild");
      return Promise.resolve();
    });
    await waitFor(() => expect(result.current.isRunning).toBe(false));
    expect(runPosts()).toHaveLength(1);
  });

  it.each([
    ["import_failed", "The import failed. Try again."],
    ["refresh_failed", "Reading the stores failed. Try again."],
    ["rebuild_failed", "Rebuilding matches failed. Try again."],
    ["refresh_disabled", "Refreshing, reconciling and rebuilding are turned off on this server."],
    ["imports_disabled", "Imports are turned off on this server."],
    ["totally_new_code", "The run failed. Try again."],
  ])("shows a fixed message for the failure code %s and keeps actions available", async (code, message) => {
    state.script = [catalogRun({ status: "failed", error_code: code, summary: { message: SQLSTATE } as never })];
    renderUi();
    await openPanel();
    fireEvent.click(screen.getByRole("button", { name: "Import NAFDAC" }));
    const confirm = await screen.findByRole("button", { name: "Run" });
    state.data = catalogData({
      last_runs: { import_suggestions: null, import_nafdac: { status: "failed", processed: 0, total: 1, error_code: code, started_at: "2026-12-24T10:00:00Z", finished_at: "2026-12-24T10:01:00Z", summary: null }, refresh: null, reconcile: null, rebuild: null },
    });
    fireEvent.click(confirm);
    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(screen.queryByText(/SQLSTATE/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Import NAFDAC" })).toBeEnabled();
  });

  it("shows the fixed message for a gate refusal and never the server text", async () => {
    state.script = [{ reject: { response: { status: 422, data: { message: SQLSTATE, error_code: "refresh_disabled" } } } }];
    renderUi();
    await openPanel();
    await runAction("Refresh from stores");
    expect(await screen.findByText("Refreshing, reconciling and rebuilding are turned off on this server.", { selector: "p[role=alert]" })).toBeInTheDocument();
    expect(screen.queryByText(/SQLSTATE/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Refresh from stores" })).toBeEnabled();
  });

  it("never renders server text for an unexpected error", async () => {
    state.script = [catalogRun({ processed: 10 }), { reject: { response: { status: 500, data: { message: SQLSTATE } } } }];
    renderUi();
    await openPanel();
    await runAction("Import NAFDAC");
    expect(await screen.findByText("The run could not continue. Press Continue to try again.")).toBeInTheDocument();
    expect(screen.queryByText(/SQLSTATE/)).not.toBeInTheDocument();
  });

  it("shows Continue after a network error mid-run and resumes the same run id", async () => {
    state.script = [catalogRun({ processed: 4000 }), { reject: new Error("Network Error") }];
    renderUi();
    await openPanel();
    await runAction("Import NAFDAC");
    expect(await screen.findByText("Connection lost. Press Continue to resume.")).toBeInTheDocument();
    state.script = [catalogRun({ processed: 12000, status: "succeeded" })];
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    await waitFor(() => expect(runPosts()).toHaveLength(3));
    expect(String(runPosts()[2][0])).toBe(`admin/catalog/runs/${RUN_ID}/step`);
    await waitFor(() => expect(screen.queryByText(/Connection lost/)).not.toBeInTheDocument());
  });

  it("shows an indeterminate bar with the action name when the total is unknown", async () => {
    state.script = [catalogRun({ processed: 3000, total: null })];
    const original = request.getMockImplementation() as NonNullable<ReturnType<typeof request.getMockImplementation>>;
    renderUi();
    await openPanel();
    request.mockImplementation((url: string, init?: { method?: string }) =>
      String(url).includes("/step") ? new Promise(() => undefined) : original(url, init as never),
    );
    await runAction("Import NAFDAC");
    const bar = await screen.findByRole("progressbar", { name: "Import NAFDAC progress" });
    expect(bar).not.toHaveAttribute("aria-valuenow");
    expect(bar).not.toHaveAttribute("aria-valuetext");
  });

  it("shows a determinate bar with processed of total", async () => {
    state.script = [catalogRun({ processed: 3000, total: 12000 })];
    const original = request.getMockImplementation() as NonNullable<ReturnType<typeof request.getMockImplementation>>;
    renderUi();
    await openPanel();
    request.mockImplementation((url: string, init?: { method?: string }) =>
      String(url).includes("/step") ? new Promise(() => undefined) : original(url, init as never),
    );
    await runAction("Import NAFDAC");
    await screen.findByRole("progressbar", { name: "Import NAFDAC progress" });
    await waitFor(() => expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "25"));
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuetext", "3,000 of 12,000");
    expect(screen.getByText("3,000 of 12,000")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Refresh from stores" })).toBeDisabled();
  });

  it("shows a starting state with no numbers from the previous run until the new run answers", async () => {
    state.script = [catalogRun({ action: "import_suggestions", status: "succeeded", processed: 2771, total: 2771 })];
    renderUi();
    await openPanel();
    await runAction("Import suggestions");
    await waitFor(() => expect(runPosts()).toHaveLength(1));
    await waitFor(() => expect(screen.getByRole("button", { name: "Import NAFDAC" })).toBeEnabled());

    let answer: (value: unknown) => void = () => undefined;
    const original = request.getMockImplementation() as NonNullable<ReturnType<typeof request.getMockImplementation>>;
    request.mockImplementation((url: string, init?: { method?: string }) => {
      if (String(url) === "admin/catalog/runs") return new Promise((resolve) => { answer = resolve; });
      if (String(url).includes("/step")) return new Promise(() => undefined);
      return original(url, init as never);
    });
    await runAction("Import NAFDAC");
    const bar = await screen.findByRole("progressbar", { name: "Import NAFDAC progress" });
    expect(bar).not.toHaveAttribute("aria-valuenow");
    expect(screen.getByText("Starting...")).toBeInTheDocument();
    expect(screen.queryByText(/2,771/)).not.toBeInTheDocument();
    await act(async () => {
      answer(catalogRun({ processed: 6000, total: 12403 }));
    });
    expect(await screen.findByText("6,000 of 12,403")).toBeInTheDocument();
    expect(screen.queryByText("Starting...")).not.toBeInTheDocument();
  });

  it("shows the empty-catalog card from the list when the data request fails", async () => {
    state.list = [];
    const original = request.getMockImplementation() as NonNullable<ReturnType<typeof request.getMockImplementation>>;
    request.mockImplementation((url: string, init?: { method?: string }) =>
      String(url).endsWith("catalog/data") ? Promise.reject({ response: { status: 500, data: { message: SQLSTATE } } }) : original(url, init as never),
    );
    renderUi();
    expect(await screen.findByText(/The catalog is empty/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Open Catalog data" }));
    expect(await screen.findByText("Catalog data could not be loaded.")).toBeInTheDocument();
    expect(screen.queryByText(/SQLSTATE/)).not.toBeInTheDocument();
  });

  it("keeps the filtered-empty message when the data request fails and filters are active", async () => {
    state.list = [];
    nav.url = "search=zzz";
    const original = request.getMockImplementation() as NonNullable<ReturnType<typeof request.getMockImplementation>>;
    request.mockImplementation((url: string, init?: { method?: string }) =>
      String(url).endsWith("catalog/data") ? Promise.reject({ response: { status: 500, data: {} } }) : original(url, init as never),
    );
    renderUi();
    expect(await screen.findByText("No products match these filters")).toBeInTheDocument();
  });

  it("hides refresh, reconcile and rebuild with an explanation when refresh is off", async () => {
    state.data = catalogData({ refresh_enabled: false });
    renderUi();
    await openPanel();
    for (const label of ["Refresh from stores", "Reconcile stores", "Rebuild matches"]) {
      expect(screen.queryByRole("button", { name: label })).not.toBeInTheDocument();
    }
    expect(screen.getByRole("button", { name: "Import NAFDAC" })).toBeInTheDocument();
    expect(screen.getByText("Refreshing, reconciling and rebuilding are turned off on this server.")).toBeInTheDocument();
  });

  it("hides the imports with an explanation when imports are off", async () => {
    state.data = catalogData({ imports_enabled: false });
    renderUi();
    await openPanel();
    expect(screen.queryByRole("button", { name: "Import NAFDAC" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Import suggestions" })).not.toBeInTheDocument();
    expect(screen.getByText("Imports are turned off on this server.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Rebuild matches" })).toBeInTheDocument();
  });

  it("renders no panel and requests no catalog data for a lower role", async () => {
    asRole("support");
    renderUi();
    await act(async () => {});
    expect(screen.queryByRole("button", { name: "Catalog data" })).not.toBeInTheDocument();
    expect(request).not.toHaveBeenCalled();
  });

  it("warns that counts are incomplete while a rebuild is active", async () => {
    state.data = catalogData({ active_run: catalogRun({ action: "rebuild", processed: 100, total: 500 }) });
    const original = request.getMockImplementation() as NonNullable<ReturnType<typeof request.getMockImplementation>>;
    request.mockImplementation((url: string, init?: { method?: string }) =>
      String(url).includes("/step") ? new Promise(() => undefined) : original(url, init as never),
    );
    renderUi();
    expect(await screen.findByText("Matches are being rebuilt. Counts below may be incomplete.")).toBeInTheDocument();
    expect(await screen.findByRole("progressbar", { name: "Rebuild matches progress" })).toBeInTheDocument();
  });

  it("warns when the last rebuild was abandoned and not otherwise", async () => {
    state.data = catalogData({
      last_runs: { import_suggestions: null, import_nafdac: null, refresh: null, reconcile: null, rebuild: { status: "abandoned", processed: 5, total: null, error_code: null, started_at: "2026-12-24T12:00:00Z", finished_at: null, summary: null } },
    });
    renderUi();
    expect(await screen.findByText("Matches are being rebuilt. Counts below may be incomplete.")).toBeInTheDocument();
  });

  it("does not warn when no rebuild is active", async () => {
    renderUi();
    await openPanel();
    expect(screen.queryByText(/Matches are being rebuilt/)).not.toBeInTheDocument();
  });

  it("polls the data only while a run is active in this browser", async () => {
    let finish: (value: unknown) => void = () => undefined;
    state.script = [catalogRun({ processed: 10 })];
    renderUi();
    await openPanel();
    const original = request.getMockImplementation() as NonNullable<ReturnType<typeof request.getMockImplementation>>;
    request.mockImplementation((url: string, init?: { method?: string }) =>
      String(url).includes("/step") ? new Promise((resolve) => { finish = resolve; }) : original(url, init as never),
    );
    fireEvent.click(screen.getByRole("button", { name: "Import NAFDAC" }));
    const confirm = await screen.findByRole("button", { name: "Run" });
    vi.useFakeTimers();
    const idle = dataGets();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10000);
    });
    expect(dataGets()).toBe(idle);
    fireEvent.click(confirm);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(9100);
    });
    expect(dataGets()).toBe(idle + 3);
    await act(async () => {
      finish(catalogRun({ status: "succeeded", processed: 12000 }));
      await vi.advanceTimersByTimeAsync(100);
    });
    const after = dataGets();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15000);
    });
    expect(dataGets()).toBe(after);
  });
});
