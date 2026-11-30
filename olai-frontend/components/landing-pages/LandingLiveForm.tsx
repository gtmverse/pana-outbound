// @ts-nocheck
import type { CSSProperties } from "react";
import { cn } from "@/lib/utils";
import { SectionLoader } from "@/components/ui/loader";
import DynamicFormRenderer from "@/components/forms/DynamicFormRenderer";
import { formBoxWidthClass } from "@/components/forms/field-types";
import { surfaceBackgroundStyles } from "@/components/forms/backgroundStyle";
import type { LiveLandingPayload } from "./landing-live-helpers";
import { LandingCopyInline } from "./landing-rich-text";

type LandingLiveFormProps = {
  formId: string;
  live: LiveLandingPayload;
  sectionTitle?: string;
  sectionSubtitle?: string;
  /** When false, only the form card (with form design settings) is shown. */
  showSectionCopy?: boolean;
  titleTypography?: { className: string; style?: CSSProperties };
  bodyTypography?: { className: string; style?: CSSProperties };
  className?: string;
};

export function LandingLiveForm({
  formId,
  live,
  sectionTitle,
  sectionSubtitle,
  showSectionCopy = true,
  titleTypography,
  bodyTypography,
  className,
}: LandingLiveFormProps) {
  const form = formId && live.formsById ? live.formsById[formId] : null;
  const rf = form as {
    fields?: unknown[];
    settings?: Record<string, unknown>;
    name?: string;
    description?: string;
  } | null;

  if (!formId) {
    return (
      <p className="mt-6 text-sm text-zinc-500">
        No registration form linked. Choose a published form in the landing editor.
      </p>
    );
  }

  if (!rf) {
    return (
      <div className="mt-8 flex min-h-[160px] items-center justify-center">
        <SectionLoader />
      </div>
    );
  }

  const s = rf.settings ?? {};
  const plainSectionTitle = String(sectionTitle || "").replace(/<[^>]+>/g, "").trim();
  const formTitle = String(s.form_title || "").trim() || plainSectionTitle || rf.name || "Register";
  const formDesc =
    String(s.form_description ?? rf.description ?? "").trim() || sectionSubtitle || "";
  const cardBg = s.form_bg_color;
  const isCentered = s.alignment === "center";
  const widthClass = formBoxWidthClass(s.form_box_width);

  return (
    <div className={cn("mt-8 w-full mx-auto", widthClass, className)}>
      {showSectionCopy && (sectionTitle || sectionSubtitle) ? (
        <div className={cn("mb-6", isCentered && "text-center")}>
          {sectionTitle ? (
            <h3
              className={titleTypography?.className || "text-xl font-semibold tracking-tight text-zinc-900"}
              style={titleTypography?.style}
            >
              <LandingCopyInline value={sectionTitle} />
            </h3>
          ) : null}
          {sectionSubtitle ? (
            <p
              className={cn(
                "mt-2",
                bodyTypography?.className || "text-sm leading-relaxed text-zinc-500",
              )}
              style={bodyTypography?.style}
            >
              <LandingCopyInline value={sectionSubtitle} />
            </p>
          ) : null}
        </div>
      ) : null}

      <div
        className={cn(
          "w-full overflow-hidden rounded-2xl border border-gray-200 shadow-sm",
          !cardBg && "bg-white",
        )}
        style={cardBg ? surfaceBackgroundStyles(String(cardBg)) : undefined}
      >
        <div className={cn("px-5 pt-5 sm:px-6 sm:pt-6", isCentered && "text-center")}>
          <h4 className="text-lg font-semibold text-gray-900">{formTitle}</h4>
          {formDesc ? <p className="mt-1 text-sm text-gray-500"><LandingCopyInline value={formDesc} /></p> : null}
        </div>
        <hr className="border-gray-100" />
        <div className="overflow-x-auto px-5 pb-6 pt-4 sm:px-6">
          {live.formError ? (
            <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
              {live.formError}
            </div>
          ) : null}
          <DynamicFormRenderer
            key={live.formRenderKeys?.[formId] ?? 0}
            fields={(rf.fields ?? []) as Parameters<typeof DynamicFormRenderer>[0]["fields"]}
            settings={s}
            onSubmit={(data) => live.onFormSubmit?.(formId, data)}
            submitting={Boolean(live.formSubmitting)}
            submitted={Boolean(live.formSubmitted)}
            attendeePass={live.attendeePass ?? null}
            eventId={live.event?.id ? String(live.event.id) : undefined}
          />
        </div>
      </div>
    </div>
  );
}
