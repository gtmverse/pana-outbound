"use client";

import Link from "next/link";
import { Lock, Users, Clock, Ban, Ticket, Store } from "lucide-react";
import { cn } from "@/lib/utils";

/** Registration rules the API sends for owned events (absent for everything else). */
export type PublicRegistrationState = {
  /** True when the event sells tickets: checkout replaces the registration form. */
  tickets?: boolean;
  /** True when exhibitors can book a booth package online. */
  booths?: boolean;
  mode: "open" | "approval" | "invite_only";
  open: boolean;
  requires_access_code: boolean;
  capacity: number | null;
  spots_left: number | null;
  is_full: boolean;
  waitlist_enabled: boolean;
  consent?: {
    terms_text?: string;
    terms_url?: string;
    terms_required?: boolean;
    marketing_text?: string;
  };
};

export type RegistrationExtras = {
  accessCode: string;
  termsAccepted: boolean;
  marketingAccepted: boolean;
  /** Token from the invitation link (?invite=…); invite-only events need it. */
  inviteToken?: string;
};

export const EMPTY_REGISTRATION_EXTRAS: RegistrationExtras = {
  accessCode: "",
  termsAccepted: false,
  marketingAccepted: false,
  inviteToken: "",
};

/** The invitation token in the current URL, if any. */
export function inviteTokenFromUrl(): string {
  if (typeof window === "undefined") return "";
  return (new URLSearchParams(window.location.search).get("invite") || "").trim();
}

export function readRegistrationState(event: Record<string, unknown> | null): PublicRegistrationState | null {
  const value = event?.registration;
  return value && typeof value === "object" ? (value as PublicRegistrationState) : null;
}

/** Why the form must stay hidden, or null when people can register. */
export function registrationBlockedReason(
  state: PublicRegistrationState | null,
  inviteToken = "",
): string | null {
  if (!state) return null;
  if (!state.open) return "Registration for this event is closed.";
  if (state.mode === "invite_only" && !inviteToken) return "This event is invite only. Use the link in your invitation to register.";
  if (state.is_full && !state.waitlist_enabled) return "This event is full.";
  return null;
}

/** Extra fields merged into the form submit body. */
export function registrationSubmitFields(
  state: PublicRegistrationState | null,
  extras: RegistrationExtras,
): Record<string, unknown> {
  if (!state) return {};
  const body: Record<string, unknown> = {};
  if (state.requires_access_code) body.access_code = extras.accessCode.trim();
  if (extras.inviteToken) body.invite_token = extras.inviteToken;
  const consent = state.consent ?? {};
  const consents: Record<string, boolean> = {};
  if (consent.terms_text || consent.terms_url) consents.terms = extras.termsAccepted;
  if (consent.marketing_text) consents.marketing = extras.marketingAccepted;
  if (Object.keys(consents).length) body.consents = consents;
  return body;
}

/** Client-side check before submitting; the API enforces the same rules. */
export function registrationExtrasError(
  state: PublicRegistrationState | null,
  extras: RegistrationExtras,
): string | null {
  if (!state) return null;
  if (state.requires_access_code && !extras.accessCode.trim()) return "Enter the access code to register.";
  const consent = state.consent ?? {};
  if (consent.terms_required && (consent.terms_text || consent.terms_url) && !extras.termsAccepted) {
    return "Please accept the event terms to register.";
  }
  return null;
}

export function RegistrationNotice({
  state,
  inviteToken = "",
}: {
  state: PublicRegistrationState | null;
  inviteToken?: string;
}) {
  if (!state) return null;
  const blocked = registrationBlockedReason(state, inviteToken);
  if (blocked) {
    return (
      <div className="flex items-start gap-2 rounded-xl border border-gray-200 bg-gray-50 px-4 py-3 text-sm text-gray-700">
        <Ban className="mt-0.5 h-4 w-4 shrink-0 text-gray-500" aria-hidden />
        <span>{blocked}</span>
      </div>
    );
  }
  if (state.is_full) {
    return (
      <div className="flex items-start gap-2 rounded-xl border border-violet-200 bg-violet-50 px-4 py-3 text-sm text-violet-800">
        <Clock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
        <span>This event is full. Register to join the waitlist; you&apos;ll get your pass if a seat opens up.</span>
      </div>
    );
  }
  if (state.mode === "approval") {
    return (
      <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
        <Clock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
        <span>The organiser reviews each registration. You&apos;ll get your pass once you&apos;re approved.</span>
      </div>
    );
  }
  if (state.spots_left != null && state.spots_left <= 20) {
    return (
      <div className="flex items-start gap-2 rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm text-gray-700">
        <Users className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />
        <span>
          {state.spots_left} {state.spots_left === 1 ? "spot" : "spots"} left
        </span>
      </div>
    );
  }
  return null;
}

