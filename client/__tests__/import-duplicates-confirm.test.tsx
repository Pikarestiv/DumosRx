import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { ImportDuplicatesConfirm } from "@/components/stock-batch/import-duplicates-confirm";

afterEach(cleanup);

const renderConfirm = (props: Partial<React.ComponentProps<typeof ImportDuplicatesConfirm>> = {}) => {
  const handlers = { onSkipCopiesChange: vi.fn(), onBack: vi.fn(), onImport: vi.fn() };
  render(
    <ImportDuplicatesConfirm
      report={{ batchNames: [], exactCopyIndexes: [] }}
      totalRows={10}
      skipCopies
      {...handlers}
      {...props}
    />,
  );
  return handlers;
};

describe("ImportDuplicatesConfirm", () => {
  it("tells the user repeated names will become separate batches and lists them", () => {
    renderConfirm({ report: { batchNames: ["Dettol 75ML"], exactCopyIndexes: [] } });

    expect(screen.getByText(/separate stock batch for each row/i)).toBeTruthy();
    expect(screen.getByText("Dettol 75ML")).toBeTruthy();
    expect(screen.queryByRole("checkbox")).toBeNull();
  });

  it("offers to skip exact copies and reports the choice", () => {
    const handlers = renderConfirm({ report: { batchNames: [], exactCopyIndexes: [3] } });

    fireEvent.click(screen.getByRole("checkbox", { name: /skip the 1 row/i }));

    expect(handlers.onSkipCopiesChange).toHaveBeenCalledWith(false);
  });

  it("warns that the file may repeat itself when most rows are exact copies", () => {
    renderConfirm({ report: { batchNames: [], exactCopyIndexes: [1, 2, 3, 4, 5] }, totalRows: 10 });

    expect(screen.getByText(/may repeat itself/i)).toBeTruthy();
  });

  it("does not raise the repeat-itself warning for a few stray copies", () => {
    renderConfirm({ report: { batchNames: [], exactCopyIndexes: [1] }, totalRows: 10 });

    expect(screen.queryByText(/may repeat itself/i)).toBeNull();
  });

  it("lets the user go back or import", () => {
    const handlers = renderConfirm({ report: { batchNames: ["A"], exactCopyIndexes: [] } });

    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    fireEvent.click(screen.getByRole("button", { name: "Import" }));

    expect(handlers.onBack).toHaveBeenCalledTimes(1);
    expect(handlers.onImport).toHaveBeenCalledTimes(1);
  });
});
