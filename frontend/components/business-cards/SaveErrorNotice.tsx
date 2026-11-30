import toast from "react-hot-toast";
import { AlertCircle, X } from "lucide-react";

type ApiError = Error & { status?: number; details?: Record<string, unknown> };

const FIELD_LABELS: Record<string, string> = {
  full_name: "Name",
  work_email: "Email",
  phone_number: "Phone number",
  phone_country_code: "Phone country code",
  website: "Website",
  address: "Address",
  public_slug: "Card link",
  social_links: "Links",
  card_avatar_url: "Profile photo",
  company_logo: "Company logo",
  design: "Custom design",
  layout_id: "Template",
};

type Explained = { title: string; reason: string; action: "retry" | "fix" | "signin"; field?: string };

/** Turns a failed save into what happened and what to do next. */
export function explainSaveError(error: unknown): Explained {
  const err = (error || {}) as ApiError;
  const status = err.status;
  const details = err.details && typeof err.details === "object" ? err.details : {};
  const fieldKey = Object.keys(details).find((key) => FIELD_LABELS[key]);

  if (!status && /fetch|network|load failed/i.test(err.message || "")) {
    return { title: "Can't reach the server", reason: "Check your internet connection. Your changes are still here.", action: "retry" };
  }
  if (status === 401 || /session|login/i.test(err.message || "")) {
    return { title: "You've been signed out", reason: "Sign in again, then save. Keep this tab open so your changes aren't lost.", action: "signin" };
  }
  if (status === 400 && fieldKey) {
    const raw = details[fieldKey];
    const message = Array.isArray(raw) ? String(raw[0]) : typeof raw === "string" ? raw : "Please check this field.";
    return { title: `Check ${FIELD_LABELS[fieldKey]}`, reason: message, action: "fix", field: fieldKey };
  }
  if (status === 403) {
    return { title: "You can't save this card", reason: err.message || "Your plan or role doesn't allow this change.", action: "retry" };
  }
  if (status && status >= 500) {
    return { title: "Something went wrong on our side", reason: "The server couldn't save your card. Your changes are still here, so try again in a moment.", action: "retry" };
  }
  const message = err.message && err.message !== "Request failed" ? err.message : "";
  return { title: "Your card wasn't saved", reason: message || "Please try again. Your changes are still here.", action: "retry" };
}

/** Save-failed notice with the reason and one clear next step. */
export function showSaveError(
  error: unknown,
  { onRetry, onFix }: { onRetry: () => void; onFix?: (field: string) => void },
) {
  const info = explainSaveError(error);
  const primary =
    info.action === "fix" && onFix
      ? { label: `Edit ${info.title.replace(/^Check /, "").toLowerCase()}`, run: () => onFix(info.field || "") }
      : info.action === "signin"
        ? { label: "Sign in", run: () => window.open("/login", "_blank", "noopener") }
        : { label: "Try again", run: onRetry };

  toast.custom(
    (t) => (
      <div
        role="alert"
        className={`pointer-events-auto flex w-[360px] gap-3 rounded-xl border border-red-100 bg-white p-4 shadow-lg transition-all dark:border-red-900/50 dark:bg-zinc-900 ${
          t.visible ? "opacity-100" : "opacity-0"
        }`}
      >
        <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-500" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">{info.title}</p>
          <p className="mt-1 text-[13px] leading-snug text-gray-600 dark:text-gray-400">{info.reason}</p>
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              onClick={() => {
                toast.dismiss(t.id);
                primary.run();
              }}
              className="rounded-lg bg-gray-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-gray-800 cursor-pointer dark:bg-white dark:text-gray-900"
            >
              {primary.label}
            </button>
            <button
              type="button"
              onClick={() => toast.dismiss(t.id)}
              className="rounded-lg px-3 py-1.5 text-xs font-medium text-gray-600 hover:bg-gray-100 cursor-pointer dark:text-gray-300 dark:hover:bg-zinc-800"
            >
              Dismiss
            </button>
          </div>
        </div>
        <button type="button" aria-label="Close" onClick={() => toast.dismiss(t.id)} className="h-6 w-6 shrink-0 rounded-md text-gray-400 hover:text-gray-600 cursor-pointer">
          <X className="mx-auto h-4 w-4" />
        </button>
      </div>
    ),
    { id: "card-save-error", duration: 12000, position: "top-right" },
  );
}