/** Access code and consent inputs shown above the registration form. */
export function RegistrationExtrasFields({
  state,
  extras,
  onChange,
  className,
}: {
  state: PublicRegistrationState | null;
  extras: RegistrationExtras;
  onChange: (next: RegistrationExtras) => void;
  className?: string;
}) {
  if (!state || registrationBlockedReason(state, extras.inviteToken)) return null;
  const consent = state.consent ?? {};
  const hasTerms = Boolean(consent.terms_text || consent.terms_url);
  const hasMarketing = Boolean(consent.marketing_text);
  if (!state.requires_access_code && !hasTerms && !hasMarketing) return null;

  return (
    <div className={cn("space-y-3 rounded-xl border border-gray-200 bg-white p-4 text-sm", className)}>
      {state.requires_access_code ? (
        <label className="block space-y-1.5">
          <span className="flex items-center gap-1.5 font-medium text-gray-900">
            <Lock className="h-3.5 w-3.5 text-gray-500" aria-hidden /> Access code
          </span>
          <input
            type="text"
            value={extras.accessCode}
            onChange={(e) => onChange({ ...extras, accessCode: e.target.value })}
            autoComplete="off"
            className="h-10 w-full rounded-lg border border-gray-300 px-3 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
            placeholder="Enter the code you were given"
          />
        </label>
      ) : null}
      {hasTerms ? (
        <label className="flex items-start gap-2 text-gray-700">
          <input
            type="checkbox"
            checked={extras.termsAccepted}
            onChange={(e) => onChange({ ...extras, termsAccepted: e.target.checked })}
            className="mt-0.5 h-4 w-4 rounded border-gray-300"
          />
          <span>
            {consent.terms_text || "I agree to the event terms."}
            {consent.terms_url ? (
              <>
                {" "}
                <a
                  href={consent.terms_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-medium text-primary underline-offset-2 hover:underline"
                >
                  Read the terms
                </a>
              </>
            ) : null}
            {consent.terms_required ? <span className="text-red-500"> *</span> : null}
          </span>
        </label>
      ) : null}
      {hasMarketing ? (
        <label className="flex items-start gap-2 text-gray-700">
          <input
            type="checkbox"
            checked={extras.marketingAccepted}
            onChange={(e) => onChange({ ...extras, marketingAccepted: e.target.checked })}
            className="mt-0.5 h-4 w-4 rounded border-gray-300"
          />
          <span>{consent.marketing_text}</span>
        </label>
      ) : null}
    </div>
  );
}

/** After submitting: what happens next, with a link to the attendee page. */
export function RegistrationOutcome({
  status,
  portalUrl,
}: {
  status: string | null;
  portalUrl: string | null;
}) {
  if (!status) return null;
  const message =
    status === "waitlisted"
      ? "You're on the waitlist. We'll send your pass if a seat opens up."
      : status === "pending"
        ? "Thanks! The organiser will review your registration and email you."
        : "You're registered.";
  return (
    <div className="mt-4 space-y-2 rounded-xl border border-gray-200 bg-white px-4 py-3 text-center text-sm text-gray-700">
      <p>{message}</p>
      {portalUrl ? (
        <a
          href={portalUrl}
          className="inline-flex items-center justify-center rounded-lg bg-gray-900 px-4 py-2 text-xs font-semibold text-white hover:bg-gray-800"
        >
          Open your attendee page
        </a>
      ) : null}
    </div>
  );
}

/** Shown instead of the registration form when the event sells tickets. */
export function TicketsCta({ eventId, state }: { eventId: string; state: PublicRegistrationState | null }) {
  if (!state?.tickets) return null;
  const blocked = !state.open || state.mode === "invite_only" || state.is_full;
  return (
    <div className="space-y-3 rounded-2xl border border-gray-200 bg-white p-5 text-center shadow-sm">
      <p className="text-sm text-gray-700">
        {blocked
          ? state.is_full
            ? "This event is sold out."
            : "Ticket sales are closed."
          : state.spots_left != null && state.spots_left <= 20
            ? `Only ${state.spots_left} ${state.spots_left === 1 ? "spot" : "spots"} left.`
            : "Choose your tickets to register."}
      </p>
      {!blocked ? (
        <Link
          href={`/e/${eventId}/tickets`}
          className="inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-primary px-6 text-sm font-semibold text-primary-foreground hover:bg-primary/90"
        >
          <Ticket className="h-4 w-4" aria-hidden /> Get tickets
        </Link>
      ) : null}
    </div>
  );
}

/** Link to the booth booking page for companies that want to exhibit. */
export function ExhibitCta({ eventId, state }: { eventId: string; state: PublicRegistrationState | null }) {
  if (!state?.booths) return null;
  return (
    <p className="text-center text-sm text-gray-600">
      <Store className="mr-1 inline h-4 w-4 align-[-3px] text-gray-500" aria-hidden />
      Want to exhibit?{" "}
      <Link href={`/e/${eventId}/exhibit`} className="font-semibold text-primary underline-offset-2 hover:underline">
        Book a booth
      </Link>
    </p>
  );
}
