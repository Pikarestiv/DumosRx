import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { compile } from "@tailwindcss/node";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { SettingRow, SettingsCard, WRAP_ROW, WRAP_ROW_TEXT } from "@/components/settings/shared/settings-card";

const REM_PX = 16;

async function containerBreakpointPx(): Promise<number> {
  const compiler = await compile('@import "tailwindcss";', { base: process.cwd(), onDependency() {} });
  const css = compiler.build(WRAP_ROW_TEXT.split(" "));
  const match = css.match(/@container row \(width >= ([\d.]+)rem\)/);
  if (!match) throw new Error("container breakpoint not generated");
  return Number(match[1]) * REM_PX;
}

describe("settings wrap rule", () => {
  it("lets text take the full row below 480px, so at 320px and 390px a control wraps under it", async () => {
    const breakpoint = await containerBreakpointPx();
    expect(breakpoint).toBe(480);
    for (const width of [320, 390]) expect(width).toBeLessThan(breakpoint);
    expect(WRAP_ROW_TEXT.split(" ")).toContain("basis-full");
    expect(WRAP_ROW).toContain("flex-wrap");
  });

  it("puts a row's button after its text block, never inside it, so it can wrap under", () => {
    render(
      <SettingsCard title="Backups">
        <SettingRow title="Download a backup" description="Saves a .drx file.">
          <Button>Download</Button>
        </SettingRow>
      </SettingsCard>,
    );

    const text = screen.getByText("Download a backup").closest("div.basis-full");
    const button = screen.getByRole("button", { name: "Download" });
    expect(text?.contains(button)).toBe(false);
    expect(text?.parentElement?.contains(button)).toBe(true);
    expect(text?.parentElement?.className).toContain("@container/row");
  });

  it("keeps a switch beside its text at every width", () => {
    render(
      <SettingRow title="Barcode">
        <Switch aria-label="Barcode" />
      </SettingRow>,
    );

    expect(screen.getByRole("switch").getAttribute("data-slot")).toBe("switch");
    expect(WRAP_ROW_TEXT).toContain("group-has-[[data-slot=switch]]/row:basis-0");
  });

  it("wraps a card header's action under the title and description too", () => {
    render(<SettingsCard title="Devices" description="Signed in to your account." action={<Button>Link a new device</Button>} />);

    const text = screen.getByRole("heading", { name: "Devices" }).closest("div.basis-full");
    expect(text?.contains(screen.getByRole("button", { name: "Link a new device" }))).toBe(false);
  });
});
