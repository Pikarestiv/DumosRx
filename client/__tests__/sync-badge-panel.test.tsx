import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import React from "react";
import { deriveSyncHeadline } from "@/lib/utils/sync-headline";
import type { SyncSummaryState } from "@/lib/hooks/use-sync-summary";

let mockRole = "store_owner";
vi.mock("@/lib/context/auth-context", () => ({
  useAuth: () => ({ user: { id: "u1", role: mockRole }, permissionGroup: null }),
}));

let phone = false;
vi.mock("@/hooks/use-media-query", () => ({ useMediaQuery: () => phone }));

function summary(): SyncSummaryState {
  return {
    headline: deriveSyncHeadline({
      impersonating: false, linked: true, sessionEnded: false, stuckCards: 2, stuckChanges: 6, online: true,
      syncing: false, progress: null, lastAttemptFailed: false, visible: 11, queued: 11, nextSyncAt: null, formatTime: () => "",
    }),
    planRefusal: null,
    cards: [
      { key: "a", cause: "conflict", tableName: "stock_batches", operation: "DELETE", count: 5, attempts: 3, oldest: null, code: "server_error", errors: [], title: "", body: "", fix: "support" },
      { key: "b", cause: "forbidden", tableName: "products", operation: "UPDATE", count: 1, attempts: 1, oldest: null, code: "forbidden", errors: [], title: "", body: "", fix: "support" },
    ],
    online: true,
    syncing: false,
    visible: 11,
    stuckChanges: 6,
    lastSentAt: null,
    lastReceivedAt: null,
    refetch: () => {},
  };
}

describe("Sync badge in the checkout header", () => {
  const onSyncNow = vi.fn();
  let SyncBadge: typeof import("@/components/dashboard/sync-badge").SyncBadge;

  beforeEach(async () => {
    mockRole = "store_owner";
    phone = false;
    onSyncNow.mockReset();
    ({ SyncBadge } = await import("@/components/dashboard/sync-badge"));
  });
  afterEach(() => cleanup());

  const open = () => fireEvent.click(screen.getByTestId("sync-badge"));

  it("shows the stuck count and, for someone who can open Data & sync, a link to what's stuck", () => {
    render(<SyncBadge summary={summary()} onSyncNow={onSyncNow} />);
    expect(screen.getByTestId("sync-badge").textContent).toBe("2 stuck");

    open();

    expect(screen.getByText("2 things need attention")).toBeTruthy();
    expect(screen.getByText("Sending by themselves").nextElementSibling?.textContent).toBe("5");
    expect(screen.getByRole("link", { name: "See what's stuck" }).getAttribute("href")).toBe("/settings/data-sync");
    expect(onSyncNow).not.toHaveBeenCalled();
  });

  it("tells staff without Settings access who to ask, with no link", () => {
    mockRole = "cashier";
    render(<SyncBadge summary={summary()} />);
    open();

    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.getByText(/Ask the owner or a manager to open/)).toBeTruthy();
  });

  it("shows only the icon and number on a phone", () => {
    phone = true;
    render(<SyncBadge summary={summary()} />);
    expect(screen.getByTestId("sync-badge").textContent).toBe("2");
  });
});
