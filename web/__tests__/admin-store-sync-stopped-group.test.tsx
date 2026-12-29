import { describe, it, expect, vi, beforeEach } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import { StoreSyncStoppedGroup } from "@/components/admin/stores/details/store-sync-stopped-group";
import { webApiClient } from "@/lib/api/client";
import { asAdmin } from "./helpers/admin-stores";
import { device, renderWithClient, waiting } from "./helpers/admin-sync-devices";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));

const request = vi.spyOn(webApiClient, "request");

const frontTill = device("DRX-OLD1", {
  device_label: "Front till (old)",
  last_report_at: "2026-12-04T09:00:00Z",
  waiting: waiting({ queue_depth: 1, reported_at: "2026-12-04T09:00:00Z" }),
});
const phone = device("DRX-OLD2", { device_label: "Phone", last_report_at: "2026-11-30T09:00:00Z", waiting: waiting({ queue_depth: 10 }) });
const laptop = device("DRX-OLD3", { device_label: "Laptop", last_report_at: "2026-11-28T09:00:00Z", waiting: waiting() });
const silent = device("DRX-OLD4", { device_label: "Tablet", last_report_at: "2026-11-24T09:00:00Z", waiting: null });

const renderGroup = (openByDefault = true) =>
  renderWithClient(<StoreSyncStoppedGroup storeId="st-1" stopped={[frontTill, phone, laptop, silent]} openByDefault={openByDefault} />);

describe("Stopped reporting group", () => {
  beforeEach(() => {
    request.mockReset();
    request.mockResolvedValue({ deleted: { queue: 1, stock: 1, table: 1 } } as never);
    asAdmin("super_admin");
  });

  it("heads the group with its count and stays closed when there are live devices", async () => {
    const user = userEvent.setup();
    renderGroup(false);

    const toggle = screen.getByRole("button", { name: /4 devices stopped reporting/ });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("list", { name: "Stopped reporting" })).not.toBeInTheDocument();

    await user.click(toggle);
    expect(screen.getAllByRole("listitem")).toHaveLength(4);
  });

  it("words what each device had waiting at its last report, with the date only", () => {
    renderGroup();
    const item = (name: string) => within(screen.getByText(name).closest("li") as HTMLElement);

    expect(item("Front till (old)").getByText("1 change waiting at its last report")).toBeInTheDocument();
    expect(item("Front till (old)").getByText("04/12/2026")).toHaveAttribute("title", "04/12/2026 09:00");
    expect(item("Phone").getByText("10 changes waiting at its last report")).toBeInTheDocument();
    expect(item("Laptop").getByText("Nothing waiting")).toBeInTheDocument();
    expect(item("Tablet").getByText("Not reported")).toBeInTheDocument();
    expect(screen.queryByText(/never sent/)).not.toBeInTheDocument();
  });

  it("confirms with what was waiting and that Remove keeps it on the device, then forgets the reports", async () => {
    const user = userEvent.setup();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
    client.setQueryData(["admin-store-sync-devices", "st-1", "u1"], { devices: [], stopped: [] });
    render(
      <QueryClientProvider client={client}>
        <StoreSyncStoppedGroup storeId="st-1" stopped={[frontTill]} openByDefault />
      </QueryClientProvider>,
    );

    await user.click(screen.getByRole("button", { name: "Remove Front till (old)" }));
    const dialog = await screen.findByRole("dialog", { name: "Remove Front till (old) from this list?" });
    expect(dialog).toHaveTextContent(
      "When it last reported on 04/12/2026 09:00, it still had 1 change waiting to send. Removing it here only hides it: those changes stay on the device and send if it connects again. If the device is gone or its browser data was cleared, they are lost.",
    );
    expect(request).not.toHaveBeenCalled();

    await user.click(within(dialog).getByRole("button", { name: "Remove" }));

    expect(request).toHaveBeenCalledWith("admin/stores/st-1/sync-devices/DRX-OLD1", { method: "DELETE" });
    await vi.waitFor(() => expect(client.getQueryState(["admin-store-sync-devices", "st-1", "u1"])?.isInvalidated).toBe(true));
  });

  it("opens Remove as a bottom sheet on a phone and moves focus to the group heading once removed", async () => {
    const user = userEvent.setup();
    renderGroup();

    await user.click(screen.getByRole("button", { name: "Remove Laptop" }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveClass("max-sm:bottom-0");
    await user.click(within(dialog).getByRole("button", { name: "Remove" }));

    await vi.waitFor(() => expect(screen.getByRole("button", { name: /4 devices stopped reporting/ })).toHaveFocus());
  });

  it("confirms without a loss warning when nothing was waiting", async () => {
    const user = userEvent.setup();
    renderGroup();

    await user.click(screen.getByRole("button", { name: "Remove Laptop" }));

    expect(await screen.findByRole("dialog")).toHaveTextContent("It had nothing waiting when it last reported. It comes back here if it reports again.");
  });

  it("offers no Remove to an admin who is not a super admin", () => {
    asAdmin("platform_admin", ["view_platform_health"]);
    renderGroup();

    expect(screen.queryByRole("button", { name: /^Remove/ })).not.toBeInTheDocument();
  });
});
