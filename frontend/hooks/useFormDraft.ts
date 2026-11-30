import { useCallback, useEffect, useRef } from "react";
import toast from "react-hot-toast";

import {
  clearFormDraft,
  loadFormDraft,
  saveFormDraft,
} from "@/lib/formDraftStorage";

type UseFormDraftOptions<T> = {
  storageKey: string | null;
  data: T;
  /** When false, skip autosave (e.g. form not initialized yet). */
  enabled?: boolean;
  /** Only persist when the form differs from its baseline. */
  isDirty?: boolean;
  debounceMs?: number;
};

export function useFormDraft<T>({
  storageKey,
  data,
  enabled = true,
  isDirty = true,
  debounceMs = 400,
}: UseFormDraftOptions<T>) {
  const clearDraft = useCallback(() => {
    if (storageKey) clearFormDraft(storageKey);
  }, [storageKey]);

  useEffect(() => {
    if (!storageKey || !enabled || !isDirty) return;
    const timer = window.setTimeout(() => {
      saveFormDraft(storageKey, data);
    }, debounceMs);
    return () => window.clearTimeout(timer);
  }, [storageKey, data, enabled, isDirty, debounceMs]);

  return { clearDraft };
}

type UseFormDraftRestoreOptions<T> = {
  storageKey: string | null;
  ready?: boolean;
  enabled?: boolean;
  onRestore: (data: T) => void;
  /** When true, show a toast after restoring. */
  notify?: boolean;
};

/** Restore a draft once when the form becomes ready. Returns whether a draft was restored. */
export function useFormDraftRestore<T>({
  storageKey,
  ready = true,
  enabled = true,
  onRestore,
  notify = true,
}: UseFormDraftRestoreOptions<T>) {
  const restoredRef = useRef(false);

  useEffect(() => {
    if (!ready || !enabled || !storageKey || restoredRef.current) return;
    restoredRef.current = true;
    const draft = loadFormDraft<T>(storageKey);
    if (!draft?.data) return;
    onRestore(draft.data);
    if (notify) {
      toast.success("Restored unsaved draft");
    }
  }, [ready, enabled, storageKey, onRestore, notify]);
}
