import { describe, it, expect } from "vitest";

import {
  mergePlatformRoleOptions,
  platformRoleSlugsFrom,
} from "@/lib/constants/platform-roles";
import {
  validateUserProfileEdit,
  buildUserProfileUpdate,
} from "@/components/admin/users/user-profile-edit-validation";
import type { AdminUser } from "@/lib/types/admin";

const target: AdminUser = {
  id: "11111111-2222-3333-4444-555555555555",
  name: "Ada Admin",
  first_name: "Ada",
  last_name: "Admin",
  phone: "08012345678",
  email: "ada@dumosrx.com",
  role: "Platform Admin",
  role_slug: "platform_admin",
  status: "Active",
};

const baseValues = {
  first_name: "Ada",
  last_name: "Admin",
  phone: "08012345678",
  email: "ada@dumosrx.com",
  role: "platform_admin",
};

describe("mergePlatformRoleOptions", () => {
  it("keeps the 3 built-ins and appends a custom role", () => {
    const merged = mergePlatformRoleOptions([{ name: "Support Lead", slug: "support_lead" }]);

    expect(merged.map((option) => option.value)).toEqual([
      "agent",
      "platform_admin",
      "super_admin",
      "support_lead",
    ]);
  });

  it("describes each role from the live permission matrix when the roles endpoint sends it", () => {
    const merged = mergePlatformRoleOptions([
      { name: "Platform Admin", slug: "platform_admin", permissions: ["grant_trials", "create_accounts"] },
      { name: "Support Lead", slug: "support_lead", permissions: ["reset_user_passwords"] },
    ]);

    expect(merged.find((option) => option.value === "platform_admin")?.description).toBe("Partner or co-founder. Registers stores and gives trials.");
    expect(merged.find((option) => option.value === "support_lead")?.description).toBe("Sends password links.");
    expect(merged.find((option) => option.value === "agent")?.description).toBe("Registers stores and has a referral link.");
  });

  it("never duplicates a built-in the roles endpoint also returns", () => {
    const slugs = platformRoleSlugsFrom([
      { name: "Platform Admin", slug: "platform_admin" },
      { name: "Support Lead", slug: "support_lead" },
    ]);

    expect(slugs).toEqual(["agent", "platform_admin", "super_admin", "support_lead"]);
  });
});

describe("validateUserProfileEdit with custom roles", () => {
  it("accepts a custom role slug when it is in the allowed set", () => {
    const errors = validateUserProfileEdit({ ...baseValues, role: "support_lead" }, [
      "platform_admin",
      "agent",
      "super_admin",
      "support_lead",
    ]);

    expect(errors.role).toBeUndefined();
  });

  it("still rejects a store-tenant role slug", () => {
    const errors = validateUserProfileEdit({ ...baseValues, role: "store_owner" }, [
      "platform_admin",
      "agent",
      "super_admin",
      "support_lead",
    ]);

    expect(errors.role).toBeTruthy();
  });

  it("keeps a target's custom role as the unchanged original, so it is never resent", () => {
    const customRoleUser: AdminUser = { ...target, role_slug: "support_lead" };

    expect(
      buildUserProfileUpdate(
        customRoleUser,
        { ...baseValues, role: "support_lead" },
      ),
    ).toEqual({});
  });
});
