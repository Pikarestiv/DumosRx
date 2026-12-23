// Mirrors laravel-server/app/Services/Units/UnitIdentifiers.php so a till and the cloud agree on every identifier.
export function normaliseImei(value: unknown): string | null {
  const digits = String(value ?? "").replace(/\D+/g, "");
  return digits === "" ? null : digits.slice(0, 32);
}

export function normaliseSerial(value: unknown): string | null {
  const text = String(value ?? "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, "").trim().toUpperCase();
  return text === "" ? null : text.slice(0, 100);
}

export function isLuhnValid(digits: string): boolean {
  if (!/^\d+$/.test(digits)) return false;
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return sum % 10 === 0;
}

export type ImeiWarning = "length" | "check_digit";

// A failed check digit is a warning the user can override ("I've checked this number"), never a block.
export function imeiWarnings(imei: string): ImeiWarning[] {
  const warnings: ImeiWarning[] = [];
  if (imei.length !== 15) warnings.push("length");
  else if (!isLuhnValid(imei)) warnings.push("check_digit");
  return warnings;
}

export function looksLikeImei(value: string): boolean {
  return /^\d{15}$/.test(value.replace(/\s+/g, ""));
}
