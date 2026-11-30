"use client";

import { useEffect, useRef } from "react";
import { useSession } from "next-auth/react";
import posthog from "posthog-js";
import {
  consumePendingLoginMethod,
  initPostHog,
  syncPostHogCaptureForEmail,
} from "@/lib/posthog-client";
import {
  isExcludedAnalyticsEmail,
  isPostHogEnabled,
} from "@/lib/posthogEnabled";

/**
 * Ensures PostHog is initialized on production, then identifies the user.
 * Init is also attempted from instrumentation-client.ts; this is a Pages Router fallback.
 * @mathiverse.com accounts are opted out and never identified.
 */
type SessionUser = {
  id?: string | number;
  email?: string | null;
  name?: string | null;
};

export function PostHogIdentify() {
  const { data: session, status } = useSession();
  const lastDistinctId = useRef<string | null>(null);

  useEffect(() => {
    if (!isPostHogEnabled()) return;
    initPostHog();
  }, []);

  useEffect(() => {
    if (status === "loading") return;
    if (!isPostHogEnabled()) return;
    if (!process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN) return;
    if (!posthog.__loaded) {
      initPostHog();
      if (!posthog.__loaded) return;
    }

    const user = session?.user as SessionUser | undefined;

    if (status === "authenticated" && user?.id != null) {
      const distinctId = String(user.id);

      if (isExcludedAnalyticsEmail(user.email)) {
        if (lastDistinctId.current !== distinctId) {
          posthog.reset();
          lastDistinctId.current = distinctId;
        }
        consumePendingLoginMethod();
        syncPostHogCaptureForEmail(user.email);
        return;
      }

      if (lastDistinctId.current === distinctId) return;

      syncPostHogCaptureForEmail(user.email);
      posthog.identify(distinctId, {
        email: user.email,
        name: user.name,
      });
      lastDistinctId.current = distinctId;
      const pendingMethod = consumePendingLoginMethod();
      if (pendingMethod) {
        posthog.capture("user_logged_in", { method: pendingMethod });
      }
      return;
    }

    if (lastDistinctId.current != null) {
      posthog.reset();
      lastDistinctId.current = null;
    }
    syncPostHogCaptureForEmail(null);
  }, [session, status]);

  return null;
}
