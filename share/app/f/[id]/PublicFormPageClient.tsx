"use client";

import { useState, useEffect, useRef } from "react";
import { cn } from "@/lib/utils";
import DynamicFormRenderer from "@/components/forms/DynamicFormRenderer";
import { formBoxWidthClass } from "@/components/forms/field-types";
import {
  isSurfaceTransparent,
  FORM_TRANSPARENT_SHELL_CLASS,
  publicFormPageBackgroundStyles,
  shouldApplyDefaultPageBackground,
  shouldUseTransparentDocumentShell,
  surfaceBackgroundStyles,
} from "@/components/forms/backgroundStyle";
import {
  captureFormAttribution,
  initFormAttributionListener,
  onFormAttributionUpdate,
  requestParentAttribution,
  resolveFormAttributionForSubmit,
  resolveIsFormEmbed,
} from "@/lib/formAttribution";
import { handlePostSubmit } from "@/lib/postSubmitAction";
import { getApiBaseUrl } from "@/lib/api";
import type { PublicFetchFailure } from "@/lib/api.server";
import {
  attendeePassFromSubmitResponse,
  type AttendeePassInfo,
} from "@/lib/attendeePass";

type PublicFormPageClientProps = {
  formId: string;
  initialForm: Record<string, any> | null;
  loadError?: PublicFetchFailure | null;
  isEmbed: boolean;
  eventId?: string | null;
};

export default function PublicFormPageClient({
  formId,
  initialForm,
  loadError = null,
  isEmbed: isEmbedFromQuery,
  eventId,
}: PublicFormPageClientProps) {
  const [form] = useState(initialForm);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [attendeePass, setAttendeePass] = useState<AttendeePassInfo | null>(null);
  const [formRenderKey, setFormRenderKey] = useState(0);
  const [error, setError] = useState<string | null>(
    initialForm ? null : loadError || "not_found",
  );
  const [isEmbed, setIsEmbed] = useState(isEmbedFromQuery);
  const attributionRef = useRef(null);

  useEffect(() => {
    document.documentElement.classList.add("form-public-scrollable");
    return () =>
      document.documentElement.classList.remove("form-public-scrollable");
  }, []);

  const pageBg = form?.settings?.background_color;
  const cardBg = form?.settings?.form_bg_color;

  useEffect(() => {
    if (!shouldUseTransparentDocumentShell(pageBg, isEmbed)) return;
    document.documentElement.classList.add(FORM_TRANSPARENT_SHELL_CLASS);
    return () =>
      document.documentElement.classList.remove(FORM_TRANSPARENT_SHELL_CLASS);
  }, [pageBg, isEmbed]);

  useEffect(() => {
    const stopListener = initFormAttributionListener();
    const stopUpdates = onFormAttributionUpdate(() => {
      attributionRef.current = captureFormAttribution(isEmbed);
    });
    return () => {
      stopListener();
      stopUpdates();
    };
  }, [isEmbed]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const embedded = resolveIsFormEmbed(isEmbedFromQuery ? "1" : null);
    setIsEmbed(embedded);
    attributionRef.current = captureFormAttribution(embedded);
    if (embedded) requestParentAttribution();
  }, [isEmbedFromQuery, formId]);

  const handleSubmit = async (data: Record<string, any>) => {
    setSubmitting(true);
    setAttendeePass(null);
    try {
      const attribution = await resolveFormAttributionForSubmit(isEmbed);
      attributionRef.current = attribution;

      const res = await fetch(`${getApiBaseUrl()}/public/forms/${formId}/submit/`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          data,
          ...(eventId ? { event_id: eventId } : {}),
          attribution,
        }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body?.detail || "Submission failed");
      }
      const body = await res.json().catch(() => ({}));
      setAttendeePass(attendeePassFromSubmitResponse(body));
      const { showThankYou, resetForm } = handlePostSubmit(form?.settings);
      if (showThankYou) setSubmitted(true);
      else if (resetForm) setFormRenderKey((k) => k + 1);
      if (isEmbed) {
        window.parent?.postMessage(
          { type: "form_submitted", formId },
          "*",
        );
      }
    } catch (e: any) {
      setError(e.message || "Something went wrong");
    } finally {
      setSubmitting(false);
    }
  };

  if (error === "api_unreachable" || error === "not_found" || !form) {
    const isApiError = error === "api_unreachable";
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-gray-100 p-4">
        <div className="bg-white rounded-2xl border border-gray-200 p-10 text-center max-w-sm w-full">
          <h1 className="text-xl font-bold text-gray-800 mb-2">
            {isApiError ? "Unable to load form" : "Form not found"}
          </h1>
          <p className="text-sm text-gray-500">
            {isApiError
              ? "The share app could not reach the API. Check NEXT_PUBLIC_API_URL on the share service and redeploy."
              : "This form may have been removed, is not published, or the link is invalid."}
          </p>
        </div>
      </div>
    );
  }

  const s = form.settings ?? {};
  const pageTitle = s.form_title || form.name;
  const pageDesc = s.form_description ?? form.description ?? "";
  const isCentered = s.alignment === "center";
  const isVertCenter = s.vertical_position === "center";

  return (
    <div
      className={cn(
        "min-h-screen px-4 pb-12",
        shouldApplyDefaultPageBackground(pageBg, isEmbed) && "bg-gray-100",
        isEmbed && "pt-4 pb-4",
        submitted
          ? "flex flex-col items-center justify-center pt-8 pb-16 sm:pb-14"
          : "pt-10",
      )}
      style={publicFormPageBackgroundStyles(pageBg, isEmbed)}
    >
      <div
        className={cn(
          "w-full mx-auto",
          submitted
            ? "max-w-lg shrink-0"
            : formBoxWidthClass(s.form_box_width),
          !submitted &&
            isVertCenter &&
            "flex min-h-[calc(100dvh-8rem)] flex-col justify-center",
        )}
      >
        <div
          className={cn(
            "w-full rounded-2xl border border-gray-200 shadow-sm",
            !cardBg && !isSurfaceTransparent(cardBg) && "bg-white",
          )}
          style={cardBg ? surfaceBackgroundStyles(cardBg) : undefined}
        >
          {!submitted && (
            <>
              <div
                className={`px-6 pt-6 pb-4 ${isCentered ? "text-center" : ""}`}
              >
                <h1 className="text-xl font-bold text-gray-900">{pageTitle}</h1>
                {pageDesc ? (
                  <p className="text-sm text-gray-500 mt-0.5">{pageDesc}</p>
                ) : null}
              </div>
              <hr className="border-gray-100" />
            </>
          )}

          <div
            className={cn(
              "overflow-x-auto",
              submitted
                ? "px-8 sm:px-12 py-12 sm:py-16 flex flex-col items-center"
                : "px-6 pt-4 pb-6",
            )}
          >
            {error && error !== "not_found" && (
              <div className="mb-4 px-4 py-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">
                {error}
              </div>
            )}
            <DynamicFormRenderer
              key={formRenderKey}
              fields={form.fields ?? []}
              settings={s}
              onSubmit={handleSubmit}
              submitting={submitting}
              submitted={submitted}
              attendeePass={attendeePass}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
