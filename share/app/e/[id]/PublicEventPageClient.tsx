"use client";

import Link from "next/link";
import { QRCodeCanvas } from "qrcode.react";
import { useMemo, useState, useEffect, type ReactNode } from "react";
import { Calendar, MapPin, Clock, Share2, Users } from "lucide-react";
import DynamicFormRenderer from "@/components/forms/DynamicFormRenderer";
import PublicLandingPage from "@/components/landing-pages/PublicLandingPage";
import { cn } from "@/lib/utils";
import { formBoxWidthClass } from "@/components/forms/field-types";
import { surfaceBackgroundStyles } from "@/components/forms/backgroundStyle";
import { API_URL } from "@/lib/api";
import { handlePostSubmit } from "@/lib/postSubmitAction";
import {
  attendeePassFromSubmitResponse,
  type AttendeePassInfo,
} from "@/lib/attendeePass";
import {
  appendLandingShareUtmParams,
  resolveEventShareUtm,
} from "@/lib/landingShareUrl";
import {
  EMPTY_REGISTRATION_EXTRAS,
  RegistrationExtrasFields,
  RegistrationNotice,
  RegistrationOutcome,
  TicketsCta,
  ExhibitCta,
  readRegistrationState,
  inviteTokenFromUrl,
  registrationBlockedReason,
  registrationExtrasError,
  registrationSubmitFields,
  type RegistrationExtras,
} from "@/components/events/RegistrationGate";

type PublicEventPageClientProps = {
  eventId: string;
  initialEvent: Record<string, any> | null;
  shareOrigin: string;
};

