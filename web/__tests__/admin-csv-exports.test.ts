import { describe, it, expect, vi, beforeEach } from "vitest";
import { downloadStoreFleetCsv } from "@/lib/admin-store-export";
import { downloadUserDirectoryCsv } from "@/lib/admin-user-export";
import type { AdminStoreSummary, AdminUser } from "@/lib/types/admin";

describe("page-scoped exports report an empty page (A-103)", () => {
  beforeEach(() => {
    vi.stubGlobal("URL", {
      createObjectURL: vi.fn(() => "blob:test"),
      revokeObjectURL: vi.fn(),
    });
  });

  it("downloadStoreFleetCsv returns false when the current page is empty", () => {
    expect(downloadStoreFleetCsv([])).toBe(false);
    expect(
      downloadStoreFleetCsv([
        {
          id: "s1",
          name: "Pikarestiv",
          owner: "Ada",
          email: "ada@dumosrx.com",
          plan: "pro",
          status: "Active",
          date: "Jan 02, 2026",
        } as AdminStoreSummary,
      ]),
    ).toBe(true);
  });

  it("downloadUserDirectoryCsv returns false when the current page is empty", () => {
    expect(downloadUserDirectoryCsv([])).toBe(false);
    expect(
      downloadUserDirectoryCsv([
        {
          id: "u1",
          name: "Ada Owner",
          email: "ada@dumosrx.com",
          role: "store_owner",
          store: "Pikarestiv",
          status: "Active",
        } as AdminUser,
      ]),
    ).toBe(true);
  });
});
