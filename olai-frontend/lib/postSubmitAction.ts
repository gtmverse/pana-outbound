import type { FormSettings } from "@/components/forms/field-types";
import {
  isValidRedirect,
  openExternalUrlIfValid,
  redirectIfValid,
} from "@/lib/safeRedirect";

export type PostSubmitAction = "thank_you" | "redirect";
export type RedirectTarget = "same_tab" | "new_tab";

export function resolvePostSubmitAction(
  settings?: FormSettings | Record<string, unknown> | null,
): PostSubmitAction {
  const action = settings?.post_submit_action;
  if (action === "thank_you" || action === "redirect") return action;
  const url = String(settings?.redirect_url ?? "").trim();
  if (url) return "redirect";
  return "thank_you";
}

export function resolveRedirectTarget(
  settings?: FormSettings | Record<string, unknown> | null,
): RedirectTarget {
  return settings?.redirect_target === "new_tab" ? "new_tab" : "same_tab";
}

/** Apply configured redirect. Returns true when a valid URL was opened. */
export function applyFormRedirect(
  settings?: FormSettings | Record<string, unknown> | null,
): boolean {
  const url = String(settings?.redirect_url ?? "").trim();
  if (!isValidRedirect(url)) return false;

  if (resolveRedirectTarget(settings) === "new_tab") {
    return openExternalUrlIfValid(url);
  }

  redirectIfValid(url, 0);
  return true;
}

/**
 * After a successful submit: either redirect (no thank-you) or show thank-you.
 * Falls back to thank-you when redirect is selected but URL is missing/invalid.
 */
export function handlePostSubmit(
  settings?: FormSettings | Record<string, unknown> | null,
): { showThankYou: boolean; resetForm: boolean } {
  if (resolvePostSubmitAction(settings) === "redirect") {
    const applied = applyFormRedirect(settings);
    if (applied) {
      return {
        showThankYou: false,
        resetForm: resolveRedirectTarget(settings) === "new_tab",
      };
    }
  }
  return { showThankYou: true, resetForm: false };
}
