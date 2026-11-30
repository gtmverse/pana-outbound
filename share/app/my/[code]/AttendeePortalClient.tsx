"use client";

import { useState } from "react";
import { QRCodeCanvas } from "qrcode.react";
import { Calendar, CalendarPlus, Clock, MapPin, Ticket } from "lucide-react";
import { API_URL } from "@/lib/api";
import { cn } from "@/lib/utils";
import { RefundRequestStatus, TicketActions, type RefundRequestState } from "./TicketActions";

type Speaker = {
  name: string;
  company: string;
  position: string;
  image_url: string;
  talk_title: string;
};

type Session = {
  id: string;
  title: string;
  description: string;
  start_time: string | null;
  end_time: string | null;
  location: string;
  speakers: Speaker[];
};

type AgendaDay = { label: string; date: string | null; sessions: Session[] };

type Portal = {
  participant: {
    display_name: string;
    first_name: string;
    company: string;
    job_title: string;
    role: string;
    status: string;
    ticket_code: string;
    ticket_type_name: string;
    checked_in_at: string | null;
  };
  event: {
    id: string;
    name: string;
    description: string;
    cover_image: string;
    start_date: string | null;
    start_time: string | null;
    end_date: string | null;
    end_time: string | null;
    timezone: string;
    venue_name: string;
    address: string;
    city: string;
    country: string;
    map_link: string;
    workspace_name: string;
  };
  agenda: AgendaDay[];
  portal_url: string;
  can_cancel: boolean;
  can_transfer?: boolean;
  can_request_refund?: boolean;
  refund_estimate?: { amount_cents: number; currency: string } | null;
  refund_request?: RefundRequestState;
};

const ROLE_LABELS: Record<string, string> = {
  attendee: "Attendee",
  speaker: "Speaker",
  sponsor: "Sponsor",
  exhibitor: "Exhibitor",
  vip: "VIP",
  staff: "Staff",
  press: "Press",
  guest: "Guest",
};

