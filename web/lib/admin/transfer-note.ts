export interface TransferFields {
  bankName: string;
  accountNumber: string;
  accountName: string;
}

const LINE =
  /^\s*(?:(bank(?: name)?)|((?:account|acct|a\/c)\.?\s*(?:number|no\.?|num|#))|((?:account|acct|a\/c)\.?\s*name))\s*[:\-–]\s*(.+)$/i;

const isAccountNumber = (value: string) => {
  const compact = value.replace(/[\s-]/g, "");
  return /^[0-9A-Za-z]{6,34}$/.test(compact) && (compact.match(/\d/g)?.length ?? 0) >= 6;
};

export function splitTransferNote(text: string | null | undefined): TransferFields | null {
  const lines = (text ?? "").trim().split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (lines.length !== 3) return null;

  const found = new Map<keyof TransferFields, string>();
  for (const line of lines) {
    const match = LINE.exec(line);
    if (!match) return null;
    const key: keyof TransferFields = match[1] ? "bankName" : match[2] ? "accountNumber" : "accountName";
    if (found.has(key)) return null;
    found.set(key, match[4].trim());
  }

  const accountNumber = found.get("accountNumber") ?? "";
  if (found.size !== 3 || !isAccountNumber(accountNumber)) return null;
  return { bankName: found.get("bankName") ?? "", accountNumber, accountName: found.get("accountName") ?? "" };
}
