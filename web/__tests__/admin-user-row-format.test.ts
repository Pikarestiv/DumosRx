import { describe, it, expect } from "vitest";
import { ownerStoreLine, roleSummary, signedInSentence, signInLine } from "@/lib/admin/user-row-format";
import type { AdminUser, AdminUserStore } from "@/lib/types/admin";

const NOW = new Date("2026-12-24T12:00:00Z");

const status = (key: string, over: Partial<NonNullable<AdminUserStore["status"]>> = {}) => {
  const labels = new Map([["sync_failing", "Sync failing"], ["quiet", "Quiet"], ["selling", "Selling"], ["offline", "Offline"], ["setting_up", "Setting up"]]);
  const ranks = new Map([["sync_failing", 1], ["offline", 2], ["setting_up", 3], ["quiet", 4], ["selling", 5]]);
  const label = labels.get(key) ?? key;
  return { key, label, display_label: label, needs_rank: ranks.get(key) ?? 9, computed_at: "2026-12-24T11:00:00Z", ...over };
};

const store = (name: string, key: string | null, over: Partial<NonNullable<AdminUserStore["status"]>> = {}): AdminUserStore => ({
  id: name,
  name,
  location: "Owerri",
  status: key ? status(key, over) : null,
});

const owner = (over: Partial<AdminUser> = {}): AdminUser => ({
  id: "u1",
  name: "Ifeanyi Zobia",
  email: "zobia@example.com",
  role: "Store Owner",
  status: "Active",
  ...over,
});

describe("ownerStoreLine", () => {
  it("shows one store with its status in the status's tone", () => {
    expect(ownerStoreLine(owner({ stores: [store("Zobia Pharmacy", "sync_failing")], store_count: 1 }), NOW)).toEqual({
      name: "Zobia Pharmacy",
      status: { text: "Sync failing", tone: "danger" },
    });
    expect(ownerStoreLine(owner({ stores: [store("Halima Pharmacy", "selling")], store_count: 1 }), NOW).status).toEqual({ text: "Selling", tone: "muted" });
  });

  it("says since when a quiet store has sold, in amber", () => {
    const line = ownerStoreLine(owner({ stores: [store("Kamsi Mart", "quiet", { last_sale_at: "2026-12-18T15:00:00Z" })] }), NOW);
    expect(line.status).toEqual({ text: "Quiet, no sales since Friday", tone: "warning" });
  });

  it("names a suspended store as suspended whatever its operating status", () => {
    const line = ownerStoreLine(owner({ stores: [store("Ikem Pharmacy", "selling", { display_label: "Suspended" })] }), NOW);
    expect(line.status).toEqual({ text: "Suspended", tone: "danger" });
  });

  it("says a store not checked yet rather than leaving the line blank", () => {
    expect(ownerStoreLine(owner({ stores: [store("New Shop", null)] }), NOW).status).toEqual({ text: "Not checked yet", tone: "muted" });
  });

  it("counts branches and says both are selling when they are", () => {
    const line = ownerStoreLine(owner({ stores: [store("Nkiru Pharmacy", "selling"), store("Nkiru 2", "selling")], store_count: 2 }), NOW);
    expect(line).toEqual({ name: "Nkiru Pharmacy, 2 branches", status: { text: "Both selling", tone: "muted" } });
  });

  it("says all selling for three or more when every branch is shown and selling", () => {
    const stores = [store("A", "selling"), store("B", "selling"), store("C", "selling")];
    expect(ownerStoreLine(owner({ stores, store_count: 3 }), NOW).status?.text).toBe("All selling");
  });

  it("never claims all selling when some branches were not sent", () => {
    const stores = [store("A", "selling"), store("B", "selling"), store("C", "selling")];
    const line = ownerStoreLine(owner({ stores, store_count: 5 }), NOW);
    expect(line.name).toBe("A, 5 branches");
    expect(line.status?.text).not.toBe("All selling");
  });

  it("puts the branch that most needs you on the line when they differ", () => {
    const stores = [store("Main", "selling"), store("Annex", "sync_failing"), store("Depot", "quiet", { last_sale_at: null })];
    expect(ownerStoreLine(owner({ stores, store_count: 3 }), NOW).status).toEqual({ text: "Annex: sync failing", tone: "danger" });
  });

  it("ranks a suspended branch above a failing one", () => {
    const stores = [store("Main", "sync_failing"), store("Annex", "selling", { display_label: "Suspended" })];
    expect(ownerStoreLine(owner({ stores, store_count: 2 }), NOW).status?.text).toBe("Annex: suspended");
  });

  it("falls back to the plain store name from an older server", () => {
    expect(ownerStoreLine(owner({ store: "Zobia Pharmacy", store_id: "s1" }), NOW)).toEqual({ name: "Zobia Pharmacy", status: null });
    expect(ownerStoreLine(owner({ store: "Platform Admin", store_id: null }), NOW)).toEqual({ name: null, status: null });
  });
});

