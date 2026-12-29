import { describe, it, expect, vi, beforeEach } from "vitest";
import { screen, within } from "@testing-library/react";
import { detail, match, nav, renderUi, resetCatalogMocks, state } from "./helpers/admin-catalog";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("next/navigation", async () => (await import("./helpers/nav-mock")).navigationMock());

const blankProduct = {
  strength: null,
  dosage_form: null,
  pack_size: null,
  barcode: null,
  differing_fields: [],
  missing_fields: ["strength", "dosage_form"],
};

describe("missing is not a difference", () => {
  beforeEach(() => resetCatalogMocks());

  it("lists blank fields on a possible match without a Different line", async () => {
    nav.url = "tab=matches";
    state.matches = [match(blankProduct)];
    renderUi();
    const list = await screen.findByRole("list", { name: /possible matches/i });
    expect(within(list).getByText("No strength, form recorded")).toBeInTheDocument();
    expect(list.textContent).not.toMatch(/Different:/);
  });

  it("shows only real conflicts after Different and keeps blanks on their own line", async () => {
    nav.url = "tab=matches";
    state.matches = [match({ differing_fields: ["pack_size"], missing_fields: ["strength"] })];
    renderUi();
    const list = await screen.findByRole("list", { name: /possible matches/i });
    expect(within(list).getByText("Different: pack size")).toBeInTheDocument();
    expect(within(list).getByText("No strength recorded")).toBeInTheDocument();
  });

  it("shows neither line when nothing differs and nothing is missing", async () => {
    nav.url = "tab=matches";
    state.matches = [match({ differing_fields: [], missing_fields: [] })];
    renderUi();
    const list = await screen.findByRole("list", { name: /possible matches/i });
    expect(list.textContent).not.toMatch(/Different:|recorded/);
  });

  it("does not say a store row differs when it only has blanks", async () => {
    nav.url = "family=fam-1";
    const base = detail().store_differences[0];
    state.detail = detail({ store_differences: [{ ...base, ...blankProduct }] });
    renderUi();
    const rows = await screen.findByRole("list", { name: /store differences/i });
    expect(rows.textContent).not.toMatch(/differs in/);
    expect(within(rows).getByText("No strength, form recorded")).toBeInTheDocument();
    expect(within(rows).getByText("Greenfield Pharmacy")).toBeInTheDocument();
  });
});
