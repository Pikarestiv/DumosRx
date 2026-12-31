import { describe, it, expect, vi } from "vitest";

vi.mock("@/lib/api/admin-hooks-roles", () => ({
  useAdminRoles: () => ({ data: { roles: [] } }),
}));
import {
  buildUserProfileUpdate,
  toEditValues,
  validateUserProfileEdit,
} from "@/components/admin/users/user-profile-edit-validation";
import { PLATFORM_ROLE_SLUGS, type AdminUser } from "@/lib/types/admin";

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
  role: "platform_admin" as const,
};

describe("validateUserProfileEdit", () => {
  it("accepts a well-formed set of values", () => {
    expect(validateUserProfileEdit(baseValues)).toEqual({});
  });

  it("rejects a malformed email", () => {
    const errors = validateUserProfileEdit({ ...baseValues, email: "not-an-email" });
    expect(errors.email).toBeTruthy();
  });

  it("requires first and last name", () => {
    const errors = validateUserProfileEdit({ ...baseValues, first_name: " ", last_name: "" });
    expect(errors.first_name).toBeTruthy();
    expect(errors.last_name).toBeTruthy();
  });

  it("rejects a role outside the three platform roles", () => {
    const errors = validateUserProfileEdit({
      ...baseValues,
      role: "store_owner" as unknown as (typeof PLATFORM_ROLE_SLUGS)[number],
    });
    expect(errors.role).toBeTruthy();
  });

  it("accepts every valid platform role", () => {
    for (const role of PLATFORM_ROLE_SLUGS) {
      expect(validateUserProfileEdit({ ...baseValues, role }).role).toBeUndefined();
    }
  });
});

describe("toEditValues", () => {
  it("keeps a store-tenant role as it is instead of falling back to Platform Admin", () => {
    expect(toEditValues({ ...target, role_slug: "store_owner" }).role).toBe("store_owner");
  });
});

describe("buildUserProfileUpdate", () => {
  it("sends only the fields that actually changed", () => {
    expect(buildUserProfileUpdate(target, { ...baseValues, first_name: "Grace" })).toEqual({
      first_name: "Grace",
    });
  });

  it("sends nothing when no field changed", () => {
    expect(buildUserProfileUpdate(target, baseValues)).toEqual({});
  });

  it("never includes password, status or plan fields", () => {
    const payload = buildUserProfileUpdate(target, { ...baseValues, role: "agent" });
    expect(Object.keys(payload)).toEqual(["role"]);
  });
});
