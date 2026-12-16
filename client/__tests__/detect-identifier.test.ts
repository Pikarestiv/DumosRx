import { describe, expect, it } from "vitest";
import { detectIdentifier, splitNrnMatch } from "@/lib/utils/detect-identifier";

describe("detectIdentifier", () => {
  it.each([
    ["EAN-13", "4006381333931"],
    ["EAN-8", "96385074"],
    ["UPC-A", "036000291452"],
    ["GTIN-14", "09501101530003"],
  ])("recognises a valid %s as a barcode", (_kind, code) => {
    expect(detectIdentifier(code)).toEqual({ type: "barcode", value: code });
  });

  it("trims surrounding whitespace a scanner or paste leaves behind", () => {
    expect(detectIdentifier("  4006381333931 \n")).toEqual({ type: "barcode", value: "4006381333931" });
  });

  it("rejects a 13-digit code whose check digit is wrong", () => {
    expect(detectIdentifier("4006381333932")).toBeNull();
  });

  it.each([
    ["11-digit Nigerian phone number", "08031234567"],
    ["10-digit number", "4006381333"],
    ["digits with a space inside", "4006381 333931"],
    ["empty string", ""],
    ["whitespace", "   "],
    ["plain product name", "Panadol Extra"],
    ["name with a number", "Vitamin C 1000"],
    ["short strength-like token", "C1000"],
  ])("returns null for a %s", (_kind, input) => {
    expect(detectIdentifier(input)).toBeNull();
  });

  it.each([
    ["A4-1234", "A4-1234"],
    ["04-1234", "04-1234"],
    ["A41234", "A41234"],
    ["A10-0907", "A10-0907"],
    ["a4-1234", "A4-1234"],
    [" B4-7788 ", "B4-7788"],
  ])("recognises %s as a NAFDAC number", (input, value) => {
    expect(detectIdentifier(input)).toEqual({ type: "nafdac", value });
  });
});

describe("splitNrnMatch", () => {
  it("splits the displayed NRN at the end of the hyphen-free query, keeping the hyphen", () => {
    expect(splitNrnMatch("A10-0907", "A1009")).toEqual({ matched: "A10-09", rest: "07" });
    expect(splitNrnMatch("04-9123", "049123")).toEqual({ matched: "04-9123", rest: "" });
  });

  it("returns null when the NRN does not start with the query", () => {
    expect(splitNrnMatch("04-9123", "B4")).toBeNull();
    expect(splitNrnMatch(undefined, "04")).toBeNull();
    expect(splitNrnMatch("04-9123", "")).toBeNull();
  });
});
