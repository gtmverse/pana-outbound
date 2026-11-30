/** Client-side form draft persistence (sessionStorage with TTL). */

export const FORM_DRAFT_EXPIRY_MS = 30 * 60 * 1000; // 30 minutes

export type FormDraftType =
  | "event"
  | "lead"
  | "expense";

type StoredDraft<T> = {
  savedAt: number;
  data: T;
};

export function buildFormDraftKey(
  workspaceId: string,
  formType: FormDraftType,
  entityId = "new",
): string {
  return `form_draft:${workspaceId}:${formType}:${entityId}`;
}

function canUseSessionStorage(): boolean {
  return (
    typeof window !== "undefined" && typeof window.sessionStorage !== "undefined"
  );
}

export function loadFormDraft<T>(key: string): StoredDraft<T> | null {
  if (!canUseSessionStorage()) return null;
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredDraft<T>;
    if (!parsed?.savedAt || parsed.data === undefined) {
      sessionStorage.removeItem(key);
      return null;
    }
    if (Date.now() - parsed.savedAt > FORM_DRAFT_EXPIRY_MS) {
      sessionStorage.removeItem(key);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function saveFormDraft<T>(key: string, data: T): void {
  if (!canUseSessionStorage()) return;
  try {
    const payload: StoredDraft<T> = { savedAt: Date.now(), data };
    sessionStorage.setItem(key, JSON.stringify(payload));
  } catch {
    // Quota or serialization errors — ignore draft save.
  }
}

export function clearFormDraft(key: string): void {
  if (!canUseSessionStorage()) return;
  try {
    sessionStorage.removeItem(key);
  } catch {
    // ignore
  }
}

export function formsAreEqual(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}
