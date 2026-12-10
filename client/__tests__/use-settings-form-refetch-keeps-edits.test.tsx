import { describe, it, expect } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useSettingsForm } from "@/hooks/use-settings-form";
import type { StoreProfile } from "@/lib/context/store-context";

function profile(overrides: Partial<StoreProfile> = {}): StoreProfile {
  return {
    id: "s1",
    name: "Ada Pharmacy",
    address: "1 Marina",
    phone: "0803",
    store_type: "pharmacy",
    is_initialized: 1,
    currency: "NGN",
    vat_percentage: 7.5,
    theme: "default",
    enabled_payment_methods: '["cash"]',
    ...overrides,
  };
}

function renderForm(initial: StoreProfile | null) {
  return renderHook(({ p }: { p: StoreProfile | null }) => useSettingsForm(p, 15), {
    initialProps: { p: initial },
  });
}

describe("useSettingsForm when the store profile is refetched (A-460)", () => {
  it("keeps every field the user typed into and lets untouched fields follow the fresh data", () => {
    const { result, rerender } = renderForm(profile());

    act(() => {
      result.current.setLocalAddress("2 Broad Street");
      result.current.setLocalRegistrationNumber("RC77");
    });
    rerender({ p: profile({ phone: "0905", logo_url: "data:image/png;base64,AAA" }) });

    expect(result.current.localAddress).toBe("2 Broad Street");
    expect(result.current.localRegistrationNumber).toBe("RC77");
    expect(result.current.localPhone).toBe("0905");
    expect(result.current.localLogo).toBe("data:image/png;base64,AAA");
  });

  it("keeps a typed value even when another device changed the same field", () => {
    const { result, rerender } = renderForm(profile());

    act(() => result.current.setLocalAddress("Mine"));
    rerender({ p: profile({ address: "Theirs" }) });

    expect(result.current.localAddress).toBe("Mine");
  });

  it("keeps edits across several refetches in a row", () => {
    const { result, rerender } = renderForm(profile());

    act(() => result.current.setLocalName("Ada Pharmacy Ltd"));
    rerender({ p: profile() });
    rerender({ p: profile({ phone: "0905" }) });

    expect(result.current.localName).toBe("Ada Pharmacy Ltd");
    expect(result.current.localPhone).toBe("0905");
  });

  it("keeps an edited list and a toggled switch on other panels too", () => {
    const { result, rerender } = renderForm(profile({ show_phone_on_receipt: 0 }));

    act(() => {
      result.current.setEnabledPaymentMethods(["cash", "card"]);
      result.current.setShowPhone(true);
    });
    rerender({ p: profile({ show_phone_on_receipt: 0, receipt_tagline: "New" }) });

    expect(result.current.enabledPaymentMethods).toEqual(["cash", "card"]);
    expect(result.current.showPhone).toBe(true);
    expect(result.current.localReceiptTagline).toBe("New");
  });

  it("fills every field when the profile first loads after an empty start", () => {
    const { result, rerender } = renderForm(null);

    rerender({ p: profile() });

    expect(result.current.localName).toBe("Ada Pharmacy");
    expect(result.current.localAddress).toBe("1 Marina");
  });

  it("puts every field back to the saved values on resetToSaved", () => {
    const { result } = renderForm(profile());

    act(() => result.current.setLocalAddress("typed"));
    act(() => result.current.resetToSaved());

    expect(result.current.localAddress).toBe("1 Marina");
  });

  it("raises a stored sync interval below the plan minimum to the minimum", () => {
    const { result } = renderForm(profile({ auto_sync_interval: 5 }));
    expect(result.current.autoSyncInterval).toBe("15");
  });
});
