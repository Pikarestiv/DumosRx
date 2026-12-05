export function groupParentAndChildLines<T>(
  lines: readonly T[],
  getId: (line: T) => string,
  getParentId: (line: T) => string | null | undefined,
): T[] {
  const parents: T[] = [];
  const childrenByParent = new Map<string, T[]>();

  for (const line of lines) {
    const parentId = getParentId(line);
    if (!parentId) {
      parents.push(line);
      continue;
    }
    const list = childrenByParent.get(parentId) ?? [];
    list.push(line);
    childrenByParent.set(parentId, list);
  }

  const parentIds = new Set(parents.map(getId));
  const ordered: T[] = [];
  for (const parent of parents) {
    ordered.push(parent, ...(childrenByParent.get(getId(parent)) ?? []));
  }
  for (const line of lines) {
    const parentId = getParentId(line);
    if (parentId && !parentIds.has(parentId)) {
      ordered.push(line);
    }
  }
  return ordered;
}

export function orderParentLinesFirst<T>(
  lines: readonly T[],
  getParentId: (line: T) => string | null | undefined,
): T[] {
  const roots: T[] = [];
  const children: T[] = [];
  for (const line of lines) {
    if (getParentId(line)) children.push(line);
    else roots.push(line);
  }
  return [...roots, ...children];
}
