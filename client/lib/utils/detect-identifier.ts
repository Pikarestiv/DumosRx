export type DetectedIdentifier = { type: "nafdac" | "barcode"; value: string };

const GTIN_LENGTHS = new Set([8, 12, 13, 14]);
const NRN_PATTERNS = [/^[A-Z]{1,2}\d{1,2}-?\d{4}[A-Z]?$/, /^\d{2}-\d{4}$/];

export function hasValidGtinCheckDigit(digits: string): boolean {
  if (!/^\d+$/.test(digits) || !GTIN_LENGTHS.has(digits.length)) return false;
  const body = digits.slice(0, -1);
  let sum = 0;
  for (let i = 0; i < body.length; i++) {
    const weight = (body.length - i) % 2 === 1 ? 3 : 1;
    sum += Number(body[i]) * weight;
  }
  return (10 - (sum % 10)) % 10 === Number(digits[digits.length - 1]);
}

export function detectIdentifier(input: string): DetectedIdentifier | null {
  const value = input.trim().toUpperCase();
  if (!value) return null;
  if (hasValidGtinCheckDigit(value)) return { type: "barcode", value };
  if (NRN_PATTERNS.some((pattern) => pattern.test(value))) return { type: "nafdac", value };
  return null;
}

const alnum = (value: string) => value.replace(/[^A-Z0-9]/gi, "").toUpperCase();

export function splitNrnMatch(
  displayNrn: string | null | undefined,
  queryNrn: string,
): { matched: string; rest: string } | null {
  if (!displayNrn || !queryNrn || !alnum(displayNrn).startsWith(queryNrn)) return null;
  let seen = 0;
  for (let i = 0; i < displayNrn.length; i++) {
    if (/[A-Z0-9]/i.test(displayNrn[i])) seen += 1;
    if (seen === queryNrn.length) {
      return { matched: displayNrn.slice(0, i + 1), rest: displayNrn.slice(i + 1) };
    }
  }
  return null;
}
