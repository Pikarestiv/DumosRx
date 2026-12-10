import { STORE_TYPES, type StoreType } from "@/lib/constants/store-types";
import { terminology } from "@/lib/context/store-terminology";

const RENAMED_WORDS = ["products", "category", "registration_number"] as const;

export function storeTypeOption(type: StoreType) {
  return STORE_TYPES.find((option) => option.value === type) ?? STORE_TYPES[0];
}

function joinWithAnd(parts: string[]) {
  return parts.length < 2 ? parts.join("") : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;
}

export function describeStoreTypeSwitch(from: StoreType, to: StoreType): string[] {
  const before = terminology(from);
  const after = terminology(to);
  const renamed = RENAMED_WORDS.filter((key) => before[key] !== after[key]).map(
    (key) => `"${before[key]}" becomes "${after[key]}"`,
  );

  const lines: string[] = [];
  if (renamed.length > 0) lines.push(`Labels change: ${joinWithAnd(renamed)}.`);
  if (from === "pharmacy") {
    lines.push(
      "Prescriptions leaves the menu. Saved prescriptions are kept.",
      `Products with no stock on hand can be switched to ${after.stock_not_counted}.`,
      "The PCN licence and retail-suggestion settings are hidden. Your licence number stays saved.",
    );
  }
  if (to === "pharmacy") {
    lines.push(
      "Prescriptions appears in the menu.",
      `Every product is counted in stock. A ${before.stock_not_counted} product goes back to being counted the next time it is saved.`,
      "Your PCN premises licence number joins the profile checklist.",
    );
  }
  if (to === "restaurant") {
    lines.push(`Menu items can have add-ons, offered at checkout. New menu items start as ${after.stock_not_counted}.`);
  }
  if (from === "restaurant") {
    lines.push(
      "Add-ons stop showing at checkout. An item marked as an add-on loses that mark the next time it is saved.",
    );
  }
  lines.push("Nothing is deleted. Your products, sales, customers and reports stay.");
  return lines;
}
