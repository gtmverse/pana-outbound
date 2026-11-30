import {
  useEffect,
  type Dispatch,
  type FormEvent,
  type ReactNode,
  type SetStateAction,
} from "react";
import { X } from "lucide-react";
import { DEFAULT_COLORS } from "@/components/business-cards/color-palettes";
import type { LeadCaptureConfig } from "./types";
import LeadCaptureFormFields from "./LeadCaptureFormFields";

/** In-card overlay — parent must be `relative` (e.g. business card frame). */
export function LeadCaptureCardOverlay({
  open,
  onOpenChange,
  children,
  showCloseButton = true,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
  /** Icon button top-right (in addition to backdrop click + Escape). */
  showCloseButton?: boolean;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onOpenChange(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onOpenChange]);

  if (!open) return null;

  return (
    <div
      className="absolute inset-0 z-[100] flex items-center justify-center overflow-hidden rounded-2xl"
      role="presentation"
    >
      <button
        type="button"
        className="absolute inset-0 rounded-2xl bg-black/50"
        onClick={() => onOpenChange(false)}
        aria-label="Close"
      />
      <div
        className="relative z-10 mx-3 flex max-h-[min(92vh,640px)] min-h-0 w-full max-w-[340px] flex-col overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-xl"
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.stopPropagation()}
      >
        {showCloseButton ? (
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="absolute right-2 top-2 z-20 flex h-9 w-9 items-center justify-center rounded-full text-gray-500 transition-colors hover:bg-gray-100 hover:text-gray-800"
            aria-label="Close"
          >
            <X className="h-5 w-5" strokeWidth={2} />
          </button>
        ) : null}
        {children}
      </div>
    </div>
  );
}

interface PublicLeadCaptureDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  leadCapture: LeadCaptureConfig;
  /** Card template primary — matches Save Contact / Connect styling (not app branding). */
  primaryColor?: string;
  cardDisplayName?: string;
  formValues: Record<string, string>;
  setFormValues: Dispatch<SetStateAction<Record<string, string>>>;
  onSubmit: (e: FormEvent) => void | Promise<void>;
  submitting: boolean;
  error: string | null;
}

export default function PublicLeadCaptureDialog({
  open,
  onOpenChange,
  leadCapture,
  primaryColor,
  cardDisplayName,
  formValues,
  setFormValues,
  onSubmit,
  submitting,
  error,
}: PublicLeadCaptureDialogProps) {
  const fields = leadCapture.fields || [];
  const title = leadCapture.header?.title || "Stay in touch";
  const ctaBg = primaryColor?.trim() || DEFAULT_COLORS.primary;

  const onFieldChange = (fieldId: string, value: string) => {
    setFormValues((prev) => ({ ...prev, [fieldId]: value }));
  };

  const disclaimerText = (leadCapture.disclaimer ?? "").trim();

  return (
    <LeadCaptureCardOverlay open={open} onOpenChange={onOpenChange}>
      {/* min-h-0 + flex-1: fill modal panel; fields scroll, footer (CTA + disclaimer) stays visible */}
      <div className="flex min-h-0 w-full flex-1 flex-col">
        <div className="shrink-0 border-b border-gray-100 px-4 pb-3 pr-12 pt-4">
          <h2 className="text-lg font-semibold leading-tight text-gray-900">
            {title}
          </h2>
          {cardDisplayName ? (
            <p className="mt-1 text-left text-sm text-gray-500">
              With {cardDisplayName}
            </p>
          ) : null}
        </div>
        <form
          onSubmit={onSubmit}
          className="flex min-h-0 flex-1 flex-col"
        >
          <div className="min-h-0 max-h-[min(48vh,320px)] flex-1 overflow-y-auto overflow-x-hidden px-4 py-3 sm:max-h-[min(54vh,420px)]">
            {fields.length === 0 ? (
              <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
                No fields configured for this form yet.
              </p>
            ) : (
              <LeadCaptureFormFields
                fields={fields}
                values={formValues}
                onChange={onFieldChange}
              />
            )}
          </div>
          <div className="shrink-0 border-t border-gray-100 bg-white px-4 pb-4 pt-3">
            {error ? (
              <p className="mb-2 text-sm text-red-600" role="alert">
                {error}
              </p>
            ) : null}
            <button
              type="submit"
              disabled={submitting || fields.length === 0}
              className="w-full rounded-xl px-4 py-3.5 text-base font-semibold text-white shadow-sm transition-opacity hover:opacity-95 disabled:opacity-60"
              style={{ backgroundColor: ctaBg }}
            >
              {submitting ? "Sending…" : leadCapture.cta_label || "Connect"}
            </button>
            {disclaimerText ? (
              <p className="mt-3 text-center text-[10px] leading-relaxed text-gray-500">
                {disclaimerText}
              </p>
            ) : null}
          </div>
        </form>
      </div>
    </LeadCaptureCardOverlay>
  );
}
