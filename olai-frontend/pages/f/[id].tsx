// @ts-nocheck
import { useState, useEffect, useRef } from "react";
import { useRouter } from "next/router";
import Head from "next/head";
import { PageLoader } from "@/components/ui/loader";
import { cn } from "@/lib/utils";
import DynamicFormRenderer from "@/components/forms/DynamicFormRenderer";
import { formBoxWidthClass, formButtonColor } from "@/components/forms/field-types";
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
import { readFormSubmitError } from "@/lib/formSubmitError";
import apiClient from "@/lib/apiClient";
import {
  attendeePassFromSubmitResponse,
  type AttendeePassInfo,
} from "@/lib/attendeePass";

const API_URL =
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000/api";

function isPreviewQuery(value: unknown) {
  return value === "1" || value === "true";
}

export default function PublicFormPage() {
  const router = useRouter();
  const { id, embed: embedQuery, event_id: eventIdQuery, preview, workspace, invite } =
    router.query as {
      id: string;
      embed?: string;
      event_id?: string;
      preview?: string;
      workspace?: string;
      invite?: string;
    };
  const isPreviewMode = isPreviewQuery(preview);
  const previewWorkspaceId =
    typeof workspace === "string" && workspace.trim() ? workspace.trim() : null;
  const embedFromQuery =
    embedQuery === "1" || embedQuery === "true";
  const [isEmbed, setIsEmbed] = useState(embedFromQuery);

  const [form, setForm] = useState<any>(null);
  const [inviteData, setInviteData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [attendeePass, setAttendeePass] = useState<AttendeePassInfo | null>(null);
  const [formRenderKey, setFormRenderKey] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const attributionRef = useRef(null);

  useEffect(() => {
    if (!invite || typeof invite !== "string") return;
    const fetchInvite = async () => {
      try {
        const res = await fetch(`${API_URL}/public/rsvp/${invite}/`);
        if (res.ok) {
          setInviteData(await res.json());
        } else {
          console.warn("Invalid or expired invite token:", invite);
        }
      } catch (err) {
        console.warn("Failed to fetch invite details:", err);
      }
    };
    fetchInvite();
  }, [invite]);

  useEffect(() => {
    document.documentElement.classList.add("form-public-scrollable");
    return () => document.documentElement.classList.remove("form-public-scrollable");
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
    const embedded = resolveIsFormEmbed(
      typeof embedQuery === "string" ? embedQuery : null,
    );
    setIsEmbed(embedded);
    attributionRef.current = captureFormAttribution(embedded);
    if (embedded) requestParentAttribution();
  }, [embedQuery, id]);

  useEffect(() => {
    if (!id) return;

    const loadForm = async () => {
      setLoading(true);
      setError(null);
      try {
        if (isPreviewMode) {
          if (!previewWorkspaceId) {
            setError("preview_workspace_required");
            return;
          }
          const data = await apiClient.getFormPreview(previewWorkspaceId, id);
          setForm(data);
          return;
        }

        const res = await fetch(`${API_URL}/public/forms/${id}/`);
        if (!res.ok) throw new Error("Form not found");
        setForm(await res.json());
      } catch (err: any) {
        if (isPreviewMode && (err?.status === 401 || err?.status === 403)) {
          setError("preview_denied");
        } else {
          setError("not_found");
        }
      } finally {
        setLoading(false);
      }
    };

    loadForm();
  }, [id, isPreviewMode, previewWorkspaceId]);

  const handleSubmit = async (data: Record<string, any>) => {
    if (isPreviewMode) {
      setError("Submissions are disabled in preview mode. Publish the form to go live.");
      return;
    }
    setSubmitting(true);
    setAttendeePass(null);
    try {
      const attribution = await resolveFormAttributionForSubmit(isEmbed);
      attributionRef.current = attribution;

      const res = await fetch(`${API_URL}/public/forms/${id}/submit/`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          data,
          ...(eventIdQuery
            ? { event_id: String(eventIdQuery) }
            : {}),
          ...(invite && typeof invite === "string"
            ? { invite_token: invite }
            : {}),
          attribution,
        }),
      });
      if (!res.ok) {
        throw new Error(await readFormSubmitError(res));
      }
      const body = await res.json().catch(() => ({}));
      setAttendeePass(attendeePassFromSubmitResponse(body));
      const { showThankYou, resetForm } = handlePostSubmit(form?.settings);
      if (showThankYou) setSubmitted(true);
      else if (resetForm) setFormRenderKey((k) => k + 1);
      if (isEmbed) {
        window.parent?.postMessage(
          { type: "form_submitted", formId: id },
          "*",
        );
      }
    } catch (e: any) {
      setError(e.message || "Something went wrong");
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div
        className={cn(
          "min-h-screen flex items-center justify-center",
          !isEmbed && "bg-gray-100",
        )}
      >
        <PageLoader color={formButtonColor(form?.settings)} />
      </div>
    );
  }

  if (error === "preview_workspace_required") {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-gray-100 p-4">
        <div className="bg-white rounded-2xl border border-gray-200 p-10 text-center max-w-sm w-full">
          <h1 className="text-xl font-bold text-gray-800 mb-2">Preview unavailable</h1>
          <p className="text-sm text-gray-500">
            Open preview from the form editor while signed in.
          </p>
        </div>
      </div>
    );
  }

  if (error === "preview_denied") {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-gray-100 p-4">
        <div className="bg-white rounded-2xl border border-gray-200 p-10 text-center max-w-sm w-full">
          <h1 className="text-xl font-bold text-gray-800 mb-2">Preview unavailable</h1>
          <p className="text-sm text-gray-500">
            Sign in with access to this workspace to preview draft forms.
          </p>
        </div>
      </div>
    );
  }

  if (error === "not_found" || !form) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-gray-100 p-4">
        <div className="bg-white rounded-2xl border border-gray-200 p-10 text-center max-w-sm w-full">
          <h1 className="text-xl font-bold text-gray-800 mb-2">Form not found</h1>
          <p className="text-sm text-gray-500">This form may have been removed or the link is invalid.</p>
        </div>
      </div>
    );
  }

  const s        = form.settings ?? {};
  const pageTitle = s.form_title || form.name;
  const pageDesc  = s.form_description ?? form.description ?? "";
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
          : "pt-10"
      )}
      style={publicFormPageBackgroundStyles(pageBg, isEmbed)}
    >
      <Head>
        <title>{isPreviewMode ? `Preview: ${pageTitle}` : pageTitle}</title>
        <meta name="description" content={pageDesc || pageTitle} />
      </Head>

      {isPreviewMode && !submitted && (
        <div className="mx-auto mb-4 max-w-lg rounded-lg border border-amber-200 bg-amber-50 px-4 py-2 text-center text-sm text-amber-900">
          Preview mode — submissions are disabled until the form is published.
        </div>
      )}

      {/* Vertical center without layout-trapping flex items-center (allows page scroll when form is tall) */}
      <div
        className={cn(
          "w-full mx-auto",
          submitted
            ? "max-w-lg shrink-0"
            : formBoxWidthClass(s.form_box_width),
          !submitted && isVertCenter && "flex min-h-[calc(100dvh-8rem)] flex-col justify-center"
        )}
      >
      {/* ONE single card — title + fields + button all inside */}
      <div
        className={cn(
          "w-full rounded-2xl border border-gray-200 shadow-sm",
          !cardBg && !isSurfaceTransparent(cardBg) && "bg-white"
        )}
        style={cardBg ? surfaceBackgroundStyles(cardBg) : undefined}
      >
        {/* Title + description — hidden after successful submit (single thank-you card) */}
        {!submitted && (
          <>
            <div className={`px-6 pt-6 pb-4 ${isCentered ? "text-center" : ""}`}>
              <h1 className="text-xl font-bold text-gray-900">{pageTitle}</h1>
              {pageDesc && <p className="text-sm text-gray-500 mt-0.5">{pageDesc}</p>}
            </div>
            <hr className="border-gray-100" />
          </>
        )}

        {/* Form fields — avoid overflow-hidden so embeds/iframes can scroll internally */}
        <div
          className={cn(
            "overflow-x-auto",
            submitted
              ? "px-8 sm:px-12 py-12 sm:py-16 flex flex-col items-center"
              : "px-6 pt-4 pb-6"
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
            eventId={eventIdQuery ? String(eventIdQuery) : (inviteData?.event_id ? String(inviteData.event_id) : undefined)}
            inviteData={inviteData}
            leadMapping={form.lead_mapping ?? {}}
          />
        </div>
      </div>
      </div>

    </div>
  );
}
