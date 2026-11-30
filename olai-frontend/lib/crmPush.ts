/** CRM push toast helpers and skip detection. */

export const CRM_PUSH_SKIP_NO_EMAIL = "no_email";

export type CrmPushResult = {
  pushed?: number;
  failed?: number;
  skipped?: number;
  message?: string;
  error?: string;
  skip_reason?: string;
  results?: Array<{
    ok?: boolean;
    skipped?: boolean;
    skip_reason?: string;
    error?: string;
  }>;
};

export function isCrmPushNoEmailSkip(payload: CrmPushResult | null | undefined): boolean {
  if (!payload) return false;
  if (payload.skip_reason === CRM_PUSH_SKIP_NO_EMAIL) return true;
  const row = payload.results?.[0];
  if (row?.skip_reason === CRM_PUSH_SKIP_NO_EMAIL || row?.skipped) return true;
  const err = (payload.error || row?.error || "").toLowerCase();
  return err.includes("no email");
}

export function showCrmPushToast(
  toast: {
    success: (msg: string) => void;
    error: (msg: string) => void;
    (msg: string): void;
  },
  providerLabel: string,
  res: CrmPushResult | null | undefined,
  fallbackError: string,
) {
  const pushed = res?.pushed ?? 0;
  const failed = res?.failed ?? 0;
  const skipped = res?.skipped ?? 0;
  const message = res?.message || res?.error;

  if (pushed > 0 && failed === 0 && skipped === 0) {
    toast.success(message || `Pushed ${pushed} lead(s) to ${providerLabel}.`);
    return;
  }

  if (pushed > 0 && (failed > 0 || skipped > 0)) {
    toast(message || `Pushed ${pushed} to ${providerLabel}.`);
    return;
  }

  if (skipped > 0 && failed === 0 && pushed === 0) {
    toast(
      message ||
        `${skipped} lead(s) skipped — no email address. Add an email to push to ${providerLabel}.`,
    );
    return;
  }

  toast.error(message || fallbackError);
}

export function showCrmPushErrorToast(
  toast: {
    success: (msg: string) => void;
    error: (msg: string) => void;
    (msg: string): void;
  },
  error: unknown,
  providerLabel: string,
  fallbackError: string,
) {
  const details =
    error instanceof Error
      ? ((error as Error & { details?: CrmPushResult }).details ?? null)
      : null;

  if (isCrmPushNoEmailSkip(details)) {
    toast(
      details?.error ||
        details?.results?.[0]?.error ||
        `This lead has no email address. Add an email to push to ${providerLabel}.`,
    );
    return;
  }

  const msg = error instanceof Error ? error.message : fallbackError;
  toast.error(msg);
}
