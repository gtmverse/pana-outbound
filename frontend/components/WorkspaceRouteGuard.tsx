// @ts-nocheck
import { useEffect, type ReactNode } from "react";
import { useRouter } from "next/router";
import { useSession } from "next-auth/react";
import useSWR, { mutate } from "swr";
import apiClient from "@/lib/apiClient";
import {
  ensureLastWorkspaceValid,
  getLastWorkspaceId,
  setLastWorkspaceId,
} from "@/lib/lastWorkspace";

/**
 * Keeps URL workspace, last-used preference, and /users/ active_workspace aligned.
 * Rewrites only when the URL workspace is not one of the user's memberships.
 */
export default function WorkspaceRouteGuard({ children }: { children: ReactNode }) {
  const router = useRouter();
  const { status } = useSession();
  const { data: userData } = useSWR(
    status === "authenticated" ? "user-profile" : null,
    () => apiClient.getMe(),
    { shouldRetryOnError: false, errorRetryCount: 0, revalidateOnFocus: false },
  );

  useEffect(() => {
    if (status === "authenticated") {
      sessionStorage.removeItem("session-resync");
    }
  }, [status]);

  useEffect(() => {
    if (!router.isReady || status !== "unauthenticated") return;
    const path = router.pathname || "";
    if (path === "/login" || path === "/signup" || path.startsWith("/auth/")) return;
    let cancelled = false;
    (async () => {
      try {
        const response = await fetch("/api/auth/session", {
          credentials: "same-origin",
          cache: "no-store",
        });
        const data = await response.json();
        if (cancelled) return;
        if (data?.user && data.error !== "RefreshAccessTokenError") {
          if (sessionStorage.getItem("session-resync") === "1") {
            sessionStorage.removeItem("session-resync");
            router.replace("/login");
            return;
          }
          sessionStorage.setItem("session-resync", "1");
          window.location.reload();
          return;
        }
      } catch {
        return;
      }
      if (!cancelled) router.replace("/login");
    })();
    return () => {
      cancelled = true;
    };
  }, [router, status]);

  const activeId = userData?.active_workspace?.id;
  const memberships = userData?.memberships ?? [];

  useEffect(() => {
    if (!router.isReady || !userData) return;

    ensureLastWorkspaceValid(memberships, activeId);

    const raw = router.query.workspaceId;
    const param = Array.isArray(raw) ? raw[0] : raw;
    if (param == null) return;

    const paramStr = String(param);
    const membership = memberships.find(
      (m) => String(m.workspace) === paramStr,
    );
    const scheduledAt = membership?.workspace_deletion_scheduled_at;

    if (scheduledAt) {
      router.replace(
        `/workspace-scheduled-deletion?date=${encodeURIComponent(scheduledAt)}`,
      );
      return;
    }

    const hasAccess = Boolean(membership);

    if (hasAccess) {
      // Persist preference from URL on load/navigation (not from switch click handlers).
      if (getLastWorkspaceId() !== paramStr) {
        setLastWorkspaceId(paramStr);
      }
      if (activeId == null || String(activeId) !== paramStr) {
        void mutate(
          "user-profile",
          () => apiClient.getMe(paramStr),
          { revalidate: false },
        );
      }
      return;
    }

    // URL workspace is not in memberships (removed, invalid link, etc.)
    if (!activeId) {
      router.replace("/");
    }
  }, [
    router.isReady,
    router.asPath,
    router.pathname,
    router.query.workspaceId,
    activeId,
    userData,
    memberships,
  ]);

  return children;
}
