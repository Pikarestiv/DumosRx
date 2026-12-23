import { describe, it, expect, vi, beforeEach } from "vitest";
import { screen, within, fireEvent, waitFor } from "@testing-library/react";
import { toast } from "sonner";
import { row, mutations, nav, renderUi, resetCatalogMocks, state, undoAction } from "./helpers/admin-catalog";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("next/navigation", async () => (await import("./helpers/nav-mock")).navigationMock());

describe("catalog merge selection", () => {
  beforeEach(() => {
    resetCatalogMocks();
    state.list = [row("fam-1", "Panadol"), row("fam-2", "Panadol Extra"), row("fam-3", "Febrol")];
  });

  const selectRows = async (...names: string[]) => {
    const table = await screen.findByRole("table");
    for (const name of names) fireEvent.click(within(table).getByRole("checkbox", { name: `Select ${name}` }));
  };

  it("needs exactly two families, lets you swap the survivor, and offers Undo", async () => {
    renderUi();
    await selectRows("Panadol");
    const bar = await screen.findByRole("region", { name: /selection/i });
    expect(within(bar).getByRole("button", { name: "Merge families" })).toBeDisabled();
    await selectRows("Panadol Extra", "Febrol");
    expect(within(bar).getByRole("button", { name: "Merge families" })).toBeDisabled();
    await selectRows("Febrol");
    fireEvent.click(within(bar).getByRole("button", { name: "Merge families" }));
    const dialog = await screen.findByRole("dialog", { name: /merge families/i });
    expect(within(dialog).getByText(/Panadol will be kept/)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: /swap/i }));
    expect(within(dialog).getByText(/Panadol Extra will be kept/)).toBeInTheDocument();
    expect(mutations()).toHaveLength(0);
    fireEvent.click(within(dialog).getByRole("button", { name: "Merge families" }));
    await waitFor(() => expect(mutations()).toHaveLength(1));
    expect(mutations()[0][0]).toBe("admin/catalog/families/merge");
    expect(mutations()[0][1]).toEqual({ method: "POST", body: { absorbed_id: "fam-1", survivor_id: "fam-2" } });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Merged", expect.anything()));
    undoAction().onClick();
    await waitFor(() => expect(mutations()).toHaveLength(2));
    expect(mutations()[1][0]).toBe("admin/catalog/decisions/dec-77");
  });

  it("shows a fixed message, never the server text, when the merge is rejected with 422", async () => {
    state.failMerge = true;
    renderUi();
    await selectRows("Panadol", "Febrol");
    fireEvent.click(await screen.findByRole("button", { name: "Merge families" }));
    const dialog = await screen.findByRole("dialog", { name: /merge families/i });
    fireEvent.click(within(dialog).getByRole("button", { name: "Merge families" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("This merge can't be applied right now."));
  });

  it("clicking a checkbox does not open the panel", async () => {
    renderUi();
    await selectRows("Panadol");
    expect(nav.url).not.toContain("family");
  });
});