function formatDate(dateString: string) {
  if (!dateString) return "";
  const date = new Date(dateString);
  return date.toLocaleDateString("en-US", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

export default function PublicEventPageClient({
  eventId,
  initialEvent,
  shareOrigin,
}: PublicEventPageClientProps) {
  const [event, setEvent] = useState(initialEvent);
  const [copied, setCopied] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [formSubmitting, setFormSubmitting] = useState(false);
  const [formSubmitted, setFormSubmitted] = useState(false);
  const [attendeePass, setAttendeePass] = useState<AttendeePassInfo | null>(null);
  const [formRenderKeys, setFormRenderKeys] = useState<Record<string, number>>({});
  const [registrationExtras, setRegistrationExtras] =
    useState<RegistrationExtras>(EMPTY_REGISTRATION_EXTRAS);
  const [outcome, setOutcome] = useState<{ status: string | null; portalUrl: string | null }>({
    status: null,
    portalUrl: null,
  });
  const registration = readRegistrationState(event);

  // Invite-only events: the invitation link carries ?invite=<token>.
  useEffect(() => {
    const inviteToken = inviteTokenFromUrl();
    if (inviteToken) setRegistrationExtras((prev) => ({ ...prev, inviteToken }));
  }, []);

  useEffect(() => {
    document.documentElement.classList.add("event-public-scrollable");
    return () => document.documentElement.classList.remove("event-public-scrollable");
  }, []);

  const refetchEventQuiet = () => {
    fetch(`${API_URL}/public/events/${eventId}/?prefetch=1`)
      .then((res) => {
        if (!res.ok) return null;
        return res.json();
      })
      .then((data) => {
        if (data) setEvent(data);
      })
      .catch(() => {});
  };

  const shareUrl = useMemo(() => {
    const base = shareOrigin ? `${shareOrigin}/e/${event?.id || eventId}` : "";
    if (!base) return "";
    return appendLandingShareUtmParams(base, {
      eventId: String(event?.id || eventId),
      eventName: event?.name,
      shareUtm: resolveEventShareUtm(event),
    });
  }, [event, eventId, shareOrigin]);

  const hasDesignedLanding =
    Array.isArray(event?.landing_document?.sections) &&
    event.landing_document.sections.length > 0;

  const showDesignedLanding = Boolean(event?.landing_enabled && hasDesignedLanding);

  const showLegacyLanding =
    event?.landing_enabled && event?.registration_form?.id && !hasDesignedLanding;

  const handleCopyLink = () => {
    if (!shareUrl) return;
    navigator.clipboard.writeText(shareUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  if (!event || event.error) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-gray-50 to-primary/10 flex flex-col items-center justify-center p-4">
        <h1 className="text-2xl font-bold text-gray-800">Event Not Found</h1>
        <p className="text-gray-500 mt-2 text-center">
          The event you are looking for might have been removed or the link is
          invalid.
        </p>
        <Link
          href="/"
          className="mt-6 px-6 py-3 bg-gradient-to-r from-primary to-primary/90 text-primary-foreground rounded-xl font-medium hover:shadow-lg hover:shadow-primary/25 transition-all duration-200"
        >
          Go to Share home
        </Link>
      </div>
    );
  }

  const showLanding = showDesignedLanding || showLegacyLanding;

  const handleDesignedFormSubmit = async (
    formId: string,
    data: Record<string, unknown>,
  ) => {
    if (!formId) return;
    const extrasError = registrationExtrasError(registration, registrationExtras);
    if (extrasError) {
      setFormError(extrasError);
      return;
    }
    setFormSubmitting(true);
    setFormError(null);
    setAttendeePass(null);
    try {
      const res = await fetch(`${API_URL}/public/forms/${formId}/submit/`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          data,
          event_id: eventId,
          ...registrationSubmitFields(registration, registrationExtras),
        }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(
          body?.data?.join?.("") ||
            body?.detail ||
            (typeof body === "object"
              ? JSON.stringify(body).slice(0, 180)
              : "Submission failed"),
        );
      }
      const body = await res.json().catch(() => ({}));
      setAttendeePass(attendeePassFromSubmitResponse(body));
      setOutcome({
        status: typeof body?.attendee_status === "string" ? body.attendee_status : null,
        portalUrl:
          typeof body?.attendee_portal_url === "string" ? body.attendee_portal_url : null,
      });
      refetchEventQuiet();
      const formSettings =
        event?.registration_form?.id === formId
          ? event?.registration_form?.settings
          : undefined;
      const { showThankYou, resetForm } = handlePostSubmit(formSettings);
      if (showThankYou) setFormSubmitted(true);
      else if (resetForm) {
        setFormRenderKeys((prev) => ({
          ...prev,
          [formId]: (prev[formId] ?? 0) + 1,
        }));
      }
    } catch (e: unknown) {
      setFormError((e as Error)?.message || "Something went wrong");
    } finally {
      setFormSubmitting(false);
    }
  };

  const handleFormSubmit = async (data: Record<string, any>) => {
    const formId = event?.registration_form?.id;
    if (!formId) return;
    const extrasError = registrationExtrasError(registration, registrationExtras);
    if (extrasError) {
      setFormError(extrasError);
      return;
    }
    setFormSubmitting(true);
    setFormError(null);
    setAttendeePass(null);
    try {
      const res = await fetch(`${API_URL}/public/forms/${formId}/submit/`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          data,
          event_id: eventId,
          ...registrationSubmitFields(registration, registrationExtras),
        }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(
          body?.data?.join?.("") ||
            body?.detail ||
            (typeof body === "object"
              ? JSON.stringify(body).slice(0, 180)
              : "Submission failed"),
        );
      }
      const body = await res.json().catch(() => ({}));
      setAttendeePass(attendeePassFromSubmitResponse(body));
      setOutcome({
        status: typeof body?.attendee_status === "string" ? body.attendee_status : null,
        portalUrl:
          typeof body?.attendee_portal_url === "string" ? body.attendee_portal_url : null,
      });
      refetchEventQuiet();
      const { showThankYou, resetForm } = handlePostSubmit(
        event?.registration_form?.settings,
      );
      if (showThankYou) setFormSubmitted(true);
      else if (resetForm) {
        setFormRenderKeys((prev) => ({ ...prev, default: (prev.default ?? 0) + 1 }));
      }
    } catch (e: any) {
      setFormError(e?.message || "Something went wrong");
    } finally {
      setFormSubmitting(false);
    }
  };

  if (!showLanding) {
    return <LandingUnavailable eventName={event.name} />;
  }

  if (showDesignedLanding) {
    // Selling tickets or booths but the designer never added those blocks: add them after the
    // hero so visitors get the real picker, not just a link. They hide themselves when nothing is on sale.
    const sections: Record<string, any>[] = Array.isArray(event.landing_document?.sections)
      ? event.landing_document.sections
      : [];
    const placed = new Set(sections.map((sec) => sec?.type));
    // Default templates: ticket stubs for tickets, tier cards for booth packages.
    const autoSections = [
      registration?.tickets && !placed.has("tickets")
        ? { id: "auto-tickets", type: "tickets", anchor_id: "tickets", props: { layout: "ticket_stubs" } }
        : null,
      registration?.booths && !placed.has("exhibitors")
        ? { id: "auto-exhibitors", type: "exhibitors", anchor_id: "exhibitors", props: { layout: "tier_showcase" } }
        : null,
    ].filter(Boolean) as Record<string, any>[];
    let landingEvent = event;
    if (autoSections.length) {
      const hero = sections.findIndex((sec) => sec?.type === "hero" && !sec?.props?.hidden);
      let at = hero;
      if (at < 0) sections.forEach((sec, i) => { if (sec?.type === "site_navigation") at = i; });
      const merged = [...sections.slice(0, at + 1), ...autoSections, ...sections.slice(at + 1)];
      landingEvent = { ...event, landing_document: { ...event.landing_document, sections: merged } };
    }

    const landingFor = (afterHero: ReactNode) => (
      <PublicLandingPage
        event={landingEvent}
        shareUrl={shareUrl}
        copiedShare={copied}
        onCopyShare={handleCopyLink}
        formSubmitting={formSubmitting}
        formSubmitted={formSubmitted}
        attendeePass={attendeePass}
        formRenderKeys={formRenderKeys}
        formError={formError}
        onFormSubmit={handleDesignedFormSubmit}
        afterHero={afterHero}
      />
    );
    if (!registration) return landingFor(null);
    // A visible Tickets / Exhibitor booths block replaces the plain CTA box (kept only if the organiser hid the block).
    const landingTypes = new Set(
      (landingEvent.landing_document?.sections ?? [])
        .filter((sec: Record<string, any>) => !sec?.props?.hidden)
        .map((sec: Record<string, any>) => sec?.type),
    );
    // Shown below the hero, not above the page where the floating nav covers it.
    return landingFor(
      <div className="mx-auto max-w-3xl space-y-3 px-4 py-6 empty:hidden">
        {registration.tickets && !landingTypes.has("tickets") ? (
          <TicketsCta eventId={String(event.id || eventId)} state={registration} />
        ) : null}
        {landingTypes.has("exhibitors") ? null : (
          <ExhibitCta eventId={String(event.id || eventId)} state={registration} />
        )}
        {registration.tickets ? null : <RegistrationNotice state={registration} inviteToken={registrationExtras.inviteToken} />}
        {!formSubmitted && !registration.tickets ? (
          <RegistrationExtrasFields
            state={registration}
            extras={registrationExtras}
            onChange={setRegistrationExtras}
          />
        ) : null}
        <RegistrationOutcome status={outcome.status} portalUrl={outcome.portalUrl} />
      </div>
    );
  }

  const rf = event.registration_form;
  const s = rf.settings ?? {};
  const pageBg = s.background_color;
  const cardBg = s.form_bg_color;
  const attendees = Array.isArray(event.attendees_preview)
    ? event.attendees_preview
    : [];
  const showViews = event.landing_show_view_count !== false;
  const showList = event.landing_show_attendee_list !== false;
  const welcome =
    event.landing_welcome_message?.trim?.() ||
    event.description?.trim?.() ||
    "";

  return (
    <div
      className={cn(
        "min-h-screen",
        !pageBg && "bg-gradient-to-br from-slate-50 via-white to-primary/10",
      )}
      style={pageBg ? surfaceBackgroundStyles(pageBg) : undefined}
    >
      <div className="absolute top-4 left-6 z-20 flex items-center gap-2 opacity-90">
        {event.company_logo_url ? (
          <img
            src={event.company_logo_url}
            alt={event.company_name || ""}
            className="w-8 h-8 object-contain rounded-md"
          />
        ) : (
          <div className="w-7 h-7 bg-gradient-to-br from-primary to-primary/90 rounded-md" />
        )}
        <span className="text-sm font-semibold tracking-tight text-gray-900">
          {event.company_name || "Event"}
        </span>
      </div>

      <div className="max-w-3xl mx-auto px-4 pt-20 pb-16 space-y-10">
        <div className="overflow-hidden rounded-2xl border border-gray-200/80 bg-gray-900 text-white shadow-xl">
          <div
            className="relative min-h-[200px] flex flex-col justify-end p-6 sm:p-8"
            style={
              event.cover_image
                ? {
                    backgroundImage: `linear-gradient(to top,rgba(0,0,0,.75),transparent), url(${event.cover_image})`,
                    backgroundSize: "cover",
                    backgroundPosition: "center",
                  }
                : undefined
            }
          >
            {!event.cover_image && (
              <div className="absolute inset-0 bg-gradient-to-br from-gray-900 via-gray-800 to-gray-900" />
            )}
            <div className="relative space-y-2">
              <p className="text-[10px] font-semibold uppercase tracking-widest text-primary/90">
                {event.event_type_name || "Event"}
              </p>
              <h1 className="text-2xl sm:text-3xl font-bold leading-tight">
                {event.name}
              </h1>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap gap-3 text-sm text-gray-600 justify-center">
          {showViews && (
            <span className="inline-flex items-center rounded-full bg-white/80 border border-gray-200 px-3 py-1 shadow-sm">
              {event.landing_page_view_count ?? 0} page views
            </span>
          )}
          <span className="inline-flex items-center rounded-full bg-white/80 border border-gray-200 px-3 py-1 shadow-sm">
            {event.registration_submission_count ?? 0} signed up
          </span>
        </div>

        <div className="grid sm:grid-cols-2 gap-4 text-sm">
          <div className="flex gap-3 rounded-xl border border-gray-200 bg-white p-4">
            <Calendar className="w-5 h-5 text-primary shrink-0 mt-0.5" />
            <div>
              <p className="text-xs font-semibold text-gray-400 uppercase">
                Date
              </p>
              <p className="font-medium text-gray-900">
                {formatDate(event.start_date)}
              </p>
            </div>
          </div>
          {event.venue_name && (
            <div className="flex gap-3 rounded-xl border border-gray-200 bg-white p-4">
              <MapPin className="w-5 h-5 text-blue-600 shrink-0 mt-0.5" />
              <div>
                <p className="text-xs font-semibold text-gray-400 uppercase">
                  Venue
                </p>
                <p className="font-medium text-gray-900">{event.venue_name}</p>
                {event.city && (
                  <p className="text-xs text-gray-500">{event.city}</p>
                )}
              </div>
            </div>
          )}
          {event.start_time && (
            <div className="flex gap-3 rounded-xl border border-gray-200 bg-white p-4">
              <Clock className="w-5 h-5 text-purple-600 shrink-0 mt-0.5" />
              <div>
                <p className="text-xs font-semibold text-gray-400 uppercase">
                  Time
                </p>
                <p className="font-medium text-gray-900">{event.start_time}</p>
              </div>
            </div>
          )}
        </div>

        {welcome ? (
          <div className="rounded-xl border border-gray-100 bg-white/90 p-5 shadow-sm">
            <h2 className="text-sm font-semibold text-gray-900 mb-2">About</h2>
            <p className="text-gray-700 text-sm whitespace-pre-wrap leading-relaxed">
              {welcome}
            </p>
          </div>
        ) : null}

        {showList && attendees.length > 0 ? (
          <div className="rounded-xl border border-gray-100 bg-white/90 p-5 shadow-sm">
            <div className="flex items-center gap-2 mb-3">
              <Users className="w-4 h-4 text-primary" />
              <h2 className="text-sm font-semibold text-gray-900">
                Who&apos;s coming
              </h2>
            </div>
            <ul className="divide-y divide-gray-100 max-h-60 overflow-y-auto">
              {attendees.map((row: any, i: number) => (
                <li
                  key={i}
                  className="py-2 text-sm flex flex-col sm:flex-row sm:justify-between gap-0.5"
                >
                  <span className="font-medium text-gray-900">
                    {row.display}
                  </span>
                  {row.subtitle ? (
                    <span className="text-gray-500 text-xs">{row.subtitle}</span>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        <div className={cn("w-full mx-auto", formBoxWidthClass(s.form_box_width))}>
          <h2 className="text-lg font-semibold text-gray-900 mb-3 text-center">
            Register
          </h2>
          {registration?.tickets ? <TicketsCta eventId={String(event.id || eventId)} state={registration} /> : null}
          <div className="mt-3">
            <ExhibitCta eventId={String(event.id || eventId)} state={registration} />
          </div>
          {registration?.tickets ? null : <RegistrationNotice state={registration} inviteToken={registrationExtras.inviteToken} />}
          {!formSubmitted && !registration?.tickets ? (
            <RegistrationExtrasFields
              className="mt-3"
              state={registration}
              extras={registrationExtras}
              onChange={setRegistrationExtras}
            />
          ) : null}
          {registrationBlockedReason(registration, registrationExtras.inviteToken) || registration?.tickets ? null : (
          <>
          <div
            className={cn(
              "w-full rounded-2xl border border-gray-200 shadow-sm",
              !cardBg && "bg-white",
            )}
            style={cardBg ? surfaceBackgroundStyles(cardBg) : undefined}
          >
            <div
              className={cn(
                "overflow-x-auto",
                formSubmitted
                  ? "px-6 sm:px-10 py-10 flex flex-col items-center"
                  : "px-5 pt-5 pb-6",
              )}
            >
              {formError && (
                <div className="mb-4 px-4 py-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700 w-full">
                  {formError}
                </div>
              )}
              <DynamicFormRenderer
                key={formRenderKeys.default ?? 0}
                fields={rf.fields ?? []}
                settings={s}
                onSubmit={handleFormSubmit}
                submitting={formSubmitting}
                submitted={formSubmitted}
                attendeePass={attendeePass}
              />
            </div>
          </div>
          </>
          )}
          <RegistrationOutcome status={outcome.status} portalUrl={outcome.portalUrl} />
        </div>

        <div className="rounded-xl border border-gray-200 bg-white p-6 flex flex-col sm:flex-row items-center gap-6 justify-between">
          <div className="flex flex-col items-center">
            {shareUrl ? (
              <QRCodeCanvas
                value={shareUrl}
                size={120}
                level="H"
                includeMargin={false}
                className="rounded-lg"
              />
            ) : null}
            <p className="text-[10px] text-gray-400 mt-2 uppercase tracking-wide">
              Share
            </p>
          </div>
          <button
            type="button"
            onClick={handleCopyLink}
            className="shrink-0 h-11 px-6 bg-gray-900 text-white rounded-xl text-sm font-medium inline-flex items-center gap-2 hover:bg-gray-800"
          >
            <Share2 className="w-4 h-4" />
            {copied ? "Copied!" : "Copy link"}
          </button>
        </div>
      </div>
    </div>
  );
}

function LandingUnavailable({ eventName }: { eventName?: string }) {
  return (
    <div className="min-h-screen bg-gradient-to-br from-gray-50 via-white to-primary/10 flex flex-col items-center justify-center p-6 text-center">
      <h1 className="text-2xl font-bold text-gray-900">
        {eventName ? eventName : "Event"}
      </h1>
      <p className="mt-3 max-w-md text-sm text-gray-600">
        This event&apos;s landing page is not published yet. Enable the landing
        page in event settings to share it publicly.
      </p>
      <Link
        href="/"
        className="mt-8 rounded-xl bg-gray-900 px-6 py-3 text-sm font-medium text-white hover:bg-gray-800"
      >
        Go to Share home
      </Link>
    </div>
  );
}
