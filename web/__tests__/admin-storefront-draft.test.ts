import { describe, expect, it } from "vitest";

import {
  changesLine,
  colourMode,
  draftFrom,
  effectiveTheme,
  groupHours,
  pickupOptions,
  storefrontChanges,
  toSettings,
  transferSuggestion,
} from "@/lib/admin/storefront-draft";
import { splitTransferNote } from "@/lib/admin/transfer-note";
import type { AdminStoreDetail, AdminStorefrontEntitlements } from "@/lib/types/admin-store-detail";

type Storefront = AdminStoreDetail["storefront"];

const storefront = (over: Partial<Storefront> = {}): Storefront => ({
  online_store_enabled: true,
  store_slug: "zobia",
  pending_rebuild: false,
  dirty_since: null,
  theme: "clinic",
  transfer_bank_name: null,
  transfer_account_number: null,
  transfer_account_name: null,
  transfer_note: null,
  ...over,
});

const entitlements = (over: Partial<AdminStorefrontEntitlements> = {}): AdminStorefrontEntitlements => ({
  allowed_presets: ["clinic"],
  custom_accent_colour: false,
  checkout_whatsapp: true,
  checkout_transfer_mobile_money: false,
  services_on_storefront: false,
  visitor_language_switch: false,
  owner_self_edit_look: false,
  max_online_products: 50,
  ...over,
});

const NINE_TO_FIVE = { open: "09:00", close: "17:00" };

describe("splitTransferNote", () => {
  it.each([
    ["three labelled lines", "Bank: GTBank\nAccount number: 0123456789\nAccount name: Zobia Pharmacy"],
    ["the lines in another order", "Account name: Zobia Pharmacy\nBank name - GTBank\nAcct No.: 0123456789"],
    ["A/C No. and blank lines", "\nBank: GTBank\n\nA/C No.: 0123-456-789\nA/C name – Zobia Pharmacy\n"],
  ])("splits %s", (_label, text) => {
    const fields = splitTransferNote(text);

    expect(fields?.bankName).toBe("GTBank");
    expect(fields?.accountName).toBe("Zobia Pharmacy");
    expect(fields?.accountNumber.replace(/-/g, "")).toBe("0123456789");
  });

  it.each([
    ["an extra line", "Bank: GTBank\nAccount number: 0123456789\nAccount name: Zobia\nSend proof on WhatsApp"],
    ["a label twice", "Bank: GTBank\nBank: Access\nAccount name: Zobia"],
    ["an unlabelled line", "GTBank\nAccount number: 0123456789\nAccount name: Zobia"],
    ["one line", "GTB 0123456789 Zobia"],
    ["mobile money", "MTN MoMo: 677 000 000\nOrange Money: 699 000 000\nName: Zobia"],
    ["an account number with too few digits", "Bank: GTBank\nAccount number: ABCDE12\nAccount name: Zobia"],
    ["empty text", ""],
    ["null", null],
  ])("refuses %s", (_label, text) => {
    expect(splitTransferNote(text)).toBeNull();
  });
});

describe("transferSuggestion", () => {
  it("prefills the fields when the old note splits cleanly", () => {
    expect(transferSuggestion(storefront({ payment_instructions: "Bank: GTBank\nAccount number: 0123456789\nAccount name: Zobia" }))).toEqual({
      kind: "split",
      fields: { bankName: "GTBank", accountNumber: "0123456789", accountName: "Zobia" },
    });
  });

  it("keeps the old note to show when it cannot be split", () => {
    expect(transferSuggestion(storefront({ payment_instructions: "MoMo 677 000 000" }))).toEqual({ kind: "unsplit", text: "MoMo 677 000 000" });
  });

  it.each([
    ["no old note", { payment_instructions: null }],
    ["fields already saved", { payment_instructions: "Bank: GTBank", transfer_bank_name: "GTBank" }],
    ["an older server without the fields", { payment_instructions: "Bank: GTBank", transfer_bank_name: undefined }],
  ])("suggests nothing with %s", (_label, over) => {
    expect(transferSuggestion(storefront(over))).toBeNull();
  });
});

