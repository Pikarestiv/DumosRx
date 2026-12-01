export interface Gs1ParsedData {
  gtin?: string;
  ean13?: string;
  expiryDate?: string;
  productionDate?: string;
  batchNumber?: string;
  serialNumber?: string;
}

const FIXED_AI_LENGTHS = new Map<string, number>([
  ["00", 18],
  ["01", 14],
  ["02", 14],
  ["11", 6],
  ["12", 6],
  ["13", 6],
  ["15", 6],
  ["16", 6],
  ["17", 6],
  ["20", 2],
]);

const KNOWN_FOLLOW_AIS = new Set([
  "00",
  "01",
  "02",
  "10",
  "11",
  "12",
  "13",
  "15",
  "16",
  "17",
  "20",
  "21",
]);

function stripSymbologyPrefix(input: string): string {
  return input.trim().replace(/^\][A-Za-z]\d/, "").replace(/^\x1d+/, "");
}

export function parseGs1Date(yymmdd: string): string | undefined {
  if (!/^\d{6}$/.test(yymmdd)) return undefined;
  const yy = Number(yymmdd.slice(0, 2));
  const month = Number(yymmdd.slice(2, 4));
  const rawDay = Number(yymmdd.slice(4, 6));

  if (month < 1 || month > 12) return undefined;
  const year = yy >= 70 ? 1900 + yy : 2000 + yy;
  const maxDay = new Date(Date.UTC(year, month, 0)).getUTCDate();

  const resolvedDay = rawDay === 0 ? maxDay : rawDay;
  if (resolvedDay < 1 || resolvedDay > maxDay) return undefined;

  return `${year}-${String(month).padStart(2, "0")}-${String(resolvedDay).padStart(2, "0")}`;
}

function applyAiValue(
  target: Gs1ParsedData,
  ai: string,
  rawValue: string,
): boolean {
  const value = rawValue.trim();
  if (!value) return false;

  switch (ai) {
    case "01": {
      if (!/^\d{14}$/.test(value)) return false;
      target.gtin = value;
      if (value.startsWith("0")) {
        target.ean13 = value.slice(1);
      }
      return true;
    }
    case "17": {
      const date = parseGs1Date(value);
      if (!date) return false;
      target.expiryDate = date;
      return true;
    }
    case "11": {
      const date = parseGs1Date(value);
      if (!date) return false;
      target.productionDate = date;
      return true;
    }
    case "10": {
      if (value.length > 20) return false;
      target.batchNumber = value;
      return true;
    }
    case "21": {
      if (value.length > 20) return false;
      target.serialNumber = value;
      return true;
    }
    default:
      return FIXED_AI_LENGTHS.has(ai);
  }
}

function hasExtractedFields(data: Gs1ParsedData): boolean {
  return Boolean(
    data.gtin ||
      data.expiryDate ||
      data.productionDate ||
      data.batchNumber ||
      data.serialNumber,
  );
}

function parseParenthesizedGs1(cleaned: string): Gs1ParsedData | null {
  if (!cleaned.startsWith("(")) return null;
  const result: Gs1ParsedData = {};
  const tokenRegex = /\((\d{2,4})\)([^()\x1d]+)/g;
  let match: RegExpExecArray | null;

  while ((match = tokenRegex.exec(cleaned)) !== null) {
    applyAiValue(result, match[1], match[2]);
  }

  return hasExtractedFields(result) ? result : null;
}

function hasEmbeddedDateAi(chunk: string): boolean {
  const dateAi = /1[1-7](\d{6})/g;
  let match: RegExpExecArray | null;
  while ((match = dateAi.exec(chunk)) !== null) {
    if (parseGs1Date(match[1])) return true;
    dateAi.lastIndex = match.index + 1;
  }
  return false;
}

function parseRawGs1(cleaned: string): Gs1ParsedData | null {
  const hasGroupSeparator = cleaned.includes("\x1d");
  const startsWithGtinAndFollowAi =
    cleaned.length >= 20 &&
    cleaned.startsWith("01") &&
    /^\d{14}$/.test(cleaned.slice(2, 16)) &&
    KNOWN_FOLLOW_AIS.has(cleaned.slice(16, 18));

  if (!hasGroupSeparator && !startsWithGtinAndFollowAi) {
    return null;
  }

  const result: Gs1ParsedData = {};
  let pos = 0;
  let droppedUndelimitedValue = false;

  while (pos < cleaned.length) {
    if (cleaned[pos] === "\x1d") {
      pos += 1;
      continue;
    }
    if (pos + 2 > cleaned.length) break;
    const ai = cleaned.slice(pos, pos + 2);
    pos += 2;

    const fixedLen = FIXED_AI_LENGTHS.get(ai);
    if (fixedLen !== undefined) {
      if (pos + fixedLen > cleaned.length) return null;
      const chunk = cleaned.slice(pos, pos + fixedLen);
      if (!applyAiValue(result, ai, chunk) && !hasGroupSeparator) {
        return null;
      }
      pos += fixedLen;
      continue;
    }

    if (ai === "10" || ai === "21") {
      const gsIdx = cleaned.indexOf("\x1d", pos);
      const endIdx = gsIdx === -1 ? cleaned.length : gsIdx;
      const chunk = cleaned.slice(pos, endIdx);
      const undelimited = chunk.length > 20 || (gsIdx === -1 && hasEmbeddedDateAi(chunk));
      if (undelimited) droppedUndelimitedValue = true;
      else applyAiValue(result, ai, chunk);
      pos = gsIdx === -1 ? cleaned.length : gsIdx + 1;
      continue;
    }

    break;
  }

  const fieldCount = [
    result.gtin,
    result.expiryDate,
    result.productionDate,
    result.batchNumber,
    result.serialNumber,
  ].filter(Boolean).length;

  if (!hasGroupSeparator && fieldCount < 2 && !(droppedUndelimitedValue && result.gtin)) {
    return null;
  }

  return hasExtractedFields(result) ? result : null;
}

export function parseGs1Barcode(rawInput: string): Gs1ParsedData | null {
  if (!rawInput || rawInput.trim().length < 6) return null;
  const cleaned = stripSymbologyPrefix(rawInput);
  return parseParenthesizedGs1(cleaned) ?? parseRawGs1(cleaned);
}

export function extractScanMatchCandidates(rawCode: string): string[] {
  const trimmed = rawCode.trim();
  if (!trimmed) return [];

  const candidates = new Set<string>([trimmed.toLowerCase()]);
  const parsed = parseGs1Barcode(trimmed);
  if (parsed) {
    if (parsed.ean13) candidates.add(parsed.ean13.toLowerCase());
    if (parsed.gtin) candidates.add(parsed.gtin.toLowerCase());
    if (parsed.batchNumber) candidates.add(parsed.batchNumber.trim().toLowerCase());
  }
  return Array.from(candidates);
}
