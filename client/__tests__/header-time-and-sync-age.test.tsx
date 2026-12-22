import { describe, it, expect } from "vitest";
import { compactSyncAge } from "@/lib/utils/date-utils";

describe("compactSyncAge", () => {
  it("keeps the sidebar sync line short enough not to be cut off", () => {
    expect(compactSyncAge("about 5 minutes")).toBe("5 min");
    expect(compactSyncAge("less than a minute")).toBe("1 min");
    expect(compactSyncAge("1 minute")).toBe("1 min");
    expect(compactSyncAge("about 2 hours")).toBe("2 h");
    expect(compactSyncAge("3 days")).toBe("3 days");
  });
});
