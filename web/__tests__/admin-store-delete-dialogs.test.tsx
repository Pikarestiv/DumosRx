import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  ArchiveStoreDialog,
  PurgeStoreDialog,
} from "@/components/admin/stores/store-delete-dialogs";
import { StoreRowActions } from "@/components/admin/stores/store-row-actions";
import { useAdminAuthStore } from "@/lib/store/use-admin-auth-store";
import type { AdminStoreSummary } from "@/lib/types/admin";
import type { AppRouterInstance } from "next/dist/shared/lib/app-router-context.shared-runtime";

const store: AdminStoreSummary = {
  id: "8f1b2c3d-4e5f-6071-8293-a4b5c6d7e8f9",
  name: "Duplicate Test Store",
  owner: "Ada Owner",
  email: "ada@dumosrx.com",
  plan: "free",
  status: "Active",
  date: "Jan 02, 2026",
};

const noop = () => undefined;

const rowActionHandlers = {
  handleImpersonate: noop,
  handleViewBilling: noop,
  handleOpenSuspend: noop,
  handleOpenHelpSignIn: noop,
  handleOpenChangePlan: noop,
  handleUnsuspend: noop,
  handleToggleDemo: noop,
  handleArchive: noop,
  handleRestore: noop,
  handlePurge: noop,
};

describe("PurgeStoreDialog typed confirmation", () => {
  it("keeps the delete button disabled until the exact phrase is typed", () => {
    const onConfirm = vi.fn();
    render(
      <PurgeStoreDialog store={store} onOpenChange={noop} onConfirm={onConfirm} isPending={false} />,
    );

    const button = screen.getByRole("button", { name: "Delete Forever" });
    expect(button).toBeDisabled();

    fireEvent.change(screen.getByLabelText(/type/i), { target: { value: "dumosrx" } });
    expect(button).toBeDisabled();

    fireEvent.change(screen.getByLabelText(/type/i), { target: { value: "DumosRx " } });
    expect(button).toBeDisabled();

    fireEvent.change(screen.getByLabelText(/type/i), { target: { value: "DumosRx" } });
    expect(button).toBeEnabled();

    fireEvent.click(button);
    expect(onConfirm).toHaveBeenCalledWith("DumosRx");
  });

  it("clears the typed phrase when it is pointed at another store", () => {
    const { rerender } = render(
      <PurgeStoreDialog store={store} onOpenChange={noop} onConfirm={noop} isPending={false} />,
    );

    fireEvent.change(screen.getByLabelText(/type/i), { target: { value: "DumosRx" } });
    expect(screen.getByRole("button", { name: "Delete Forever" })).toBeEnabled();

    rerender(
      <PurgeStoreDialog
        store={{ ...store, id: "another-store-id" }}
        onOpenChange={noop}
        onConfirm={noop}
        isPending={false}
      />,
    );

    expect(screen.getByRole("button", { name: "Delete Forever" })).toBeDisabled();
  });
});

describe("ArchiveStoreDialog", () => {
  it("confirms with the optional internal reason", () => {
    const onConfirm = vi.fn();
    render(
      <ArchiveStoreDialog
        store={store}
        onOpenChange={noop}
        onConfirm={onConfirm}
        isPending={false}
      />,
    );

    fireEvent.change(screen.getByLabelText(/reason/i), { target: { value: " duplicate " } });
    fireEvent.click(screen.getByRole("button", { name: "Archive Store" }));

    expect(onConfirm).toHaveBeenCalledWith("duplicate");
  });
});

describe("Store page Actions menu destructive entries", () => {
  const renderActions = (role: string, overrides: Partial<AdminStoreSummary> = {}, surface: "list" | "detail" = "detail") => {
    useAdminAuthStore.setState({ user: { id: "u1", email: "a@b.c", role, effective_permissions: [] } as never });
    return render(
      <StoreRowActions
        store={{ ...store, ...overrides }}
        surface={surface}
        pendingStoreId={null}
        router={{ push: vi.fn() } as unknown as AppRouterInstance}
        {...rowActionHandlers}
      />,
    );
  };

  const openMenu = async () => {
    await userEvent.click(screen.getByRole("button", { name: /actions for/i }));
    await screen.findByText("Activity log");
  };

  it("offers Archive and Delete to a super admin on the store page", async () => {
    renderActions("super_admin");
    await openMenu();

    expect(screen.getByRole("menuitem", { name: "Archive" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Delete" })).toBeInTheDocument();
  });

  it("offers Bring back instead of Archive for an archived store", async () => {
    renderActions("super_admin", { is_archived: true });
    await openMenu();

    expect(screen.getByRole("menuitem", { name: "Bring back" })).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Archive" })).not.toBeInTheDocument();
  });

  it("hides both destructive entries from a non super admin", async () => {
    renderActions("platform_admin");
    await openMenu();

    expect(screen.queryByRole("menuitem", { name: "Archive" })).not.toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Delete" })).not.toBeInTheDocument();
  });

  it("labels the store page trigger and keeps the row trigger a bare icon with the same name", () => {
    const { unmount } = renderActions("super_admin");
    expect(screen.getByRole("button", { name: /actions for/i }).textContent).toContain("Actions");
    unmount();

    renderActions("super_admin", {}, "list");
    expect(screen.getByRole("button", { name: /actions for/i }).textContent).toBe("");
  });
});