function formatDate(value: string | null): string {
  if (!value) return "";
  const d = new Date(`${value}T00:00:00`);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString(undefined, {
    weekday: "short",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

function formatTime(value: string | null): string {
  if (!value) return "";
  const [h, m] = value.split(":").map(Number);
  if (Number.isNaN(h)) return "";
  const d = new Date();
  d.setHours(h, m || 0, 0, 0);
  return d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

function StatusBanner({ status }: { status: string }) {
  const content: Record<string, { text: string; tone: string }> = {
    checked_in: { text: "You're checked in. Enjoy the event!", tone: "bg-emerald-50 text-emerald-800 border-emerald-200" },
    pending: {
      text: "Your registration is waiting for the organiser's approval. Your ticket works once you're approved.",
      tone: "bg-amber-50 text-amber-800 border-amber-200",
    },
    waitlisted: {
      text: "You're on the waitlist. If a seat opens up, your ticket becomes active and we'll email you.",
      tone: "bg-violet-50 text-violet-800 border-violet-200",
    },
    invited: {
      text: "You've been invited. Register through your invitation link to confirm your place.",
      tone: "bg-sky-50 text-sky-800 border-sky-200",
    },
    cancelled: { text: "This registration was cancelled.", tone: "bg-zinc-100 text-zinc-700 border-zinc-200" },
    declined: { text: "This registration wasn't approved.", tone: "bg-zinc-100 text-zinc-700 border-zinc-200" },
  };
  const entry = content[status];
  if (!entry) return null;
  return <div className={cn("rounded-2xl border px-4 py-3 text-sm", entry.tone)}>{entry.text}</div>;
}

export default function AttendeePortalClient({
  code,
  initialPortal,
  unreachable,
}: {
  code: string;
  initialPortal: Record<string, unknown> | null;
  unreachable: boolean;
}) {
  const [portal, setPortal] = useState<Portal | null>(initialPortal as Portal | null);
  const [tab, setTab] = useState<"ticket" | "agenda" | "details">("ticket");
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [transferredTo, setTransferredTo] = useState<{ name: string; email: string } | null>(null);

  if (transferredTo) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-zinc-50 px-4">
        <div className="max-w-md rounded-2xl border border-zinc-200 bg-white p-8 text-center shadow-sm">
          <h1 className="text-xl font-semibold text-zinc-900">Ticket transferred</h1>
          <p className="mt-2 text-sm text-zinc-600">
            We&apos;ve emailed {transferredTo.name} ({transferredTo.email}) their own ticket. This link no longer works.
          </p>
        </div>
      </div>
    );
  }

  if (!portal) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-zinc-50 px-4">
        <div className="max-w-md rounded-2xl border border-zinc-200 bg-white p-8 text-center shadow-sm">
          <h1 className="text-xl font-semibold text-zinc-900">
            {unreachable ? "We couldn't load your ticket" : "Ticket not found"}
          </h1>
          <p className="mt-2 text-sm text-zinc-600">
            {unreachable
              ? "Please try again in a moment."
              : "This link is invalid. Check the link in your confirmation email."}
          </p>
        </div>
      </div>
    );
  }

  const { participant: p, event } = portal;
  const ticketActive = p.status === "registered" || p.status === "checked_in";
  const dateLabel = formatDate(event.start_date);
  const timeLabel = [formatTime(event.start_time), formatTime(event.end_time)].filter(Boolean).join(" – ");
  const place = [event.venue_name, event.address, event.city, event.country].filter(Boolean).join(", ");
  const calendarUrl = `${API_URL}/public/events/${event.id}/calendar.ics`;
  const hasAgenda = portal.agenda.length > 0;

  const cancel = async () => {
    setCancelling(true);
    setError(null);
    try {
      const res = await fetch(`${API_URL}/public/attendee/${encodeURIComponent(code)}/cancel/`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body?.detail || "Could not cancel. Please contact the organiser.");
      setPortal(body as Portal);
      setConfirmingCancel(false);
    } catch (e: unknown) {
      setError((e as Error).message);
    } finally {
      setCancelling(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-b from-zinc-50 to-white px-4 py-8 sm:py-12">
      <div className="mx-auto max-w-lg space-y-4">
        <div className="overflow-hidden rounded-3xl border border-zinc-200 bg-white shadow-lg">
          <div
            className="relative bg-zinc-900 px-6 py-6 text-white"
            style={
              event.cover_image
                ? {
                    backgroundImage: `linear-gradient(to top, rgba(0,0,0,.85), rgba(0,0,0,.35)), url(${event.cover_image})`,
                    backgroundSize: "cover",
                    backgroundPosition: "center",
                  }
                : undefined
            }
          >
            {event.workspace_name ? (
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-zinc-300">
                {event.workspace_name}
              </p>
            ) : null}
            <h1 className="mt-2 text-2xl font-semibold leading-tight">{event.name}</h1>
            {dateLabel ? (
              <p className="mt-2 flex items-center gap-1.5 text-sm text-zinc-300">
                <Calendar className="h-4 w-4" aria-hidden /> {dateLabel}
                {timeLabel ? ` · ${timeLabel}` : ""}
              </p>
            ) : null}
          </div>

          <div className="flex border-b border-zinc-200 px-2" role="tablist" aria-label="Your event">
            {(
              [
                ["ticket", "Ticket"],
                ...(hasAgenda ? [["agenda", "Agenda"]] : []),
                ["details", "Details"],
              ] as [typeof tab, string][]
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={tab === id}
                onClick={() => setTab(id)}
                className={cn(
                  "-mb-px border-b-2 px-4 py-3 text-sm font-medium transition-colors",
                  tab === id ? "border-zinc-900 text-zinc-900" : "border-transparent text-zinc-500 hover:text-zinc-800",
                )}
              >
                {label}
              </button>
            ))}
          </div>

          {tab === "ticket" ? (
            <div className="space-y-5 px-6 py-6">
              <StatusBanner status={p.status} />
              <RefundRequestStatus request={portal.refund_request ?? null} currency={portal.refund_estimate?.currency ?? "USD"} />
              <div className="text-center">
                <p className="text-lg font-semibold text-zinc-900">{p.display_name}</p>
                <p className="text-sm text-zinc-500">
                  {[ROLE_LABELS[p.role] ?? p.role, p.ticket_type_name, p.company].filter(Boolean).join(" · ")}
                </p>
              </div>
              <div className="flex justify-center">
                <div
                  className={cn(
                    "inline-flex rounded-2xl border border-zinc-200 bg-white p-4",
                    !ticketActive && "opacity-30 grayscale",
                  )}
                  aria-hidden={!ticketActive}
                >
                  <QRCodeCanvas value={portal.portal_url} size={208} level="M" />
                </div>
              </div>
              <p className="text-center font-mono text-sm tracking-widest text-zinc-700">{p.ticket_code}</p>
              <p className="text-center text-sm text-zinc-600">
                {ticketActive ? "Show this code at check-in." : "This code can't be used for check-in yet."}
              </p>
              <div className="flex flex-wrap justify-center gap-2">
                <a
                  href={calendarUrl}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 px-4 py-2 text-sm font-medium text-zinc-800 hover:bg-zinc-50"
                >
                  <CalendarPlus className="h-4 w-4" aria-hidden /> Add to calendar
                </a>
              </div>
              <TicketActions<Portal>
                code={code}
                canTransfer={Boolean(portal.can_transfer)}
                canRequestRefund={Boolean(portal.can_request_refund)}
                refundEstimate={portal.refund_estimate ?? null}
                onPortal={setPortal}
                onTransferred={setTransferredTo}
              />
              {portal.can_cancel ? (
                <div className="border-t border-zinc-100 pt-4 text-center">
                  {confirmingCancel ? (
                    <div className="space-y-3">
                      <p className="text-sm text-zinc-700">Cancel your registration? Your seat goes to someone else.</p>
                      <div className="flex justify-center gap-2">
                        <button
                          type="button"
                          onClick={() => setConfirmingCancel(false)}
                          className="rounded-xl border border-zinc-200 px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-50"
                        >
                          Keep my place
                        </button>
                        <button
                          type="button"
                          onClick={cancel}
                          disabled={cancelling}
                          className="rounded-xl bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-60"
                        >
                          {cancelling ? "Cancelling…" : "Yes, cancel"}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmingCancel(true)}
                      className="text-sm font-medium text-zinc-500 underline-offset-2 hover:text-zinc-800 hover:underline"
                    >
                      Can&apos;t make it? Cancel registration
                    </button>
                  )}
                  {error ? <p className="mt-2 text-sm text-red-600">{error}</p> : null}
                </div>
              ) : null}
            </div>
          ) : null}

          {tab === "agenda" ? (
            <div className="space-y-6 px-6 py-6">
              {portal.agenda.map((day, i) => (
                <section key={`${day.label}-${i}`} className="space-y-3">
                  {day.label || day.date ? (
                    <h2 className="text-xs font-semibold uppercase tracking-[0.15em] text-zinc-500">
                      {day.label || formatDate(day.date)}
                    </h2>
                  ) : null}
                  <ul className="space-y-3">
                    {day.sessions.map((session) => (
                      <li key={session.id} className="rounded-2xl border border-zinc-200 p-4">
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-500">
                          {session.start_time ? (
                            <span className="inline-flex items-center gap-1">
                              <Clock className="h-3.5 w-3.5" aria-hidden />
                              {[formatTime(session.start_time), formatTime(session.end_time)].filter(Boolean).join(" – ")}
                            </span>
                          ) : null}
                          {session.location ? (
                            <span className="inline-flex items-center gap-1">
                              <MapPin className="h-3.5 w-3.5" aria-hidden /> {session.location}
                            </span>
                          ) : null}
                        </div>
                        <p className="mt-1 font-semibold text-zinc-900">{session.title}</p>
                        {session.description ? (
                          <p className="mt-1 text-sm text-zinc-600">{session.description}</p>
                        ) : null}
                        {session.speakers.length ? (
                          <p className="mt-2 text-xs text-zinc-500">
                            {session.speakers
                              .map((s) => [s.name, s.company].filter(Boolean).join(", "))
                              .join(" · ")}
                          </p>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          ) : null}

          {tab === "details" ? (
            <div className="space-y-4 px-6 py-6 text-sm">
              {dateLabel ? (
                <div className="flex gap-3">
                  <Calendar className="mt-0.5 h-4 w-4 shrink-0 text-zinc-500" aria-hidden />
                  <div>
                    <p className="font-medium text-zinc-900">{dateLabel}</p>
                    {timeLabel ? (
                      <p className="text-zinc-500">
                        {timeLabel} ({event.timezone})
                      </p>
                    ) : null}
                  </div>
                </div>
              ) : null}
              {place ? (
                <div className="flex gap-3">
                  <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-zinc-500" aria-hidden />
                  <div>
                    <p className="font-medium text-zinc-900">{event.venue_name || place}</p>
                    {event.venue_name ? <p className="text-zinc-500">{place}</p> : null}
                    {event.map_link ? (
                      <a
                        href={event.map_link}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-sm font-medium text-zinc-900 underline-offset-2 hover:underline"
                      >
                        Open in maps
                      </a>
                    ) : null}
                  </div>
                </div>
              ) : null}
              <div className="flex gap-3">
                <Ticket className="mt-0.5 h-4 w-4 shrink-0 text-zinc-500" aria-hidden />
                <p className="text-zinc-700">
                  Keep this page: it&apos;s your ticket. Anyone with the link can see it, so don&apos;t share it.
                </p>
              </div>
              {event.description ? (
                <p className="whitespace-pre-wrap border-t border-zinc-100 pt-4 leading-relaxed text-zinc-700">
                  {event.description}
                </p>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
