import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { catalogRun, mutations, renderUi, request, resetCatalogMocks, state, row } from "./helpers/admin-catalog";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("next/navigation", async () => (await import("./helpers/nav-mock")).navigationMock());

const runPosts = () => mutations().filter((c) => String(c[0]).includes("catalog/runs"));

async function openPanel() {
  const toggle = await screen.findByRole("button", { name: "Catalog data" });
  if (toggle.getAttribute("aria-expanded") !== "true") fireEvent.click(toggle);
  return screen.findByText("Families");
}

async function runAction(label: string) {
  fireEvent.click(await screen.findByRole("button", { name: label }));
  fireEvent.click(await screen.findByRole("button", { name: "Run" }));
}

describe("catalog data panel starting state", () => {
  beforeEach(() => {
    resetCatalogMocks();
    state.list = [row("fam-1", "Panadol")];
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
});