describe("toSettings", () => {
  it("sends only what changed, with the theme in the body", () => {
    const saved = draftFrom(storefront({ tagline: "Old" }));

    expect(toSettings(saved, { ...saved, theme: "navy", tagline: "  " }, false)).toEqual({ theme: "navy", tagline: null });
  });

  it("sends all four transfer fields when one changes, and never the old text", () => {
    const saved = draftFrom(storefront({ payment_instructions: "old" }));

    expect(toSettings(saved, { ...saved, bankName: "GTBank" }, false)).toEqual({
      transfer_bank_name: "GTBank",
      transfer_account_number: null,
      transfer_account_name: null,
      transfer_note: null,
    });
  });

  it("clears the bank details by sending all four as null", () => {
    const saved = draftFrom(storefront({ transfer_bank_name: "GTBank", transfer_account_number: "0123456789", transfer_account_name: "Zobia", transfer_note: "MoMo" }));

    expect(toSettings(saved, { ...saved, bankName: "", accountNumber: "", accountName: "", transferNote: "" }, false)).toEqual({
      transfer_bank_name: null,
      transfer_account_number: null,
      transfer_account_name: null,
      transfer_note: null,
    });
  });

  it("sends the old one-text field to an older server", () => {
    const saved = draftFrom(storefront({ transfer_bank_name: undefined, payment_instructions: "old" }));

    expect(toSettings(saved, { ...saved, paymentInstructions: "MoMo 677" }, true)).toEqual({ payment_instructions: "MoMo 677" });
  });

  it("sends the language pair and delivery set together, and drops the delivery note when delivery is off", () => {
    const saved = draftFrom(storefront({ delivery_available: true, delivery_note: "Owerri only", pay_on_delivery: true }));

    expect(toSettings(saved, { ...saved, deliveryAvailable: false, allowSwitch: true }, false)).toEqual({
      delivery_available: false,
      delivery_note: null,
      pay_on_delivery: false,
      locale: "en",
      enabled_locales: ["en", "fr"],
    });
  });

  it("sends nothing for an untouched form, and drops closed days from the hours", () => {
    const saved = draftFrom(storefront({ opening_hours: { mon: NINE_TO_FIVE, tue: null } }));

    expect(toSettings(saved, saved, false)).toEqual({});
    expect(toSettings(saved, { ...saved, hours: { mon: null, tue: NINE_TO_FIVE } }, false)).toEqual({ opening_hours: { tue: NINE_TO_FIVE } });
  });
});

describe("storefrontChanges", () => {
  const saved = draftFrom(storefront({ opening_hours: { sat: NINE_TO_FIVE } }));

  it("names a classic colour on the same style as a colour change, and a new style as a style change", () => {
    expect(storefrontChanges(saved, { ...saved, theme: "navy" }, "pharmacy")).toEqual(["colour"]);
    expect(storefrontChanges(saved, { ...saved, theme: "studio" }, "pharmacy")).toEqual(["style"]);
    expect(storefrontChanges(saved, { ...saved, accent: "#0F6B58" }, "pharmacy")).toEqual(["colour"]);
  });

  it("names the one day whose hours changed, or opening hours for more", () => {
    expect(storefrontChanges(saved, { ...saved, hours: { sat: { open: "09:00", close: "18:00" } } })).toEqual(["Saturday hours"]);
    expect(storefrontChanges(saved, { ...saved, hours: { mon: NINE_TO_FIVE } })).toEqual(["opening hours"]);
  });

  it("lists every other change in form order", () => {
    const draft = { ...saved, tagline: "New", whatsapp: "+2348000000000", pickup: "20", deliveryAvailable: true, accountName: "Zobia", showServices: true, locale: "fr" as const, ownerStyle: true };

    expect(storefrontChanges(saved, draft)).toEqual(["tagline", "WhatsApp", "pickup time", "delivery", "bank details", "services", "language", "owner look"]);
  });

  it("ignores whitespace-only edits", () => {
    expect(storefrontChanges(saved, { ...saved, tagline: "   " })).toEqual([]);
  });
});

