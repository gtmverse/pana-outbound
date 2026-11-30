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
import {
  queryStringFromAsPath,
  workspacePath,
  workspaceSuffixFromAsPath,
} from "@/lib/workspacePath";
import {
  getPlanSegmentFromMe,
  isIndividualOnlyWorkspacePath,
  isTeamOnlyWorkspacePath,
} from "@/lib/authConfig";
import { absoluteTeamUrl } from "@/lib/productConfig";

const FIRST_ENTRY_KEY = "olai-first-product-entry";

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
    // Resume links point at /onboarding?step=N; keep the step through sign-in.
    const loginUrl = path.startsWith("/onboarding")
      ? `/login?next=${encodeURIComponent(router.asPath || "/onboarding")}`
      : "/login";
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
            router.replace(loginUrl);
            return;
          }
          sessionStorage.setItem("session-resync", "1");
          window.location.reload();
          return;
        }
      } catch {
        return;
      }
      if (!cancelled) router.replace(loginUrl);
    })();
    return () => {
      cancelled = true;
    };
  }, [router, status]);

  const activeId = userData?.active_workspace?.id;
  const memberships = userData?.memberships ?? [];
  const planSegment = getPlanSegmentFromMe(userData);
  const onboardingExempt = Boolean(
    userData?.user?.workspace_onboarding_exempt,
  );
  const requiresSubscription = Boolean(
    userData?.active_workspace?.individual_requires_subscription,
  );
  const userId = userData?.user?.id;
  const urlWorkspaceId = Array.isArray(router.query.workspaceId)
    ? router.query.workspaceId[0]
    : router.query.workspaceId;
  const inOlaiProduct =
    planSegment === "individual" &&
    !requiresSubscription &&
    urlWorkspaceId != null &&
    memberships.some((m) => String(m.workspace) === String(urlWorkspaceId));

  // First authenticated load of the main Olai product after onboarding and
  // the paywall. The backend re-checks eligibility and records it once.
  useEffect(() => {
    if (!inOlaiProduct || !userId) return;
    const key = `${FIRST_ENTRY_KEY}:${userId}`;
    try {
      if (localStorage.getItem(key)) return;
    } catch {
      // storage unavailable: the backend call is idempotent anyway
    }
    let cancelled = false;
    apiClient
      .recordOlaiFirstProductEntry()
      .then((res) => {
        if (cancelled || !res?.recorded) return;
        try {
          localStorage.setItem(key, "1");
        } catch {
          // ignore
        }
      })
      .catch(() => null);
    return () => {
      cancelled = true;
    };
  }, [inOlaiProduct, userId]);

  useEffect(() => {
    if (!router.isReady || !userData) return;

    ensureLastWorkspaceValid(memberships, activeId);

    // Explicit team users → Events app when cutover flag is on (off by default
    // so Olai can run locally without frontend on :3000).
    if (
      planSegment === "team" &&
      process.env.NEXT_PUBLIC_TEAM_REDIRECT_ENABLED === "true" &&
      typeof window !== "undefined"
    ) {
      const teamOrigin = absoluteTeamUrl("/");
      try {
        const target = new URL(teamOrigin);
        if (target.origin !== window.location.origin) {
          const path = router.asPath || "/";
          window.location.replace(`${target.origin}${path}`);
          return;
        }
      } catch {
        // ignore malformed NEXT_PUBLIC_TEAM_APP_URL
      }
    }

    // Individual unpaid: stay on the paywall. Closing Stripe and opening
    // olai.pana.space must not drop them into the product.
    if (
      planSegment === "individual" &&
      requiresSubscription &&
      !onboardingExempt
    ) {
      const path = router.pathname || "";
      if (
        path !== "/onboarding" &&
        path !== "/login" &&
        path !== "/signup" &&
        !path.startsWith("/auth/")
      ) {
        router.replace("/onboarding?step=2");
        return;
      }
    }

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

      const as = router.asPath || "";
      const suffix = workspaceSuffixFromAsPath(as);
      if (planSegment === "individual" && isTeamOnlyWorkspacePath(suffix)) {
        router.replace(workspacePath(paramStr, "/home"));
        return;
      }
      if (planSegment === "team" && isIndividualOnlyWorkspacePath(suffix)) {
        router.replace(workspacePath(paramStr, "/dashboard"));
        return;
      }
      return;
    }

    // URL workspace is not in memberships (removed, invalid link, etc.)
    if (!activeId) {
      router.replace("/");
      return;
    }

    if (paramStr === String(activeId)) return;

    const as = router.asPath || "";
    if (!as.includes("/events/")) return;

    const suffix = workspaceSuffixFromAsPath(as);
    const query = queryStringFromAsPath(as);
    router.replace(workspacePath(activeId, suffix) + query);
  }, [
    router.isReady,
    router.asPath,
    router.pathname,
    router.query.workspaceId,
    activeId,
    userData,
    memberships,
    planSegment,
    requiresSubscription,
    onboardingExempt,
  ]);

  const path = router.pathname || "";
  const holdForPaywall =
    status === "authenticated" &&
    Boolean(userData) &&
    planSegment === "individual" &&
    requiresSubscription &&
    !onboardingExempt &&
    path !== "/onboarding" &&
    path !== "/login" &&
    path !== "/signup";

  if (holdForPaywall) return null;

  return children;
}
