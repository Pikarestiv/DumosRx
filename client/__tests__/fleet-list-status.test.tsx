import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { FleetList } from "@/components/settings/store/fleet-list";
import type { FleetStore } from "@/lib/types/store";

vi.mock("@/lib/context/auth-context", () => ({ useAuth: () => ({ user: { role: "store_owner" } }) }));
vi.mock("@/components/settings/shared/row-actions", () => ({ RowActions: () => null }));

const store = {
  id: "s2", name: "Pikalocal 2", store_type: "general", address: "12 Allen Avenue",
  status: "offline", lastSync: "2 h ago",
} as unknown as FleetStore;

describe("FleetList", () => {
  it("puts the sync status under the branch name and details, in the same block", () => {
    render(<FleetList stores={[store]} isLoading={false} activeStoreId="s1" onEdit={vi.fn()} onDelete={vi.fn()} />);

    const details = screen.getByText(/12 Allen Avenue/).parentElement;
    expect(details?.textContent).toContain("Pikalocal 2");
    expect(details?.textContent).toContain("Offline· synced 2 h ago");
  });
});