describe("changesLine", () => {
  it.each([
    [["colour"], "1 change not saved: colour"],
    [["colour", "Saturday hours"], "2 changes not saved: colour and Saturday hours"],
    [["style", "tagline", "services"], "3 changes not saved: style, tagline and services"],
  ])("words %j", (labels, line) => {
    expect(changesLine(labels)).toBe(line);
  });
});

describe("colourMode", () => {
  it("offers any colour on Enterprise and on an older server that sends no entitlements", () => {
    expect(colourMode(entitlements({ custom_accent_colour: true }), "studio", "pharmacy")).toBe("accent");
    expect(colourMode(undefined, "studio", "pharmacy")).toBe("accent");
  });

  it("offers the classic colours below Enterprise only on the store type's default style", () => {
    expect(colourMode(entitlements(), "clinic", "pharmacy")).toBe("classic");
    expect(colourMode(entitlements(), "navy", "pharmacy")).toBe("classic");
    expect(colourMode(entitlements({ allowed_presets: ["workshop"] }), "workshop", "retail")).toBe("classic");
    expect(colourMode(entitlements({ allowed_presets: ["clinic", "studio"] }), "studio", "pharmacy")).toBe("own");
  });

  it("works from the style the plan shows, not an out-of-plan saved style", () => {
    expect(colourMode(entitlements({ allowed_presets: ["studio"] }), "grove", "pharmacy")).toBe("own");
    expect(colourMode(entitlements(), "grove", "pharmacy")).toBe("classic");
  });
});

describe("effectiveTheme", () => {
  it("falls back from a preset outside the plan to the plan's first style, as the public site does", () => {
    expect(effectiveTheme("grove", entitlements())).toBe("clinic");
    expect(effectiveTheme("grove", entitlements({ allowed_presets: [] }))).toBe("emerald");
  });

  it("keeps an allowed preset, a classic colour, and anything against an older server", () => {
    expect(effectiveTheme("clinic", entitlements())).toBe("clinic");
    expect(effectiveTheme("navy", entitlements())).toBe("navy");
    expect(effectiveTheme("grove", undefined)).toBe("grove");
  });
});

describe("groupHours", () => {
  const WEEKDAY = { open: "08:00", close: "20:00" };

  it("groups consecutive days with the same times and keeps closed days apart", () => {
    const groups = groupHours({ mon: WEEKDAY, tue: WEEKDAY, wed: WEEKDAY, thu: WEEKDAY, fri: WEEKDAY, sat: { open: "08:00", close: "18:00" } });

    expect(groups.map((group) => group.label)).toEqual(["Monday to Friday", "Saturday", "Sunday"]);
    expect(groups[0].days).toEqual(["mon", "tue", "wed", "thu", "fri"]);
  });

  it("does not join matching days that are not next to each other", () => {
    expect(groupHours({ mon: WEEKDAY, tue: NINE_TO_FIVE, wed: WEEKDAY, sat: WEEKDAY, sun: WEEKDAY }).map((group) => group.label)).toEqual([
      "Monday",
      "Tuesday",
      "Wednesday",
      "Thursday and Friday",
      "Saturday and Sunday",
    ]);
  });

  it("makes one row when every day is closed", () => {
    expect(groupHours({})).toEqual([{ days: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"], label: "Every day" }]);
  });
});

describe("pickupOptions", () => {
  it("adds a saved time that is not in the list so it is not lost", () => {
    expect(pickupOptions("25")).toEqual([10, 15, 20, 25, 30, 45, 60, 90, 120]);
    expect(pickupOptions("20")).toEqual([10, 15, 20, 30, 45, 60, 90, 120]);
    expect(pickupOptions("")).toEqual([10, 15, 20, 30, 45, 60, 90, 120]);
  });
});
