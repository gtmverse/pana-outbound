// ─── Permission tree helpers ─────────────────────────────────────────────────

export function setByPath(
  obj: Record<string, any>,
  path: string,
  value: boolean,
) {
  const parts = path.split(".");
  let cursor = obj;
  for (let i = 0; i < parts.length - 1; i++) {
    if (!cursor[parts[i]] || typeof cursor[parts[i]] !== "object") {
      cursor[parts[i]] = {};
    }
    cursor = cursor[parts[i]];
  }
  cursor[parts[parts.length - 1]] = value;
}

export function getByPath(
  obj: Record<string, any>,
  path: string,
): boolean {
  const parts = path.split(".");
  let cursor: any = obj;
  for (const part of parts) {
    cursor = cursor?.[part];
    if (cursor === undefined) return false;
  }
  return !!cursor;
}

/** Collect all dotted leaf paths under a subtree */
export function flattenLeaves(
  node: Record<string, any>,
  prefix: string,
): string[] {
  const leaves: string[] = [];
  for (const [key, val] of Object.entries(node || {})) {
    const fullKey = prefix ? `${prefix}.${key}` : key;
    if (typeof val === "boolean") {
      leaves.push(fullKey);
    } else if (val && typeof val === "object") {
      leaves.push(...flattenLeaves(val, fullKey));
    }
  }
  return leaves;
}

/** Set every boolean leaf under a subtree prefix to value */
export function applyToSubtree(
  draft: Record<string, any>,
  subtreePrefix: string,
  value: boolean,
) {
  const parts = subtreePrefix.split(".");
  let node: any = draft;
  for (const part of parts) {
    if (!node[part] || typeof node[part] !== "object") {
      node[part] = {};
    }
    node = node[part];
  }
  const setAll = (n: any) => {
    for (const key of Object.keys(n)) {
      if (typeof n[key] === "boolean") n[key] = value;
      else if (n[key] && typeof n[key] === "object") setAll(n[key]);
    }
  };
  setAll(node);
}

/** Returns true if every leaf under the subtree is true */
export function isSubtreeFullAccess(
  draft: Record<string, any>,
  template: Record<string, any>,
  subtreePrefix: string,
): boolean {
  const parts = subtreePrefix.split(".");
  let templateNode: any = template;
  let draftNode: any = draft;
  for (const part of parts) {
    templateNode = templateNode?.[part];
    draftNode = draftNode?.[part];
  }
  const leaves = flattenLeaves(templateNode || {}, "");
  if (leaves.length === 0) return false;
  return leaves.every((leaf) => getByPath(draftNode || {}, leaf));
}

export function prettyLabel(value: string) {
  return value
    .replace(/\./g, " ")
    .replace(/_/g, " ")
    .replace(/\b\w/g, (s) => s.toUpperCase());
}

/**
 * Deep-merges `saved` permissions onto a fresh copy of `template`.
 * Only keys that exist in the template are kept — stale/granular keys
 * from old permission schemas are silently dropped.
 * Missing keys fall back to the template default (false).
 */
export function mergeWithTemplate(
  template: Record<string, any>,
  saved: Record<string, any>,
): Record<string, any> {
  const result: Record<string, any> = {};
  for (const key of Object.keys(template)) {
    const tVal = template[key];
    const sVal = saved?.[key];
    if (tVal !== null && typeof tVal === "object") {
      result[key] = mergeWithTemplate(tVal, typeof sVal === "object" && sVal !== null ? sVal : {});
    } else {
      result[key] = typeof sVal === "boolean" ? sVal : tVal;
    }
  }
  return result;
}