describe("signInLine", () => {
  const at = (iso: string | null, stores?: AdminUserStore[]) => signInLine({ last_login_at: iso, stores }, NOW);

  it("gives the time for today and just Yesterday for yesterday", () => {
    expect(at("2026-12-24T08:14:00Z")).toEqual({ text: "Today 08:14", tone: "muted", note: null });
    expect(at("2026-12-23T22:00:00Z").text).toBe("Yesterday");
  });

  it("counts days, then weeks, then months", () => {
    expect(at("2026-12-21T12:00:00Z").text).toBe("3 days ago");
    expect(at("2026-12-17T12:00:00Z").text).toBe("1 week ago");
    expect(at("2026-12-10T12:00:00Z").text).toBe("2 weeks ago");
    expect(at("2026-11-19T12:00:00Z").text).toBe("5 weeks ago");
    expect(at("2026-10-20T12:00:00Z").text).toBe("2 months ago");
  });

  it("turns amber only after 30 days", () => {
    expect(at("2026-11-24T12:00:00Z").tone).toBe("muted");
    expect(at("2026-11-24T11:59:00Z").tone).toBe("warning");
  });

  it("says staff are using it when the owner never signed in but the store trades", () => {
    expect(at(null, [store("Ezinne Chemist", "selling")])).toEqual({ text: "Never", tone: "warning", note: "Staff are using it" });
    expect(at(null, [store("Kamsi Mart", "quiet")]).note).toBe("Staff are using it");
  });

  it("adds no note when the store is not trading or there is none", () => {
    expect(at(null, [store("Ikem Pharmacy", "setting_up")]).note).toBeNull();
    expect(at(null, [store("Shut", "selling", { display_label: "Suspended" })]).note).toBeNull();
    expect(at(null).note).toBeNull();
    expect(at("not a date").text).toBe("Never");
  });

  it("reads as a sentence on the phone cards", () => {
    expect(signedInSentence(at("2026-12-24T08:14:00Z"))).toBe("Signed in today 08:14");
    expect(signedInSentence(at(null))).toBe("Never signed in");
  });
});

describe("roleSummary", () => {
  const platformAdmin = ["view_platform_data", "create_accounts", "grant_trials"];

  it("describes a super admin as everything, whatever the matrix says", () => {
    expect(roleSummary("super_admin", [], "short")).toBe("Everything");
    expect(roleSummary("super_admin", null, "long")).toBe("Can do everything, including deleting stores and changing roles.");
  });

  it("keeps the fixed phrase order and the first two for the row", () => {
    expect(roleSummary("platform_admin", platformAdmin, "short")).toBe("Registers stores, gives trials");
    expect(roleSummary("agent", ["send_notifications", "view_platform_data", "create_accounts"], "short")).toBe("Registers stores, messages owners");
  });

  it("lists every permission in the long form, with the platform admin prefix", () => {
    expect(roleSummary("platform_admin", platformAdmin, "long")).toBe(
      "Partner or co-founder. Registers stores, gives trials and sees every store and owner.",
    );
    expect(roleSummary("agent", ["create_accounts"], "long")).toBe("Registers stores.");
  });

  it("describes a custom role the same way and ignores permissions it has no phrase for", () => {
    expect(roleSummary("support_desk", ["reset_user_passwords", "manage_platform", "impersonate_store"], "long")).toBe(
      "Sends password links and opens stores as the owner.",
    );
  });

  it("says so when a role has no permissions, and stays blank before the matrix loads", () => {
    expect(roleSummary("agent", [], "short")).toBe("No permissions yet");
    expect(roleSummary("agent", undefined, "short")).toBe("");
  });
});
