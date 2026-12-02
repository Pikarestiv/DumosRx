import { describe, it, expect } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import {
  ContextMenu,
  ContextMenuCheckboxItem,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuRadioGroup,
  ContextMenuRadioItem,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";

function openMenu() {
  render(
    <ContextMenu>
      <ContextMenuTrigger>Row</ContextMenuTrigger>
      <ContextMenuContent>
        <ContextMenuItem>Edit</ContextMenuItem>
        <ContextMenuItem disabled>Archive</ContextMenuItem>
        <ContextMenuCheckboxItem checked={false}>Pinned</ContextMenuCheckboxItem>
        <ContextMenuRadioGroup value="a">
          <ContextMenuRadioItem value="a">Sort A</ContextMenuRadioItem>
        </ContextMenuRadioGroup>
        <ContextMenuSub>
          <ContextMenuSubTrigger>Export</ContextMenuSubTrigger>
          <ContextMenuSubContent>
            <ContextMenuItem>As CSV</ContextMenuItem>
          </ContextMenuSubContent>
        </ContextMenuSub>
      </ContextMenuContent>
    </ContextMenu>,
  );
  fireEvent.contextMenu(screen.getByText("Row"));
}

describe("Context menu sub-menus and cursors", () => {
  it("renders the sub-menu outside the parent menu so the parent's scroll box cannot clip it", async () => {
    openMenu();
    const trigger = screen.getByRole("menuitem", { name: /export/i });
    trigger.focus();
    fireEvent.keyDown(trigger, { key: "ArrowRight" });
    const csv = await screen.findByRole("menuitem", { name: /as csv/i });

    expect(trigger.closest('[data-slot="context-menu-content"]')?.contains(csv)).toBe(false);
  });

  it("shows a pointer cursor on interactive items and sub-triggers while disabled items let the pointer fall through to the default cursor", () => {
    openMenu();
    const interactive = [
      screen.getByRole("menuitem", { name: "Edit" }),
      screen.getByRole("menuitemcheckbox", { name: "Pinned" }),
      screen.getByRole("menuitemradio", { name: "Sort A" }),
      screen.getByRole("menuitem", { name: /export/i }),
    ];
    for (const item of interactive) expect(item.className).toContain("cursor-pointer");

    const disabled = screen.getByRole("menuitem", { name: "Archive" });
    expect(disabled.className).toContain("data-[disabled]:pointer-events-none");
    expect(disabled.hasAttribute("data-disabled")).toBe(true);
  });
});
