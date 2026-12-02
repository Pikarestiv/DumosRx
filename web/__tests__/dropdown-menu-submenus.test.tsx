import { describe, it, expect } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

function openMenu() {
  render(
    <DropdownMenu>
      <DropdownMenuTrigger>Actions</DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuItem>Edit</DropdownMenuItem>
        <DropdownMenuItem disabled>Archive</DropdownMenuItem>
        <DropdownMenuCheckboxItem checked={false}>Pinned</DropdownMenuCheckboxItem>
        <DropdownMenuRadioGroup value="a">
          <DropdownMenuRadioItem value="a">Sort A</DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>Export</DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            <DropdownMenuItem>As CSV</DropdownMenuItem>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
      </DropdownMenuContent>
    </DropdownMenu>,
  );
  fireEvent.pointerDown(screen.getByRole("button", { name: "Actions" }), { button: 0, ctrlKey: false, pointerType: "mouse" });
}

describe("Dropdown menu sub-menus and cursors", () => {
  it("renders the sub-menu outside the parent menu so the parent's scroll box cannot clip it", async () => {
    openMenu();
    const trigger = screen.getByRole("menuitem", { name: /export/i });
    trigger.focus();
    fireEvent.keyDown(trigger, { key: "ArrowRight" });
    const csv = await screen.findByRole("menuitem", { name: /as csv/i });

    expect(trigger.closest('[data-slot="dropdown-menu-content"]')?.contains(csv)).toBe(false);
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
    expect(disabled.className).toContain("data-disabled:pointer-events-none");
    expect(disabled.hasAttribute("data-disabled")).toBe(true);
  });
});
