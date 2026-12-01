export interface RequestedCustomerContact {
  label: string;
  name: string;
  phone: string | null;
}

export const REQUESTED_BY_MAX_LENGTH = 255;
const CONTACT_WITH_PHONE_RE = /^(.*?)\s*\(([+\d\s()-]{5,})\)$/;
const STANDALONE_PHONE_RE = /^[+]?[\d\s()-]{7,}$/;

function sanitizePhone(raw?: string | null): string {
  if (!raw) return "";
  return raw.trim().replace(/^\((.*)\)$/, "$1").trim();
}

export function formatRequestedByContact(
  name?: string | null,
  phone?: string | null,
): string | undefined {
  const cleanName = (name ?? "").trim();
  const cleanPhone = sanitizePhone(phone);

  if (!cleanName && !cleanPhone) return undefined;
  if (!cleanPhone) return cleanName;
  if (!cleanName) return cleanPhone;

  const embedded = cleanName.match(CONTACT_WITH_PHONE_RE);
  if (embedded) {
    const existingPhone = sanitizePhone(embedded[2]);
    if (existingPhone.replace(/\s+/g, "") === cleanPhone.replace(/\s+/g, "")) {
      return `${embedded[1].trim()} (${cleanPhone})`;
    }
  }

  return `${cleanName} (${cleanPhone})`;
}

export function parseRequestedByContacts(
  raw?: string | null,
): RequestedCustomerContact[] {
  if (!raw) return [];

  return raw
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean)
    .map((entry) => {
      const withPhone = entry.match(CONTACT_WITH_PHONE_RE);
      if (withPhone) {
        const namePart = withPhone[1].trim();
        const phonePart = sanitizePhone(withPhone[2]);
        return {
          label: namePart ? `${namePart} (${phonePart})` : phonePart,
          name: namePart || phonePart,
          phone: phonePart || null,
        };
      }

      if (STANDALONE_PHONE_RE.test(entry)) {
        return {
          label: entry,
          name: entry,
          phone: entry,
        };
      }

      return {
        label: entry,
        name: entry,
        phone: null,
      };
    });
}

export function mergeRequestedByContactList(
  existingRaw?: string | null,
  incomingRaw?: string | null,
): string {
  const base = (existingRaw ?? "").trim();
  const incoming = (incomingRaw ?? "").trim();
  if (!incoming) return capRequestedByContacts(base);
  if (!base) return capRequestedByContacts(incoming);

  const existingContacts = parseRequestedByContacts(base);
  const incomingContacts = parseRequestedByContacts(incoming);

  for (const next of incomingContacts) {
    const exactMatch = existingContacts.some(
      (curr) => curr.label.toLowerCase() === next.label.toLowerCase(),
    );
    if (exactMatch) continue;

    const upgradeIdx = existingContacts.findIndex(
      (curr) =>
        !curr.phone &&
        Boolean(next.phone) &&
        curr.name.toLowerCase() === next.name.toLowerCase(),
    );
    if (upgradeIdx >= 0) {
      existingContacts[upgradeIdx] = next;
      continue;
    }

    const alreadyHasRicherEntry = existingContacts.some(
      (curr) =>
        Boolean(curr.phone) &&
        !next.phone &&
        curr.name.toLowerCase() === next.name.toLowerCase(),
    );
    if (alreadyHasRicherEntry) continue;

    existingContacts.push(next);
  }

  return capContactLabels(existingContacts.map((c) => c.label));
}

function capContactLabels(labels: string[]): string {
  const kept = [...labels];
  while (kept.length > 1 && kept.join(", ").length > REQUESTED_BY_MAX_LENGTH) {
    kept.shift();
  }
  const joined = kept.join(", ");
  return joined.length > REQUESTED_BY_MAX_LENGTH
    ? `${joined.slice(0, REQUESTED_BY_MAX_LENGTH - 1)}…`
    : joined;
}

function capRequestedByContacts(raw: string): string {
  if (raw.length <= REQUESTED_BY_MAX_LENGTH) return raw;
  return capContactLabels(parseRequestedByContacts(raw).map((c) => c.label));
}

export function requestStatusLabel(status: string): string {
  switch (status) {
    case "pending":
      return "Pending";
    case "arrived":
      return "Arrived";
    default:
      return "Ordered";
  }
}
