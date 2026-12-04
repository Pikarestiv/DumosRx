import { describe, it, expect } from "vitest";
import { storeProfileChecklistTarget } from "@/lib/constants/store-profile-checklist-targets";

describe("storeProfileChecklistTarget", () => {
  it.each([
    ["name", "/settings/business-info#store-name"],
    ["address", "/settings/business-info#address"],
    ["phone", "/settings/business-info#phone"],
    ["email", "/settings/business-info#email"],
    ["logo_url", "/settings/business-info#business-logo"],
    ["pcn_license", "/settings/business-info#pcn"],
  ] as const)("sends the %s row to %s", (key, url) => {
    expect(storeProfileChecklistTarget(key)).toBe(url);
  });
});
