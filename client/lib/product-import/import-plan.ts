import { buildIdentityKey, findNearSuggestion, matchProduct, normalise } from "./product-identity";
import { buildExactCopySignature, buildGroupBatches } from "./import-plan-batches";
import { resolveGroupFields } from "./import-plan-fields";
import { isBatchExpired, localDay } from "@/lib/utils/batch-expiry";
import type {
  BuildImportPlanOptions,
  CellIssue,
  ImportPlan,
  PlanLine,
  PlanOverrides,
  PlannedRowInput,
  ProductIndexEntry,
  SkippedRow,
} from "./types";

function normalizeOverrides(overrides?: Partial<PlanOverrides>): PlanOverrides {
  return {
    excludedRows: overrides?.excludedRows ?? new Set(),
    excludedLines: overrides?.excludedLines ?? new Set(),
    includedCopies: overrides?.includedCopies ?? new Set(),
    fieldChoices: overrides?.fieldChoices ?? new Map(),
    useSuggestion: overrides?.useSuggestion ?? new Set(),
  };
}

interface ProductGroup {
  key: string;
  matchedExisting: ProductIndexEntry | null;
  suggestionSourceKey: string | null;
  blocking: string | null;
  rows: PlannedRowInput[];
}

export function buildImportPlan(
  inputs: readonly PlannedRowInput[],
  existingIndex: readonly ProductIndexEntry[],
  options: BuildImportPlanOptions = {},
  overrides?: Partial<PlanOverrides>,
): ImportPlan {
  const ov = normalizeOverrides(overrides);
  const skipped: SkippedRow[] = [];
  const cellIssues: CellIssue[] = [];
  const workingRows: PlannedRowInput[] = [];

  for (const item of [...inputs].sort((a, b) => a.sheetRow - b.sheetRow)) {
    if (item.issues?.length) cellIssues.push(...item.issues);
    if (!item.row.name?.trim()) {
      skipped.push({ sheetRow: item.sheetRow, reason: "no_name" });
      continue;
    }
    if (ov.excludedRows.has(item.sheetRow)) {
      skipped.push({ sheetRow: item.sheetRow, reason: "excluded" });
      continue;
    }
    workingRows.push(item);
  }

  const index: ProductIndexEntry[] = existingIndex.map((e) => ({ ...e }));
  const groups = new Map<string, ProductGroup>();
  const existingById = new Map(existingIndex.map((e) => [e.id, e]));

  const pass1 = workingRows.filter((item) => {
    const k = buildIdentityKey(item.row);
    return k.categoryKey !== null || k.strengthKey !== null;
  });
  const pass2 = workingRows.filter((item) => {
    const k = buildIdentityKey(item.row);
    return k.categoryKey === null && k.strengthKey === null;
  });

  const assignRow = (item: PlannedRowInput) => {
    const idKey = buildIdentityKey(item.row);
    const match = matchProduct(idKey, index);

    if (match.kind === "match") {
      const existing = existingById.get(match.id) ?? null;
      const groupKey = existing ? `existing::${existing.id}` : match.id;
      let group = groups.get(groupKey);
      if (!group) {
        group = { key: groupKey, matchedExisting: existing, suggestionSourceKey: null, blocking: null, rows: [] };
        groups.set(groupKey, group);
      }
      group.rows.push(item);

      const matchedEntry = index.find((e) => e.id === match.id);
      if (matchedEntry) {
        if (!matchedEntry.categoryKey && idKey.categoryKey) matchedEntry.categoryKey = idKey.categoryKey;
        if (!matchedEntry.strengthKey && idKey.strengthKey) matchedEntry.strengthKey = idKey.strengthKey;
        if (!matchedEntry.barcode && idKey.barcode) matchedEntry.barcode = idKey.barcode;
      }
      return;
    }

    if (match.kind === "conflict") {
      const conflictKey = `conflict::${item.sheetRow}`;
      groups.set(conflictKey, {
        key: conflictKey,
        matchedExisting: null,
        suggestionSourceKey: null,
        blocking: match.reason,
        rows: [item],
      });
      return;
    }

    const plannedKey = `planned::${item.sheetRow}`;
    const suggestion = findNearSuggestion(idKey, existingIndex);
    if (suggestion && ov.useSuggestion.has(plannedKey)) {
      const suggestedExisting = existingById.get(suggestion.id) ?? null;
      if (suggestedExisting) {
        const groupKey = `existing::${suggestedExisting.id}`;
        let group = groups.get(groupKey);
        if (!group) {
          group = { key: groupKey, matchedExisting: suggestedExisting, suggestionSourceKey: plannedKey, blocking: null, rows: [] };
          groups.set(groupKey, group);
        } else if (!group.suggestionSourceKey) {
          group.suggestionSourceKey = plannedKey;
        }
        group.rows.push(item);
        index.push({
          ...suggestedExisting,
          id: suggestedExisting.id,
          nameKey: idKey.nameKey,
          categoryKey: idKey.categoryKey ?? suggestedExisting.categoryKey,
          strengthKey: idKey.strengthKey ?? suggestedExisting.strengthKey,
          barcode: idKey.barcode ?? suggestedExisting.barcode,
          source: "planned",
        });
        return;
      }
    }

    groups.set(plannedKey, {
      key: plannedKey,
      matchedExisting: null,
      suggestionSourceKey: null,
      blocking: null,
      rows: [item],
    });
    index.push({
      id: plannedKey,
      name: item.row.name.trim(),
      nameKey: idKey.nameKey,
      categoryId: null,
      categoryName: item.row.category?.trim() || null,
      categoryKey: idKey.categoryKey,
      strengthKey: idKey.strengthKey,
      barcode: idKey.barcode,
      nearKey: idKey.nearKey,
      sellingPrice: item.row.sellingPrice ?? 0,
      reorderLevel: item.row.reorderLevel ?? 10,
      showOnline: item.row.showOnline === false ? 0 : 1,
      strength: item.row.strength?.trim() || null,
      location: item.row.location?.trim() || null,
      currentStock: 0,
      activeBatchCount: 0,
      activeBatchCostPrice: null,
      source: "planned",
    });
  };

  for (const item of pass1) assignRow(item);
  for (const item of pass2) assignRow(item);

  const todayIso = options.todayIso ?? localDay();
  const lines: PlanLine[] = [];

  for (const group of groups.values()) {
    const sortedRows = [...group.rows].sort((a, b) => a.sheetRow - b.sheetRow);
    const seenCopies = new Set<string>();
    const activeRows: PlannedRowInput[] = [];

    for (const item of sortedRows) {
      const sig = buildExactCopySignature(item.row);
      if (seenCopies.has(sig) && !ov.includedCopies.has(item.sheetRow)) {
        skipped.push({ sheetRow: item.sheetRow, reason: "exact_copy" });
      } else {
        seenCopies.add(sig);
        activeRows.push(item);
      }
    }

    if (activeRows.length === 0) continue;

    const lineChoices = ov.fieldChoices.get(group.key);
    const { fields, conflicts, changes, notices: fieldNotices } = resolveGroupFields(
      activeRows,
      group.matchedExisting,
      lineChoices,
    );

    const isMatched = group.matchedExisting !== null;
    const batchResult = isMatched
      ? { batches: [], blocking: null, notices: [] as string[], lotConflicts: [] }
      : buildGroupBatches(activeRows, Boolean(options.hasLotColumn), lineChoices);

    const allConflicts = [...conflicts, ...batchResult.lotConflicts];
    const blocking = group.blocking ?? batchResult.blocking;
    const notices = [...fieldNotices, ...batchResult.notices];

    if (!isMatched && !blocking) {
      const hasAnySellingPrice = activeRows.some((r) => r.row.sellingPrice !== undefined);
      if (!hasAnySellingPrice) notices.push("no selling price");
      for (const batch of batchResult.batches) {
        if (isBatchExpired(batch.expiryDate, todayIso)) {
          notices.push(`already expired (${batch.expiryDate})`);
        }
      }
    }

    const firstIdKey = buildIdentityKey(activeRows[0].row);
    const suggestion = !isMatched && !blocking ? findNearSuggestion(firstIdKey, existingIndex) : null;
    if (suggestion) {
      notices.push(`Similar to existing '${suggestion.name}'`);
    }

    let recountTarget: number | null = null;
    if (isMatched && options.updateStockForMatched) {
      const qtyRows = activeRows.filter(
        (r) => r.row.quantity !== undefined && Number.isInteger(r.row.quantity) && r.row.quantity >= 0,
      );
      if (qtyRows.length > 0) {
        recountTarget = qtyRows.reduce((sum, r) => sum + (r.row.quantity ?? 0), 0);
      }
    }

    const stockDiffers =
      isMatched &&
      recountTarget !== null &&
      recountTarget !== (group.matchedExisting?.currentStock ?? 0);

    let action: PlanLine["action"];
    if (blocking) {
      action = "conflict";
    } else if (isMatched) {
      action = changes.length > 0 || stockDiffers ? "update" : "no_change";
    } else {
      action = "create";
    }

    lines.push({
      key: group.key,
      action,
      sheetRows: activeRows.map((r) => r.sheetRow),
      matchedProductId: group.matchedExisting?.id ?? null,
      matchedName: group.matchedExisting?.name ?? null,
      fields,
      changes,
      batches: batchResult.batches,
      recountTarget,
      currentStock: group.matchedExisting?.currentStock ?? null,
      conflicts: allConflicts,
      blocking,
      notices,
      suggestion,
      suggestionSourceKey: group.suggestionSourceKey,
      included: !ov.excludedLines.has(group.key),
    });
  }

  const createLinesByName = new Map<string, PlanLine[]>();
  for (const line of lines) {
    if (line.action !== "create") continue;
    const nk = normalise(String(line.fields.name ?? ""));
    const list = createLinesByName.get(nk) ?? [];
    list.push(line);
    createLinesByName.set(nk, list);
  }
  for (const group of createLinesByName.values()) {
    if (group.length > 1) {
      for (const line of group) {
        line.notices.push("same name in another category or size");
      }
    }
  }

  lines.sort((a, b) => (a.sheetRows[0] ?? 0) - (b.sheetRows[0] ?? 0));

  const counts = {
    create: 0,
    update: 0,
    noChange: 0,
    conflict: 0,
    batches: 0,
    skipped: skipped.length,
    invalidCells: cellIssues.length,
  };
  for (const line of lines) {
    if (!line.included) continue;
    if (line.action === "create") {
      counts.create++;
      counts.batches += line.batches.length;
    } else if (line.action === "update") {
      counts.update++;
    } else if (line.action === "no_change") {
      counts.noChange++;
    } else if (line.action === "conflict") {
      counts.conflict++;
    }
  }

  return { lines, skipped, cellIssues, counts };
}
