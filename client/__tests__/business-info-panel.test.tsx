import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";

const { updateStoreProfile, storeContext, gate, toastError } = vi.hoisted(() => ({
  updateStoreProfile: vi.fn(),
  toastError: vi.fn(),
  storeContext: {
    storeProfile: null as Record<string, unknown> | null,
    storeType: "pharmacy",
    updateStoreProfile: null as unknown,
    theme: "light",
    setTheme: () => {},
    refetch: () => {},
  },
  gate: {
    minimumSyncIntervalMinutes: 15,
    canRemoveBranding: true,
    canAccessLoyaltyProgramPlan: true,
    canCustomizeTheme: true,
    blocked: false,
    withRestriction: null as unknown,
    getUpgradeMessage: (_key: string, fallback?: string) => fallback ?? "Upgrade your plan",
  },
}));

Object.defineProperty(window, "matchMedia", {
  writable: true,
  value: () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }),
});

Element.prototype.scrollIntoView = () => {};

vi.mock("next/navigation", () => ({
  useRouter: () => ({ prefetch: vi.fn(), replace: vi.fn(), push: vi.fn() }),
  useParams: () => ({ tab: "business-info" }),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: toastError } }));
vi.mock("@/components/theme-provider", () => ({ useTheme: () => ({ theme: "light", setTheme: vi.fn() }) }));
vi.mock("@/lib/context/auth-context", () => ({
  useAuth: () => ({ user: { id: "u1" }, isAdmin: true, changePin: () => {}, isCloudLinked: false, permissionGroup: null }),
}));
vi.mock("@/lib/context/store-context", () => ({ useStore: () => storeContext }));
vi.mock("@/lib/hooks/use-feature-gate", () => ({ useFeatureGate: () => gate }));
vi.mock("@/hooks/use-settings-security", () => ({ useSettingsSecurity: () => ({}) }));
vi.mock("@/hooks/use-settings-sync", () => ({ useSettingsSync: () => ({}) }));
vi.mock("@/hooks/use-settings-tab-resolution", () => ({ useSettingsTabResolution: () => ({ canAccessTab: () => true }) }));
vi.mock("@/lib/hooks/use-permissions", () => ({ hasPermission: () => true, useHasPermission: () => true }));
vi.mock("@/components/settings/store/contact-specialist-card", () => ({ ContactSpecialistCard: () => null }));
vi.mock("@/components/settings/store/online-storefront-card", () => ({ OnlineStorefrontCard: () => null }));

import { useSettings } from "@/hooks/use-settings";
import { BusinessInfoPanel } from "@/app/(dashboard)/settings/[tab]/panels/business-info-panel";

function Harness() {
  const s = useSettings();
  return <BusinessInfoPanel {...s} />;
}

const nameOnly = {
  id: "s1",
  name: "DumosRx Test Pharmacy 2",
  store_type: "pharmacy",
  loyalty_program_enabled: 1,
  show_retail_suggestions: 0,
  enabled_payment_methods: '["cash"]',
};

function renderPanel(profile: Record<string, unknown> = nameOnly, storeType = "pharmacy") {
  storeContext.storeProfile = profile;
  storeContext.storeType = storeType;
  return render(<Harness />);
}

function lastPayload() {
  return updateStoreProfile.mock.calls.at(-1)?.[0] as Record<string, unknown>;
}

beforeEach(() => {
  updateStoreProfile.mockReset();
  toastError.mockReset();
  storeContext.updateStoreProfile = updateStoreProfile;
  gate.canAccessLoyaltyProgramPlan = true;
  gate.canCustomizeTheme = true;
  gate.blocked = false;
  gate.withRestriction = <T extends (...args: never[]) => unknown>(fn: T) =>
    (...args: Parameters<T>) => (gate.blocked ? undefined : fn(...args));
  window.location.hash = "";
});

