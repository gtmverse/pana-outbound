import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/router";

type NavigationTarget = string | (() => void);

export type UnsavedFormGuardDialogState = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onStay: () => void;
  onDiscard: () => void;
  onSave: () => void;
  saving?: boolean;
};

type UseUnsavedFormGuardOptions = {
  isDirty: boolean;
  enabled?: boolean;
};

function normalizePath(pathWithQuery: string): string {
  if (!pathWithQuery) return "";
  return pathWithQuery.startsWith("/") ? pathWithQuery : `/${pathWithQuery}`;
}

/** Keep the address bar aligned with a known-good path (abort can desync it). */
function syncBrowserUrl(pathWithQuery: string) {
  if (typeof window === "undefined") return;
  const next = normalizePath(pathWithQuery);
  if (!next) return;
  const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  if (current === next) return;
  window.history.pushState(window.history.state, "", next);
}

function restoreUrlSoon(pathWithQuery: string) {
  const path = normalizePath(pathWithQuery);
  if (!path) return;
  syncBrowserUrl(path);
  // Next may rewrite history after our abort handler returns — re-apply.
  queueMicrotask(() => syncBrowserUrl(path));
  window.setTimeout(() => syncBrowserUrl(path), 0);
  window.setTimeout(() => syncBrowserUrl(path), 50);
}

export function useUnsavedFormGuard({
  isDirty,
  enabled = true,
}: UseUnsavedFormGuardOptions) {
  const router = useRouter();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const pendingTargetRef = useRef<NavigationTarget | null>(null);
  /** When true, the next route change(s) are allowed through. */
  const allowNavigationRef = useRef(false);
  const onDiscardCallbackRef = useRef<(() => void) | null>(null);
  const onSaveCallbackRef = useRef<
    (() => void | Promise<void> | boolean | Promise<boolean>) | null
  >(null);
  const isDirtyRef = useRef(isDirty);
  const enabledRef = useRef(enabled);
  /** Last path Next successfully completed — never trust asPath during an abort. */
  const safePathRef = useRef(router.asPath);

  isDirtyRef.current = isDirty;
  enabledRef.current = enabled;

  const bypassAndNavigate = useCallback(
    (target: NavigationTarget) => {
      allowNavigationRef.current = true;
      if (typeof target === "string") {
        void router.push(target);
      } else {
        target();
      }
    },
    [router],
  );

  const runPendingNavigation = useCallback(() => {
    const target = pendingTargetRef.current;
    pendingTargetRef.current = null;
    if (!target) {
      allowNavigationRef.current = false;
      return;
    }
    bypassAndNavigate(target);
  }, [bypassAndNavigate]);

  /** Navigate without prompting, e.g. after a successful in-page save. */
  const navigateWithoutGuard = useCallback(
    (target: NavigationTarget) => {
      pendingTargetRef.current = null;
      bypassAndNavigate(target);
    },
    [bypassAndNavigate],
  );

  const requestNavigation = useCallback(
    (target: NavigationTarget, options?: { onDiscard?: () => void }) => {
      if (!enabled || !isDirty) {
        bypassAndNavigate(target);
        return;
      }
      pendingTargetRef.current = target;
      onDiscardCallbackRef.current = options?.onDiscard ?? null;
      setDialogOpen(true);
    },
    [enabled, isDirty, bypassAndNavigate],
  );

  const stay = useCallback(() => {
    pendingTargetRef.current = null;
    onDiscardCallbackRef.current = null;
    setDialogOpen(false);
    restoreUrlSoon(safePathRef.current);
  }, []);

  const discard = useCallback(() => {
    onDiscardCallbackRef.current?.();
    onDiscardCallbackRef.current = null;
    setDialogOpen(false);
    runPendingNavigation();
  }, [runPendingNavigation]);

  const registerSaveHandler = useCallback(
    (
      handler: () => void | Promise<void> | boolean | Promise<boolean>,
    ) => {
      onSaveCallbackRef.current = handler;
    },
    [],
  );

  const saveAndLeave = useCallback(async () => {
    const handler = onSaveCallbackRef.current;
    if (!handler) return;
    setSaving(true);
    try {
      const result = await handler();
      if (result === false) return;
      // Form should now be clean. Go to the route the user originally requested.
      setDialogOpen(false);
      runPendingNavigation();
    } finally {
      setSaving(false);
    }
  }, [runPendingNavigation]);

  useEffect(() => {
    if (!enabled || !isDirty) return;
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [enabled, isDirty]);

  useEffect(() => {
    if (router.isReady) {
      safePathRef.current = router.asPath;
    }

    const handleComplete = (url: string) => {
      safePathRef.current = url;
      allowNavigationRef.current = false;
    };

    const handleRouteChangeStart = (url: string) => {
      if (allowNavigationRef.current) return;
      if (!enabledRef.current || !isDirtyRef.current) return;

      pendingTargetRef.current = url;
      setDialogOpen(true);
      router.events.emit("routeChangeError");
      restoreUrlSoon(safePathRef.current);
      throw "Route change blocked: unsaved form changes";
    };

    router.events.on("routeChangeComplete", handleComplete);
    router.events.on("routeChangeStart", handleRouteChangeStart);
    return () => {
      router.events.off("routeChangeComplete", handleComplete);
      router.events.off("routeChangeStart", handleRouteChangeStart);
    };
  }, [router]);

  const dialog: UnsavedFormGuardDialogState = {
    open: dialogOpen,
    onOpenChange: (open) => {
      if (!open) stay();
      else setDialogOpen(true);
    },
    onStay: stay,
    onDiscard: discard,
    onSave: () => {
      void saveAndLeave();
    },
    saving,
  };

  return {
    requestNavigation,
    navigateWithoutGuard,
    registerSaveHandler,
    dialog,
    isBlocking: dialogOpen,
  };
}
