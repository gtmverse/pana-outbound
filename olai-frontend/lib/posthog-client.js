import posthog from "posthog-js";
import {
  isExcludedAnalyticsEmail,
  isPostHogEnabled,
} from "@/lib/posthogEnabled";

export { isExcludedAnalyticsEmail };

const PENDING_LOGIN_METHOD_KEY = "posthog_pending_login_method";

export function rememberPendingLoginMethod(method) {
  if (typeof window === "undefined" || !method) return;
  try {
    sessionStorage.setItem(PENDING_LOGIN_METHOD_KEY, method);
  } catch {
    // Ignore quota / private-mode failures
  }
}

export function consumePendingLoginMethod() {
  if (typeof window === "undefined") return null;
  try {
    const method = sessionStorage.getItem(PENDING_LOGIN_METHOD_KEY);
    if (method) sessionStorage.removeItem(PENDING_LOGIN_METHOD_KEY);
    return method;
  } catch {
    return null;
  }
}

/**
 * Idempotent client-side PostHog init. Safe to call from instrumentation-client
 * and from React (Pages Router fallback).
 *
 * Capture stays off until syncPostHogCaptureForEmail() opts in, so excluded
 * users (and the session-loading window) do not send events.
 */
export function initPostHog() {
  if (typeof window === "undefined") return false;
  if (!isPostHogEnabled()) return false;

  const token = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN;
  if (!token) return false;

  if (posthog.__loaded) return true;

  posthog.init(token, {
    api_host: "/ingest",
    ui_host: process.env.NEXT_PUBLIC_POSTHOG_HOST?.includes("eu")
      ? "https://eu.posthog.com"
      : "https://us.posthog.com",
    defaults: "2026-01-30",
    capture_exceptions: true,
    opt_out_capturing_by_default: true,
    debug: false,
  });
  posthog.opt_out_capturing();

  return true;
}

/**
 * Opt out for excluded emails; opt in for everyone else once session is known.
 * @param {string | null | undefined} email
 */
export function syncPostHogCaptureForEmail(email) {
  if (typeof window === "undefined") return;
  if (!initPostHog()) return;
  if (!posthog.__loaded) return;

  if (isExcludedAnalyticsEmail(email)) {
    posthog.opt_out_capturing();
    return;
  }

  posthog.opt_in_capturing();
}

/**
 * Capture a product analytics event. No-ops outside production / when unloaded
 * or when the current user has opted out (e.g. @mathiverse.com).
 * @param {string} event
 * @param {Record<string, unknown>} [properties]
 */
export function captureProductEvent(event, properties = {}) {
  if (typeof window === "undefined") return;
  if (!isPostHogEnabled()) return;
  if (isExcludedAnalyticsEmail(properties.email)) return;
  initPostHog();
  if (!posthog.__loaded) return;
  if (
    typeof posthog.has_opted_out_capturing === "function" &&
    posthog.has_opted_out_capturing()
  ) {
    return;
  }
  posthog.capture(event, properties);
}