describe("Business Info view mode", () => {
  it("shows completeness and one Business profile card holding the profile and this store's settings", () => {
    renderPanel();

    expect(screen.getByText("Your business profile is 1 of 8 complete")).toBeTruthy();
    expect(screen.getByText("13%")).toBeTruthy();
    expect(
      screen.getByText(/Add your logo, address, phone number, email, business registration number, TIN and PCN licence number/),
    ).toBeTruthy();
    const card = screen.getByRole("region", { name: "Business profile" });
    expect(within(card).getByText("DumosRx Test Pharmacy 2", { selector: "p" })).toBeTruthy();
    for (const label of ["+ Add address", "+ Add phone", "+ Add email", "+ Add registration number", "+ Add TIN", "+ Add licence number"]) {
      expect(within(card).getByRole("button", { name: label })).toBeTruthy();
    }
    expect(within(card).getByRole("switch", { name: "Loyalty program" }).getAttribute("aria-checked")).toBe("true");
    expect(within(card).getByRole("switch", { name: "Include retail items in suggestions" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "This store" })).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("names the registration number neutrally, with no country-specific CAC wording", () => {
    renderPanel();
    expect(screen.getByText("Business registration number")).toBeTruthy();
    expect(screen.getByText("Your company or business registration number, if you have one")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Edit business profile" }));
    const input = screen.getByLabelText("Business registration number") as HTMLInputElement;
    expect(input.placeholder).not.toMatch(/RC|BN/);
    expect(document.body.textContent).not.toMatch(/CAC/);
  });

  it("shows saved values instead of add links and hides completeness once everything is filled", () => {
    renderPanel({
      ...nameOnly,
      logo_url: "data:image/png;base64,AAA",
      address: "1 Marina",
      phone: "0803",
      email: "a@b.ng",
      registration_number: "RC1",
      tax_number: "TIN1",
      pcn_license: "PCN/1",
    });

    expect(screen.queryByText(/Your business profile is/)).toBeNull();
    expect(screen.getByText("1 Marina")).toBeTruthy();
    expect(screen.getByText("PCN/1")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "+ Add address" })).toBeNull();
  });

  it("does not count or show the PCN licence for non-pharmacy stores", () => {
    renderPanel({ ...nameOnly, store_type: "retail" }, "retail");

    expect(screen.getByText("Your business profile is 1 of 7 complete")).toBeTruthy();
    expect(screen.queryByText("PCN premises licence number")).toBeNull();
    expect(screen.queryByRole("switch", { name: "Include retail items in suggestions" })).toBeNull();
  });
});

describe("entering edit mode", () => {
  it("Edit opens the form with the business name focused and hides the view cards", () => {
    renderPanel();
    fireEvent.click(screen.getByRole("button", { name: "Edit business profile" }));

    expect(screen.getByRole("heading", { name: "Edit business profile" })).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByLabelText(/Business name/));
    expect(screen.queryByText(/Your business profile is/)).toBeNull();
    expect(screen.queryByRole("switch")).toBeNull();
  });

  it("an empty value's add link opens the form focused on that field", () => {
    renderPanel();
    fireEvent.click(screen.getByRole("button", { name: "+ Add phone" }));
    expect(document.activeElement).toBe(screen.getByLabelText("Phone number"));
  });

  it("Complete profile focuses the first missing field", () => {
    renderPanel({ ...nameOnly, logo_url: "data:image/png;base64,AAA" });
    fireEvent.click(screen.getByRole("button", { name: "Complete profile" }));
    expect(document.activeElement).toBe(screen.getByLabelText("Address"));
  });

  it("Complete profile opens the PCN editor when the licence is the only gap", () => {
    renderPanel({
      ...nameOnly,
      logo_url: "data:image/png;base64,AAA",
      address: "1 Marina",
      phone: "0803",
      email: "a@b.ng",
      registration_number: "RC1",
      tax_number: "TIN1",
    });
    fireEvent.click(screen.getByRole("button", { name: "Complete profile" }));
    expect(document.activeElement).toBe(screen.getByLabelText("PCN licence number"));
  });

  it("a deep link to a profile field opens the form", () => {
    window.location.hash = "#email";
    renderPanel();
    expect(screen.getByLabelText("Email")).toBeTruthy();
  });
});

