import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";

vi.mock("@/lib/hooks/use-feature-gate", () => ({
  useFeatureGate: () => ({ withRestriction: (fn: () => void) => fn }),
}));

import { DataSettingsBackups } from "@/components/settings/data-settings-backups";
import { offerRestoreUndo, isRestoreUndoOffered } from "@/lib/utils/post-restore-notice";

const props = {
  handleDownloadBackup: vi.fn(),
  handleRestoreBackup: vi.fn(),
  handleRestoreBackupTauri: vi.fn(),
};

describe("Undo after a restore", () => {
  afterEach(() => sessionStorage.clear());

  it("shows no undo banner when nothing was restored in this session", () => {
    render(<DataSettingsBackups {...props} isTauri={false} handleUndoLastRestore={vi.fn()} />);
    expect(screen.queryByText(/restored from a backup/i)).toBeNull();
    expect(screen.queryByRole("button", { name: "Undo restore" })).toBeNull();
  });

  it("offers Undo restore after a web restore and asks before undoing", () => {
    offerRestoreUndo();
    const undo = vi.fn();
    render(<DataSettingsBackups {...props} isTauri={false} handleUndoLastRestore={undo} />);

    fireEvent.click(screen.getByRole("button", { name: "Undo restore" }));
    expect(undo).not.toHaveBeenCalled();
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Undo restore" }));
    expect(undo).toHaveBeenCalledTimes(1);
  });

  it("Dismiss hides the banner and withdraws the offer", () => {
    offerRestoreUndo();
    render(<DataSettingsBackups {...props} isTauri={false} handleUndoLastRestore={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByText(/restored from a backup/i)).toBeNull();
    expect(isRestoreUndoOffered()).toBe(false);
  });

  it("never offers undo in the desktop app, which keeps no undo snapshot", () => {
    offerRestoreUndo();
    render(<DataSettingsBackups {...props} isTauri handleUndoLastRestore={vi.fn()} />);
    expect(screen.queryByRole("button", { name: "Undo restore" })).toBeNull();
  });

  it("asks before replacing the data with a chosen file", () => {
    const restore = vi.fn();
    const { container } = render(<DataSettingsBackups {...props} handleRestoreBackup={restore} isTauri={false} />);
    const file = new File(["x"], "backup.drx");
    fireEvent.change(container.querySelector("#restore-db") as HTMLInputElement, { target: { files: [file] } });

    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText(/hasn't synced to the cloud yet is lost/i)).toBeTruthy();
    expect(restore).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Restore" }));
    expect(restore).toHaveBeenCalledTimes(1);
  });
});
