import { useCallback, useEffect, useMemo, useRef } from "react";

import {
  buildFormDraftKey,
  formsAreEqual,
  type FormDraftType,
} from "@/lib/formDraftStorage";
import { useFormDraft, useFormDraftRestore } from "@/hooks/useFormDraft";
import { useUnsavedFormGuard } from "@/hooks/useUnsavedFormGuard";

type UseFormPagePersistenceOptions<T> = {
  workspaceId?: string;
  formType: FormDraftType;
  entityId?: string;
  formData: T;
  baseline: T | null;
  ready?: boolean;
  enableDraft?: boolean;
  enableGuard?: boolean;
  onRestore?: (data: T) => void;
};

export function useFormPagePersistence<T>({
  workspaceId,
  formType,
  entityId = "new",
  formData,
  baseline,
  ready = true,
  enableDraft = true,
  enableGuard = true,
  onRestore,
}: UseFormPagePersistenceOptions<T>) {
  const storageKey = workspaceId
    ? buildFormDraftKey(workspaceId, formType, entityId)
    : null;

  const isDirty = useMemo(
    () => baseline !== null && !formsAreEqual(formData, baseline),
    [formData, baseline],
  );

  useFormDraftRestore({
    storageKey,
    ready: ready && enableDraft && Boolean(onRestore),
    enabled: enableDraft,
    onRestore: onRestore ?? (() => {}),
  });

  const { clearDraft } = useFormDraft({
    storageKey,
    data: formData,
    enabled: ready && enableDraft,
    isDirty,
  });

  const guard = useUnsavedFormGuard({
    isDirty,
    enabled: enableGuard && ready && baseline !== null,
  });

  const clearDraftRef = useRef(clearDraft);
  clearDraftRef.current = clearDraft;

  const requestLeave = useCallback(
    (target: string | (() => void)) => {
      guard.requestNavigation(target, {
        onDiscard: () => clearDraftRef.current(),
      });
    },
    [guard],
  );

  const navigateAfterSave = useCallback(
    (target: string | (() => void)) => {
      clearDraftRef.current();
      guard.navigateWithoutGuard(target);
    },
    [guard],
  );

  return {
    isDirty,
    clearDraft,
    requestLeave,
    navigateAfterSave,
    guard,
  };
}

export type FormNavigationGuardApi = {
  isDirty: boolean;
  clearDraft: () => void;
  requestLeave: (target: string | (() => void)) => void;
  navigateAfterSave: (target: string | (() => void)) => void;
  guard: ReturnType<typeof useUnsavedFormGuard>;
};

/** Register submit handler for the unsaved-changes dialog "Save" action. */
export function useRegisterFormSaveHandler(
  registerSaveHandler: (handler: () => void | Promise<void> | boolean | Promise<boolean>) => void,
  handler: () => void | Promise<void> | boolean | Promise<boolean>,
) {
  const handlerRef = useRef(handler);
  handlerRef.current = handler;

  useEffect(() => {
    registerSaveHandler(() => handlerRef.current());
  }, [registerSaveHandler]);
}