describe("unsaved changes", () => {
  it("shows the indicator only after a field changes", () => {
    renderPanel();
    fireEvent.click(screen.getByRole("button", { name: "Edit business profile" }));
    expect(screen.queryByText("Unsaved changes")).toBeNull();

    fireEvent.change(screen.getByLabelText("Address"), { target: { value: "1 Marina" } });
    expect(screen.getByText("Unsaved changes")).toBeTruthy();
  });

  it("keeps typed text when a sync refetches the store profile mid-edit (A-460)", () => {
    const view = renderPanel();
    fireEvent.click(screen.getByRole("button", { name: "Edit business profile" }));
    fireEvent.change(screen.getByLabelText("Address"), { target: { value: "1 Marina" } });

    storeContext.storeProfile = { ...nameOnly, phone: "0905" };
    view.rerender(<Harness />);

    expect((screen.getByLabelText("Address") as HTMLTextAreaElement).value).toBe("1 Marina");
    expect((screen.getByLabelText("Phone number") as HTMLInputElement).value).toBe("0905");
    expect(screen.getByText("Unsaved changes")).toBeTruthy();
  });

  it("Cancel without changes returns to view mode with no prompt", () => {
    renderPanel();
    fireEvent.click(screen.getByRole("button", { name: "Edit business profile" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(screen.getByRole("heading", { name: "Business profile" })).toBeTruthy();
  });

  it("Cancel with changes asks first; keep editing keeps the edit, discard restores the saved values", () => {
    renderPanel();
    fireEvent.click(screen.getByRole("button", { name: "Edit business profile" }));
    fireEvent.change(screen.getByLabelText("Address"), { target: { value: "1 Marina" } });
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    const dialog = screen.getByRole("alertdialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Keep editing" }));
    expect((screen.getByLabelText("Address") as HTMLTextAreaElement).value).toBe("1 Marina");

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Discard changes" }));

    expect(screen.getByRole("button", { name: "+ Add address" })).toBeTruthy();
    expect(screen.queryByText("1 Marina")).toBeNull();
    expect(updateStoreProfile).not.toHaveBeenCalled();
  });
});

describe("saving the business profile", () => {
  it("sends the same full payload as before and returns to view mode", () => {
    renderPanel();
    fireEvent.click(screen.getByRole("button", { name: "Edit business profile" }));
    fireEvent.change(screen.getByLabelText("Phone number"), { target: { value: "+237 699 000 000" } });
    fireEvent.change(screen.getByLabelText("Business registration number"), { target: { value: "RC7" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

    expect(updateStoreProfile).toHaveBeenCalledTimes(1);
    const payload = lastPayload();
    expect(Object.keys(payload).sort()).toEqual([
      "address",
      "email",
      "enabled_payment_methods",
      "loyalty_program_enabled",
      "name",
      "pcn_license",
      "phone",
      "registration_number",
      "require_payment_account",
      "show_retail_suggestions",
      "tax_number",
      "updated_at",
    ]);
    expect(payload).toMatchObject({
      name: "DumosRx Test Pharmacy 2",
      phone: "+237 699 000 000",
      registration_number: "RC7",
      loyalty_program_enabled: 1,
      show_retail_suggestions: 0,
    });
    expect(screen.getByRole("heading", { name: "Business profile" })).toBeTruthy();
  });

  it("cannot save a blank business name", () => {
    renderPanel();
    fireEvent.click(screen.getByRole("button", { name: "Edit business profile" }));
    fireEvent.change(screen.getByLabelText(/Business name/), { target: { value: "  " } });

    expect((screen.getByRole("button", { name: "Save changes" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("stays in edit mode with the edits intact when the plan blocks the save", () => {
    gate.blocked = true;
    renderPanel();
    fireEvent.click(screen.getByRole("button", { name: "Edit business profile" }));
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "a@b.ng" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

    expect(updateStoreProfile).not.toHaveBeenCalled();
    expect((screen.getByLabelText("Email") as HTMLInputElement).value).toBe("a@b.ng");
  });

  it("locks logo upload when the plan has no custom branding", () => {
    gate.canCustomizeTheme = false;
    renderPanel();
    fireEvent.click(screen.getByRole("button", { name: "Edit business profile" }));

    expect((screen.getByRole("button", { name: /Upload logo/ }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe("changing the business type", () => {
  it("writes only store_type, through the same store profile update as before", () => {
    renderPanel();
    fireEvent.click(screen.getByRole("button", { name: "Change business type" }));
    fireEvent.click(screen.getByRole("button", { name: /^Restaurant & Food/ }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    fireEvent.click(screen.getByRole("button", { name: "Switch to Restaurant & Food" }));

    expect(updateStoreProfile).toHaveBeenCalledTimes(1);
    expect(lastPayload()).toEqual({ store_type: "restaurant" });
  });
});

describe("this store's settings save on change", () => {
  it("a switch writes only its own field and shows Saved inside the Business profile card", () => {
    renderPanel();
    fireEvent.click(screen.getByRole("switch", { name: "Include retail items in suggestions" }));

    expect(within(screen.getByRole("region", { name: "Business profile" })).getByRole("status").textContent).toBe("Saved");
    expect(updateStoreProfile).toHaveBeenCalledTimes(1);
    expect(lastPayload()).toMatchObject({ show_retail_suggestions: 1 });
    expect(lastPayload()).not.toHaveProperty("name");
  });

  it("the loyalty switch stays put and explains the upgrade when the plan lacks it", () => {
    gate.canAccessLoyaltyProgramPlan = false;
    renderPanel();
    fireEvent.click(screen.getByRole("switch", { name: "Loyalty program" }));

    expect(updateStoreProfile).not.toHaveBeenCalled();
    expect(toastError).toHaveBeenCalled();
  });

  it("adding a PCN licence saves only the licence", () => {
    renderPanel();
    fireEvent.click(screen.getByRole("button", { name: "+ Add licence number" }));
    fireEvent.change(screen.getByLabelText("PCN licence number"), { target: { value: "PCN/PREM/9" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(updateStoreProfile).toHaveBeenCalledTimes(1);
    expect(lastPayload()).toMatchObject({ pcn_license: "PCN/PREM/9" });
    expect(lastPayload()).not.toHaveProperty("name");
  });
});
