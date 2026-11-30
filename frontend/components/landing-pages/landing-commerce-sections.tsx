// @ts-nocheck
/**
 * Tickets and Exhibitor booths landing sections.
 *
 * Both read live data from the public checkout APIs (/public/events/{id}/tickets/
 * and /booths/). In the editor, sample tiers stand in until the organiser adds
 * ticket types or booth packages; the public page never shows samples and hides
 * the section when there is nothing to sell.
 *
 * Keep this file identical in frontend/ and share/.
 */
import { useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  BadgeCheck,
  Calendar,
  Check,
  Crown,
  Lock,
  MapPin,
  QrCode,
  ShieldCheck,
  Sparkles,
  Store,
  Ticket,
  Users,
  Zap,
} from "lucide-react";

import { cn } from "@/lib/utils";
import { getSharePlatformOrigin } from "@/lib/publicBaseDomain";
import { useLandingPreviewCtx } from "./landing-editor-section-preview";
import { landingSectionPad } from "./landing-live-helpers";
import { resolveLayoutId } from "./block-catalog";
import { landingFontStack } from "./landing-google-fonts";
import { resolveBodyTypography, resolveTitleTypography, withTypographySize } from "./landing-section-typography";
import { LandingCopyInline } from "./landing-rich-text";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000/api";

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

function str(v: unknown): string {
  return v == null ? "" : String(v);
}

function txt(v: unknown): string {
  return str(v).trim();
}

function isHex(v: string): boolean {
  return /^#[0-9a-f]{6}$/i.test(v);
}

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace("#", "");
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

function rgba(hex: string, alpha: number): string {
  const [r, g, b] = hexToRgb(isHex(hex) ? hex : "#4f46e5");
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function isDarkHex(hex: string): boolean {
  const [r, g, b] = hexToRgb(hex);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 < 0.5;
}

const ZERO_DECIMAL = new Set(["JPY", "KRW", "VND", "CLP", "ISK", "UGX", "XAF", "XOF"]);

function formatPrice(cents: number, currency: string): string {
  if (!cents) return "Free";
  const cur = (currency || "USD").toUpperCase();
  const zero = ZERO_DECIMAL.has(cur);
  const value = zero ? cents : cents / 100;
  const whole = zero || Number.isInteger(value);
  try {
    return new Intl.NumberFormat(undefined, {
      style: "currency",
      currency: cur,
      minimumFractionDigits: whole ? 0 : 2,
      maximumFractionDigits: whole ? 0 : 2,
    }).format(value);
  } catch {
    return `${cur} ${value.toFixed(whole ? 0 : 2)}`;
  }
}

/** Split a price like "₹2,499" into symbol + amount so the amount can be set large. */
function splitPrice(label: string): { symbol: string; amount: string } {
  const m = label.match(/^([^\d]*)([\d.,\s]+)(.*)$/);
  if (!m) return { symbol: "", amount: label };
  return { symbol: (m[1] + m[3]).trim(), amount: m[2].trim() };
}

/** Description → perks when it has several lines ("• VIP lounge"). */
function descriptionParts(description: string): { lead: string; perks: string[] } {
  const lines = description
    .split(/\r?\n/)
    .map((l) => l.replace(/^\s*[-•*·]\s*/, "").trim())
    .filter(Boolean);
  if (lines.length <= 1) return { lead: lines[0] || "", perks: [] };
  return { lead: "", perks: lines };
}

function formatEventDate(value: unknown): string {
  const s = txt(value);
  if (!s) return "";
  const d = new Date(s.length === 10 ? `${s}T00:00:00` : s);
  if (Number.isNaN(d.getTime())) return "";
  // Fixed locale: the page is server-rendered, so server and browser must agree.
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

function eventVenue(ev: Record<string, unknown> | null | undefined): string {
  if (!ev) return "";
  if (txt(ev.event_type) === "virtual" || txt(ev.format) === "virtual") return "Online";
  return txt(ev.venue_name) || txt(ev.location) || txt(ev.city) || "";
}

type CommerceKind = "tickets" | "booths";

type LoadState<T> = { status: "idle" | "loading" | "ready" | "error"; data: T | null };

/** Fetch the public tickets / booths payload for the event shown on this page. */
function useCommerceData<T>(kind: CommerceKind, eventId: string): LoadState<T> {
  const [state, setState] = useState<LoadState<T>>({ status: eventId ? "loading" : "idle", data: null });
  useEffect(() => {
    if (!eventId) {
      setState({ status: "idle", data: null });
      return;
    }
    let cancelled = false;
    setState((prev) => ({ status: "loading", data: prev.data }));
    fetch(`${API_URL}/public/events/${eventId}/${kind}/`)
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
      .then((data) => {
        if (!cancelled) setState({ status: "ready", data });
      })
      .catch(() => {
        if (!cancelled) setState({ status: "error", data: null });
      });
    return () => {
      cancelled = true;
    };
  }, [kind, eventId]);
  return state;
}

function checkoutHref(eventId: string, path: string, isPublic: boolean): string {
  if (!eventId) return "#";
  if (isPublic) return `/e/${eventId}/${path}`;
  const origin = getSharePlatformOrigin();
  return `${origin}/e/${eventId}/${path}`;
}

/** Section wrapper: honours custom background, font and padding like the other blocks. */
function CommerceShell({
  p,
  defaultBg,
  className,
  children,
  wide = false,
}: {
  p: Record<string, unknown>;
  defaultBg: string;
  className?: string;
  children: React.ReactNode;
  wide?: boolean;
}) {
  const { previewLayout } = useLandingPreviewCtx();
  const custom = txt(p.backgroundColor);
  const bg = isHex(custom) ? custom : defaultBg;
  const fontFamily = landingFontStack(txt(p.fontFamily));
  return (
    <div
      className={cn("relative isolate overflow-hidden", landingSectionPad(previewLayout), "!py-16 sm:!py-20", className)}
      style={{ backgroundColor: bg, ...(fontFamily ? { fontFamily } : {}) }}
    >
      <div className={cn("relative mx-auto", wide ? "max-w-6xl" : "max-w-5xl")}>{children}</div>
    </div>
  );
}

function SectionIntro({
  p,
  accent,
  dark,
  icon: Icon,
  defaultEyebrow,
  defaultTitle,
  align = "center",
}: {
  p: Record<string, unknown>;
  accent: string;
  dark: boolean;
  icon: typeof Ticket;
  defaultEyebrow: string;
  defaultTitle: string;
  align?: "center" | "left";
}) {
  const eyebrow = p.eyebrow === undefined ? defaultEyebrow : txt(p.eyebrow);
  const title = txt(p.title) || defaultTitle;
  const subtitle = txt(p.subtitle);
  const centered = align === "center";
  return (
    <div className={cn("mb-12 sm:mb-14", centered ? "mx-auto max-w-2xl text-center" : "max-w-xl")}>
      {eyebrow ? (
        <span
          className={cn(
            "inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-[11px] font-semibold uppercase tracking-[0.2em]",
            dark ? "border-white/15 bg-white/[0.06] text-white/80" : "border-zinc-200 bg-white text-zinc-600 shadow-sm",
          )}
        >
          <Icon className="h-3.5 w-3.5" style={{ color: accent }} aria-hidden />
          {eyebrow}
        </span>
      ) : null}
      <h3
        {...withTypographySize(
          resolveTitleTypography(p),
          cn(
            "mt-5 text-3xl font-semibold tracking-[-0.02em] sm:text-[2.6rem] sm:leading-[1.1]",
            dark ? "text-white" : "text-zinc-950",
          ),
        )}
      >
        <LandingCopyInline value={title} />
      </h3>
      {subtitle ? (
        <p
          {...withTypographySize(
            resolveBodyTypography(p, { defaultColorClass: dark ? "text-white/60" : "text-zinc-500" }),
            cn("mt-4 text-[15px] leading-relaxed sm:text-base", dark ? "text-white/60" : "text-zinc-500"),
          )}
        >
          <LandingCopyInline value={subtitle} />
        </p>
      ) : null}
    </div>
  );
}

function SampleNotice({ kind, dark }: { kind: CommerceKind; dark: boolean }) {
  return (
    <p
      className={cn(
        "mx-auto mb-8 flex w-fit items-center gap-2 rounded-full border border-dashed px-3.5 py-1.5 text-[11px] font-medium",
        dark ? "border-white/20 text-white/55" : "border-zinc-300 text-zinc-500",
      )}
    >
      <Sparkles className="h-3 w-3" aria-hidden />
      {kind === "tickets"
        ? "Sample tickets · add ticket types in the Tickets tab to show your real prices"
        : "Sample packages · add booth packages in the Exhibitors tab to show your real offers"}
    </p>
  );
}

function CtaLink({
  href,
  isPublic,
  disabled,
  className,
  style,
  children,
}: {
  href: string;
  isPublic: boolean;
  disabled?: boolean;
  className?: string;
  style?: React.CSSProperties;
  children: React.ReactNode;
}) {
  if (disabled) {
    return (
      <span aria-disabled className={cn(className, "cursor-not-allowed opacity-60")} style={style}>
        {children}
      </span>
    );
  }
  return (
    <a
      href={href}
      className={className}
      style={style}
      onClick={(e) => {
        // The editor canvas uses clicks to select blocks; don't navigate away.
        if (!isPublic) e.preventDefault();
      }}
    >
      {children}
    </a>
  );
}

/* ------------------------------------------------------------------ */
/* Tickets                                                             */
/* ------------------------------------------------------------------ */

type TicketRow = {
  id: string;
  name: string;
  description: string;
  price_cents: number;
  remaining: number | null;
  state: string;
};

const SAMPLE_TICKETS: TicketRow[] = [
  {
    id: "sample-1",
    name: "General admission",
    description: "Full access to the expo floor\nAll keynote sessions\nNetworking reception",
    price_cents: 4900,
    remaining: null,
    state: "on_sale",
  },
  {
    id: "sample-2",
    name: "All-access pass",
    description: "Everything in General\nHands-on workshops\nSession recordings\nPriority seating",
    price_cents: 14900,
    remaining: 18,
    state: "on_sale",
  },
  {
    id: "sample-3",
    name: "VIP experience",
    description: "Everything in All-access\nVIP lounge & dinner\nMeet the speakers\nConcierge check-in",
    price_cents: 39900,
    remaining: null,
    state: "on_sale",
  },
];

function ticketStatus(t: TicketRow, salesBlocked: string): { label: string; buyable: boolean } {
  if (salesBlocked) return { label: salesBlocked, buyable: false };
  if (t.state === "sold_out") return { label: "Sold out", buyable: false };
  if (t.state === "not_started") return { label: "On sale soon", buyable: false };
  if (t.state === "ended") return { label: "Sales ended", buyable: false };
  return { label: "", buyable: true };
}

/** Which ticket gets the spotlight: the middle one of three, else the second. */
function featuredIndex(count: number, mode: string): number {
  if (mode === "none" || count < 1) return -1;
  if (count === 1) return 0;
  if (mode === "first") return 0;
  if (mode === "last") return count - 1;
  return count >= 3 ? Math.floor((count - 1) / 2) : 1;
}

export function TicketsSectionPreview({
  p,
  accentHex = "#4f46e5",
  className,
}: {
  p: Record<string, unknown>;
  accentHex?: string;
  className?: string;
}) {
  const { previewLayout, live } = useLandingPreviewCtx();
  const isPublic = Boolean(live?.isPublic);
  const ev = live?.event || null;
  const eventId = txt(ev?.id);
  const { status, data } = useCommerceData<Record<string, any>>("tickets", eventId);
  const layoutId = resolveLayoutId("tickets", p);
  const accent = isHex(txt(p.accentColor)) ? txt(p.accentColor) : isHex(accentHex) ? accentHex : "#4f46e5";

  const realTickets: TicketRow[] = useMemo(
    () =>
      (Array.isArray(data?.ticket_types) ? data.ticket_types : [])
        .filter((t) => t && t.state !== "inactive")
        .map((t) => ({
          id: str(t.id),
          name: str(t.name),
          description: str(t.description),
          price_cents: Number(t.price_cents) || 0,
          remaining: t.remaining == null ? null : Number(t.remaining),
          state: str(t.state),
        })),
    [data],
  );

  const useSamples = !isPublic && status !== "loading" && realTickets.length === 0;
  const tickets = useSamples ? SAMPLE_TICKETS : realTickets;
  const currency = txt(data?.currency) || "USD";

  // Public page: nothing to sell → hide the block entirely.
  if (isPublic && (status === "error" || status === "idle" || (status === "ready" && !tickets.length))) return null;

  const salesBlocked = useSamples
    ? ""
    : data?.invite_only
      ? "Invite only"
      : data && data.registration_open === false
        ? "Sales closed"
        : data?.spots_left === 0
          ? "Sold out"
          : "";

  const ctaLabel = txt(p.ctaLabel) || "Get tickets";
  const highlightLabel =
    tickets.length < 2 ? "" : p.highlightLabel === undefined ? "Most popular" : txt(p.highlightLabel);
  const featured = featuredIndex(tickets.length, txt(p.highlight) || "auto");
  const showRemaining = p.showRemaining !== false;
  const showTrust = p.showTrustRow !== false;
  const footnote = txt(p.footnote);
  const hrefFor = (id: string) =>
    checkoutHref(eventId, useSamples || !id ? "tickets" : `tickets?t=${encodeURIComponent(id)}`, isPublic);
  const loading = status === "loading" && !tickets.length;
  const stack = previewLayout === "mobile";

  const common = {
    p,
    accent,
    tickets,
    currency,
    featured,
    highlightLabel,
    ctaLabel,
    salesBlocked,
    showRemaining,
    hrefFor,
    isPublic,
    stack,
    previewLayout,
    loading,
  };

  if (layoutId === "pricing_columns") {
    return (
      <CommerceShell p={p} defaultBg="#ffffff" className={className}>
        <SectionIntro p={p} accent={accent} dark={false} icon={Ticket} defaultEyebrow="Tickets" defaultTitle="Choose your pass" />
        {useSamples ? <SampleNotice kind="tickets" dark={false} /> : null}
        <PricingColumns {...common} />
        {showTrust ? <TrustRow dark={false} accent={accent} /> : null}
        {footnote ? <p className="mt-6 text-center text-xs text-zinc-400">{footnote}</p> : null}
      </CommerceShell>
    );
  }

  if (layoutId === "pass_rows") {
    const bg = isHex(txt(p.backgroundColor)) ? txt(p.backgroundColor) : "#f7f5f0";
    return (
      <CommerceShell p={p} defaultBg="#f7f5f0" className={className}>
        <div className={cn("gap-12", stack ? "flex flex-col" : "grid grid-cols-[0.85fr_1.15fr] items-start")}>
          <div className={cn(!stack && "sticky top-24")}>
            <SectionIntro p={p} accent={accent} dark={isDarkHex(bg)} icon={Ticket} defaultEyebrow="Admission" defaultTitle="Reserve your place" align="left" />
            <EventMetaChips ev={ev} dark={isDarkHex(bg)} />
            {useSamples ? <div className="mt-6"><SampleNotice kind="tickets" dark={isDarkHex(bg)} /></div> : null}
          </div>
          <PassRows {...common} dark={isDarkHex(bg)} />
        </div>
        {showTrust ? <TrustRow dark={isDarkHex(bg)} accent={accent} /> : null}
        {footnote ? <p className="mt-6 text-center text-xs text-zinc-500">{footnote}</p> : null}
      </CommerceShell>
    );
  }

  // Default: "ticket_stubs" — dark stage with real ticket-shaped cards.
  const stageBg = isHex(txt(p.backgroundColor)) ? txt(p.backgroundColor) : "#09090f";
  const dark = isDarkHex(stageBg);
  return (
    <CommerceShell p={p} defaultBg="#09090f" className={className} wide>
      {dark ? (
        <>
          <div
            aria-hidden
            className="pointer-events-none absolute -top-40 left-1/2 -z-10 h-[520px] w-[900px] -translate-x-1/2 rounded-full blur-3xl"
            style={{ background: `radial-gradient(closest-side, ${rgba(accent, 0.35)}, transparent)` }}
          />
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 -z-10 opacity-[0.35]"
            style={{
              backgroundImage:
                "linear-gradient(rgba(255,255,255,0.05) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.05) 1px, transparent 1px)",
              backgroundSize: "56px 56px",
              maskImage: "radial-gradient(ellipse at top, black 30%, transparent 75%)",
              WebkitMaskImage: "radial-gradient(ellipse at top, black 30%, transparent 75%)",
            }}
          />
        </>
      ) : null}
      <SectionIntro p={p} accent={accent} dark={dark} icon={Ticket} defaultEyebrow="Tickets" defaultTitle="Get your ticket" />
      <div className="-mt-6 mb-10 flex justify-center">
        <EventMetaChips ev={ev} dark={dark} />
      </div>
      {useSamples ? <SampleNotice kind="tickets" dark={dark} /> : null}
      <TicketStubs {...common} stageBg={stageBg} dark={dark} />
      {showTrust ? <TrustRow dark={dark} accent={accent} /> : null}
      {footnote ? (
        <p className={cn("mt-6 text-center text-xs", dark ? "text-white/40" : "text-zinc-400")}>{footnote}</p>
      ) : null}
    </CommerceShell>
  );
}

function EventMetaChips({ ev, dark }: { ev: Record<string, unknown> | null; dark: boolean }) {
  const date = formatEventDate(ev?.start_date || ev?.date);
  const venue = eventVenue(ev);
  if (!date && !venue) return null;
  const chip = cn(
    "inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium",
    dark ? "bg-white/[0.06] text-white/70 ring-1 ring-white/10" : "bg-white text-zinc-600 ring-1 ring-zinc-200",
  );
  return (
    <div className="flex flex-wrap items-center gap-2">
      {date ? (
        <span className={chip}>
          <Calendar className="h-3.5 w-3.5" aria-hidden /> {date}
        </span>
      ) : null}
      {venue ? (
        <span className={chip}>
          <MapPin className="h-3.5 w-3.5" aria-hidden /> {venue}
        </span>
      ) : null}
    </div>
  );
}

function TrustRow({ dark, accent }: { dark: boolean; accent: string }) {
  const items = [
    { icon: ShieldCheck, label: "Secure checkout" },
    { icon: Zap, label: "Instant e-ticket by email" },
    { icon: QrCode, label: "QR check-in at the door" },
  ];
  return (
    <div
      className={cn(
        "mx-auto mt-12 flex max-w-3xl flex-wrap items-center justify-center gap-x-8 gap-y-3 text-xs font-medium",
        dark ? "text-white/50" : "text-zinc-500",
      )}
    >
      {items.map(({ icon: Icon, label }) => (
        <span key={label} className="inline-flex items-center gap-2">
          <Icon className="h-4 w-4" style={{ color: accent }} aria-hidden />
          {label}
        </span>
      ))}
    </div>
  );
}

function PriceTag({
  cents,
  currency,
  className,
  symbolClass,
}: {
  cents: number;
  currency: string;
  className?: string;
  symbolClass?: string;
}) {
  const label = formatPrice(cents, currency);
  if (!cents) return <span className={className}>{label}</span>;
  const { symbol, amount } = splitPrice(label);
  return (
    <span className={cn("inline-flex items-start gap-1", className)}>
      {symbol ? <span className={cn("mt-[0.2em] text-[0.45em] font-semibold", symbolClass)}>{symbol}</span> : null}
      <span>{amount}</span>
    </span>
  );
}

function RemainingBadge({ remaining, dark }: { remaining: number | null; dark: boolean }) {
  if (remaining == null || remaining > 25 || remaining <= 0) return null;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold",
        dark ? "bg-amber-400/15 text-amber-300" : "bg-amber-50 text-amber-700 ring-1 ring-amber-200",
      )}
    >
      <span className="relative flex h-1.5 w-1.5">
        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-amber-400 opacity-75" />
        <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-amber-500" />
      </span>
      Only {remaining} left
    </span>
  );
}

function SkeletonCards({ count = 3, dark }: { count?: number; dark: boolean }) {
  return (
    <div className="grid gap-6 sm:grid-cols-3">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className={cn("h-[380px] animate-pulse rounded-3xl", dark ? "bg-white/[0.05]" : "bg-zinc-100")} />
      ))}
    </div>
  );
}

function gridColsFor(count: number, stack: boolean, previewLayout: string): string {
  if (stack || count <= 1) return "grid-cols-1 max-w-md mx-auto";
  if (count === 2) return "grid-cols-2 max-w-3xl mx-auto";
  if (previewLayout === "tablet") return "grid-cols-2";
  return count === 4 ? "grid-cols-2 lg:grid-cols-4" : "grid-cols-3";
}

/** Ticket-shaped cards: main body, perforated tear line, and a price stub. */
function TicketStubs({
  tickets,
  currency,
  featured,
  highlightLabel,
  ctaLabel,
  salesBlocked,
  showRemaining,
  hrefFor,
  isPublic,
  stack,
  previewLayout,
  accent,
  stageBg,
  dark,
  loading,
}) {
  if (loading) return <SkeletonCards dark={dark} />;
  if (tickets.length === 1 && !stack) {
    return (
      <SingleTicket
        t={tickets[0]}
        currency={currency}
        ctaLabel={ctaLabel}
        salesBlocked={salesBlocked}
        showRemaining={showRemaining}
        href={hrefFor(tickets[0].id)}
        isPublic={isPublic}
        accent={accent}
        stageBg={stageBg}
        dark={dark}
      />
    );
  }
  return (
    <div className={cn("grid items-stretch gap-6", gridColsFor(tickets.length, stack, previewLayout))}>
      {tickets.map((t, i) => {
        const isFeatured = i === featured;
        const { lead, perks } = descriptionParts(t.description);
        const st = ticketStatus(t, salesBlocked);
        const serial = `No. ${String(i + 1).padStart(3, "0")}`;
        const cardBg = dark ? (isFeatured ? "#14141d" : "#101018") : "#ffffff";
        return (
          <div
            key={t.id || i}
            className={cn(
              "group relative flex h-full flex-col transition-transform duration-300",
              isPublic && "hover:-translate-y-1.5",
              isFeatured && !stack && "z-10 sm:scale-[1.03]",
            )}
          >
            {/* Gradient rim on the spotlight ticket */}
            <div
              aria-hidden
              className="absolute -inset-px rounded-[26px]"
              style={{
                background: isFeatured
                  ? `linear-gradient(160deg, ${accent}, ${rgba(accent, 0.15)} 45%, ${rgba(accent, 0.7)})`
                  : dark
                    ? "linear-gradient(160deg, rgba(255,255,255,0.16), rgba(255,255,255,0.04))"
                    : "linear-gradient(160deg, #e4e4e7, #f4f4f5)",
              }}
            />
            {isFeatured ? (
              <div
                aria-hidden
                className="absolute -inset-6 -z-10 rounded-[40px] opacity-60 blur-2xl"
                style={{ background: rgba(accent, dark ? 0.28 : 0.18) }}
              />
            ) : null}

            <div className="relative flex h-full flex-col overflow-hidden rounded-[25px]" style={{ backgroundColor: cardBg }}>
              {/* Holographic sheen */}
              {isFeatured ? (
                <div
                  aria-hidden
                  className="pointer-events-none absolute inset-0 opacity-70"
                  style={{
                    background: `linear-gradient(115deg, transparent 20%, ${rgba(accent, 0.12)} 38%, rgba(255,255,255,0.06) 46%, transparent 60%)`,
                  }}
                />
              ) : null}

              {/* Main body */}
              <div className="relative flex flex-1 flex-col p-7">
                <div className="flex items-center justify-between gap-3">
                  <span
                    className={cn(
                      "font-mono text-[10px] uppercase tracking-[0.25em]",
                      dark ? "text-white/35" : "text-zinc-400",
                    )}
                  >
                    {serial}
                  </span>
                  {isFeatured && highlightLabel ? (
                    <span
                      className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.14em] text-white shadow-lg"
                      style={{ background: `linear-gradient(135deg, ${accent}, ${rgba(accent, 0.75)})` }}
                    >
                      <Crown className="h-3 w-3" aria-hidden /> {highlightLabel}
                    </span>
                  ) : showRemaining ? (
                    <RemainingBadge remaining={t.remaining} dark={dark} />
                  ) : null}
                </div>

                <h4 className={cn("mt-6 text-xl font-semibold tracking-tight", dark ? "text-white" : "text-zinc-950")}>
                  {t.name}
                </h4>
                {lead ? (
                  <p className={cn("mt-2 text-sm leading-relaxed", dark ? "text-white/55" : "text-zinc-500")}>{lead}</p>
                ) : null}
                {perks.length ? (
                  <ul className="mt-5 space-y-2.5">
                    {perks.map((perk, j) => (
                      <li key={j} className={cn("flex items-start gap-2.5 text-sm", dark ? "text-white/75" : "text-zinc-600")}>
                        <span
                          className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full"
                          style={{ backgroundColor: rgba(accent, dark ? 0.2 : 0.12) }}
                        >
                          <Check className="h-2.5 w-2.5" style={{ color: accent }} strokeWidth={3} aria-hidden />
                        </span>
                        {perk}
                      </li>
                    ))}
                  </ul>
                ) : null}
                {isFeatured && showRemaining && t.remaining != null && t.remaining <= 25 ? (
                  <div className="mt-5">
                    <RemainingBadge remaining={t.remaining} dark={dark} />
                  </div>
                ) : null}
              </div>

              {/* Perforated tear line with punched notches */}
              <div className="relative h-6 shrink-0" aria-hidden>
                <span className="absolute -left-3 top-0 h-6 w-6 rounded-full" style={{ backgroundColor: stageBg }} />
                <span className="absolute -right-3 top-0 h-6 w-6 rounded-full" style={{ backgroundColor: stageBg }} />
                <span
                  className="absolute left-5 right-5 top-1/2 border-t-2 border-dashed"
                  style={{ borderColor: dark ? "rgba(255,255,255,0.12)" : "#e4e4e7" }}
                />
              </div>

              {/* Stub */}
              <div className="relative flex items-end justify-between gap-4 px-7 pb-7 pt-3">
                <div>
                  <p className={cn("text-[10px] font-semibold uppercase tracking-[0.2em]", dark ? "text-white/40" : "text-zinc-400")}>
                    Admit one
                  </p>
                  <PriceTag
                    cents={t.price_cents}
                    currency={currency}
                    className={cn("mt-1 text-4xl font-semibold tracking-tight", dark ? "text-white" : "text-zinc-950")}
                    symbolClass={dark ? "text-white/60" : "text-zinc-500"}
                  />
                </div>
                <Barcode seed={t.id || String(i)} dark={dark} />
              </div>
              <div className="px-7 pb-7">
                <CtaLink
                  href={hrefFor(t.id)}
                  isPublic={isPublic}
                  disabled={!st.buyable}
                  className={cn(
                    "flex h-12 w-full items-center justify-center gap-2 rounded-2xl text-sm font-semibold transition-all duration-200",
                    isFeatured
                      ? "text-white shadow-lg hover:brightness-110"
                      : dark
                        ? "bg-white text-zinc-950 hover:bg-white/90"
                        : "bg-zinc-950 text-white hover:bg-zinc-800",
                  )}
                  style={
                    isFeatured
                      ? { background: `linear-gradient(135deg, ${accent}, ${rgba(accent, 0.8)})`, boxShadow: `0 12px 30px -10px ${rgba(accent, 0.7)}` }
                      : undefined
                  }
                >
                  {st.buyable ? (
                    <>
                      {ctaLabel}
                      <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" aria-hidden />
                    </>
                  ) : (
                    <>
                      <Lock className="h-3.5 w-3.5" aria-hidden /> {st.label}
                    </>
                  )}
                </CtaLink>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** One ticket on desktop: a wide stub with a vertical tear line. */
function SingleTicket({ t, currency, ctaLabel, salesBlocked, showRemaining, href, isPublic, accent, stageBg, dark }) {
  const { lead, perks } = descriptionParts(t.description);
  const st = ticketStatus(t, salesBlocked);
  const cardBg = dark ? "#13131c" : "#ffffff";
  return (
    <div className={cn("group relative mx-auto max-w-3xl transition-transform duration-300", isPublic && "hover:-translate-y-1")}>
      <div aria-hidden className="absolute -inset-8 -z-10 rounded-[48px] opacity-60 blur-3xl" style={{ background: rgba(accent, dark ? 0.25 : 0.15) }} />
      <div
        aria-hidden
        className="absolute -inset-px rounded-[29px]"
        style={{ background: `linear-gradient(120deg, ${accent}, ${rgba(accent, 0.12)} 45%, ${rgba(accent, 0.75)})` }}
      />
      <div className="relative grid grid-cols-[1fr_auto_230px] overflow-hidden rounded-[28px]" style={{ backgroundColor: cardBg }}>
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0"
          style={{ background: `linear-gradient(115deg, transparent 25%, ${rgba(accent, 0.1)} 42%, rgba(255,255,255,0.05) 50%, transparent 62%)` }}
        />
        {/* Main */}
        <div className="relative flex flex-col justify-between p-9">
          <div>
            <div className="flex items-center gap-3">
              <span className={cn("font-mono text-[10px] uppercase tracking-[0.25em]", dark ? "text-white/35" : "text-zinc-400")}>No. 001</span>
              {showRemaining ? <RemainingBadge remaining={t.remaining} dark={dark} /> : null}
            </div>
            <h4 className={cn("mt-5 text-3xl font-semibold tracking-tight", dark ? "text-white" : "text-zinc-950")}>{t.name}</h4>
            {lead ? <p className={cn("mt-2 max-w-md text-sm leading-relaxed", dark ? "text-white/55" : "text-zinc-500")}>{lead}</p> : null}
            {perks.length ? (
              <ul className="mt-5 grid grid-cols-2 gap-x-6 gap-y-2.5">
                {perks.map((perk, j) => (
                  <li key={j} className={cn("flex items-start gap-2.5 text-sm", dark ? "text-white/75" : "text-zinc-600")}>
                    <Check className="mt-0.5 h-4 w-4 shrink-0" style={{ color: accent }} strokeWidth={2.5} aria-hidden />
                    {perk}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
          <div className="mt-8">
            <CtaLink
              href={href}
              isPublic={isPublic}
              disabled={!st.buyable}
              className="inline-flex h-12 items-center justify-center gap-2 rounded-2xl px-7 text-sm font-semibold text-white shadow-lg transition-all hover:brightness-110"
              style={{ background: `linear-gradient(135deg, ${accent}, ${rgba(accent, 0.8)})`, boxShadow: `0 12px 30px -10px ${rgba(accent, 0.7)}` }}
            >
              {st.buyable ? (
                <>
                  {ctaLabel} <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" aria-hidden />
                </>
              ) : (
                <>
                  <Lock className="h-3.5 w-3.5" aria-hidden /> {st.label}
                </>
              )}
            </CtaLink>
          </div>
        </div>
        {/* Vertical tear line */}
        <div className="relative w-6" aria-hidden>
          <span className="absolute -top-3 left-0 h-6 w-6 rounded-full" style={{ backgroundColor: stageBg }} />
          <span className="absolute -bottom-3 left-0 h-6 w-6 rounded-full" style={{ backgroundColor: stageBg }} />
          <span className="absolute bottom-5 left-1/2 top-5 border-l-2 border-dashed" style={{ borderColor: dark ? "rgba(255,255,255,0.12)" : "#e4e4e7" }} />
        </div>
        {/* Stub */}
        <div className="relative flex flex-col items-center justify-center gap-4 p-8 text-center">
          <p className={cn("text-[10px] font-semibold uppercase tracking-[0.25em]", dark ? "text-white/40" : "text-zinc-400")}>Admit one</p>
          <PriceTag
            cents={t.price_cents}
            currency={currency}
            className={cn("text-5xl font-semibold tracking-tight", dark ? "text-white" : "text-zinc-950")}
            symbolClass={dark ? "text-white/60" : "text-zinc-500"}
          />
          <Barcode seed={t.id || "single"} dark={dark} />
        </div>
      </div>
    </div>
  );
}

/** Decorative barcode, stable per ticket. */
function Barcode({ seed, dark }: { seed: string; dark: boolean }) {
  const bars = useMemo(() => {
    let h = 0;
    for (const c of seed) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    return Array.from({ length: 22 }, (_, i) => {
      h = (h * 1103515245 + 12345) >>> 0;
      return 1 + ((h >> 16) % 3) + (i % 7 === 0 ? 1 : 0);
    });
  }, [seed]);
  return (
    <div className="flex h-10 items-stretch gap-[2px] opacity-80" aria-hidden>
      {bars.map((w, i) => (
        <span key={i} style={{ width: w, backgroundColor: dark ? "rgba(255,255,255,0.55)" : "#18181b" }} />
      ))}
    </div>
  );
}

/** Light pricing columns; the spotlight column is set in dark. */
function PricingColumns({
  tickets,
  currency,
  featured,
  highlightLabel,
  ctaLabel,
  salesBlocked,
  showRemaining,
  hrefFor,
  isPublic,
  stack,
  previewLayout,
  accent,
  loading,
}) {
  if (loading) return <SkeletonCards dark={false} />;
  return (
    <div className={cn("grid items-stretch gap-5", gridColsFor(tickets.length, stack, previewLayout))}>
      {tickets.map((t, i) => {
        const isFeatured = i === featured;
        const { lead, perks } = descriptionParts(t.description);
        const st = ticketStatus(t, salesBlocked);
        return (
          <div
            key={t.id || i}
            className={cn(
              "relative flex flex-col rounded-[28px] p-8 transition-all duration-300",
              isFeatured
                ? "bg-zinc-950 text-white shadow-[0_30px_60px_-20px_rgba(0,0,0,0.45)]"
                : "border border-zinc-200 bg-white text-zinc-950 shadow-[0_1px_2px_rgba(0,0,0,0.04)]",
              isPublic && !isFeatured && "hover:border-zinc-300 hover:shadow-xl",
            )}
          >
            {isFeatured ? (
              <div
                aria-hidden
                className="pointer-events-none absolute inset-x-8 top-0 h-px"
                style={{ background: `linear-gradient(90deg, transparent, ${accent}, transparent)` }}
              />
            ) : null}
            <div className="flex items-center justify-between gap-2">
              <p className={cn("text-sm font-semibold", isFeatured ? "text-white/80" : "text-zinc-500")}>{t.name}</p>
              {isFeatured && highlightLabel ? (
                <span
                  className="rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.14em] text-white"
                  style={{ backgroundColor: accent }}
                >
                  {highlightLabel}
                </span>
              ) : showRemaining ? (
                <RemainingBadge remaining={t.remaining} dark={false} />
              ) : null}
            </div>
            <PriceTag
              cents={t.price_cents}
              currency={currency}
              className="mt-6 text-5xl font-semibold tracking-[-0.03em]"
              symbolClass={isFeatured ? "text-white/50" : "text-zinc-400"}
            />
            <p className={cn("mt-1 text-xs", isFeatured ? "text-white/45" : "text-zinc-400")}>per ticket</p>
            {lead ? (
              <p className={cn("mt-5 text-sm leading-relaxed", isFeatured ? "text-white/65" : "text-zinc-500")}>{lead}</p>
            ) : null}
            {perks.length ? <div className={cn("my-6 h-px", isFeatured ? "bg-white/10" : "bg-zinc-100")} /> : null}
            {perks.length ? (
              <ul className="mb-8 space-y-3">
                {perks.map((perk, j) => (
                  <li key={j} className={cn("flex items-start gap-3 text-sm", isFeatured ? "text-white/80" : "text-zinc-600")}>
                    <BadgeCheck className="mt-0.5 h-4 w-4 shrink-0" style={{ color: accent }} aria-hidden />
                    {perk}
                  </li>
                ))}
              </ul>
            ) : (
              <div className="mb-8" />
            )}
            <CtaLink
              href={hrefFor(t.id)}
              isPublic={isPublic}
              disabled={!st.buyable}
              className={cn(
                "mt-auto flex h-12 items-center justify-center gap-2 rounded-full text-sm font-semibold transition-all",
                isFeatured ? "text-white hover:brightness-110" : "border border-zinc-300 text-zinc-900 hover:border-zinc-900",
              )}
              style={isFeatured ? { backgroundColor: accent } : undefined}
            >
              {st.buyable ? (
                <>
                  {ctaLabel} <ArrowUpRight className="h-4 w-4" aria-hidden />
                </>
              ) : (
                <>
                  <Lock className="h-3.5 w-3.5" aria-hidden /> {st.label}
                </>
              )}
            </CtaLink>
          </div>
        );
      })}
    </div>
  );
}

/** Editorial list of passes: name and perks left, price and arrow right. */
function PassRows({
  tickets,
  currency,
  featured,
  highlightLabel,
  ctaLabel,
  salesBlocked,
  showRemaining,
  hrefFor,
  isPublic,
  accent,
  dark,
  loading,
}) {
  if (loading) {
    return (
      <div className="space-y-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className={cn("h-28 animate-pulse rounded-3xl", dark ? "bg-white/5" : "bg-black/[0.04]")} />
        ))}
      </div>
    );
  }
  return (
    <div className="space-y-3">
      {tickets.map((t, i) => {
        const isFeatured = i === featured;
        const { lead, perks } = descriptionParts(t.description);
        const st = ticketStatus(t, salesBlocked);
        return (
          <CtaLink
            key={t.id || i}
            href={hrefFor(t.id)}
            isPublic={isPublic}
            disabled={!st.buyable}
            className={cn(
              "group relative flex items-center gap-6 overflow-hidden rounded-3xl border p-6 transition-all duration-300 sm:p-7",
              dark ? "border-white/10 bg-white/[0.04]" : "border-black/[0.06] bg-white",
              isPublic && st.buyable && "hover:-translate-y-0.5 hover:shadow-[0_20px_40px_-20px_rgba(0,0,0,0.25)]",
            )}
            style={isFeatured ? { boxShadow: `inset 0 0 0 1.5px ${accent}` } : undefined}
          >
            <span aria-hidden className="absolute inset-y-0 left-0 w-1.5" style={{ backgroundColor: isFeatured ? accent : "transparent" }} />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <p className={cn("text-lg font-semibold tracking-tight", dark ? "text-white" : "text-zinc-950")}>{t.name}</p>
                {isFeatured && highlightLabel ? (
                  <span
                    className="rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.12em]"
                    style={{ backgroundColor: rgba(accent, 0.12), color: accent }}
                  >
                    {highlightLabel}
                  </span>
                ) : null}
                {showRemaining ? <RemainingBadge remaining={t.remaining} dark={dark} /> : null}
              </div>
              {lead ? (
                <p className={cn("mt-1.5 text-sm leading-relaxed", dark ? "text-white/55" : "text-zinc-500")}>{lead}</p>
              ) : null}
              {perks.length ? (
                <p className={cn("mt-1.5 text-sm leading-relaxed", dark ? "text-white/55" : "text-zinc-500")}>
                  {perks.join(" · ")}
                </p>
              ) : null}
            </div>
            <div className="flex shrink-0 items-center gap-5">
              <div className="text-right">
                <PriceTag
                  cents={t.price_cents}
                  currency={currency}
                  className={cn("text-3xl font-semibold tracking-tight", dark ? "text-white" : "text-zinc-950")}
                  symbolClass={dark ? "text-white/50" : "text-zinc-400"}
                />
                {!st.buyable ? (
                  <p className={cn("text-xs font-medium", dark ? "text-white/45" : "text-zinc-400")}>{st.label}</p>
                ) : null}
              </div>
              <span
                className={cn(
                  "flex h-11 w-11 items-center justify-center rounded-full transition-all duration-300",
                  st.buyable && "group-hover:scale-110",
                )}
                style={{ backgroundColor: st.buyable ? accent : dark ? "rgba(255,255,255,0.1)" : "#e4e4e7" }}
                title={st.buyable ? ctaLabel : st.label}
              >
                {st.buyable ? (
                  <ArrowUpRight className="h-5 w-5 text-white" aria-hidden />
                ) : (
                  <Lock className="h-4 w-4 text-zinc-500" aria-hidden />
                )}
              </span>
            </div>
          </CtaLink>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Exhibitor booths                                                    */
/* ------------------------------------------------------------------ */

type BoothRow = {
  id: string;
  name: string;
  description: string;
  tier: string;
  price_cents: number;
  includes: string[];
  team_size: number | null;
  remaining: number | null;
  sold_out: boolean;
};

const SAMPLE_BOOTHS: BoothRow[] = [
  {
    id: "sample-silver",
    name: "Startup pod",
    description: "A compact pod on the main expo floor.",
    tier: "silver",
    price_cents: 99900,
    includes: ["3×3 m pod with counter", "Logo on event site", "Lead capture app"],
    team_size: 2,
    remaining: null,
    sold_out: false,
  },
  {
    id: "sample-gold",
    name: "Standard booth",
    description: "Prime aisle space with room to demo.",
    tier: "gold",
    price_cents: 249900,
    includes: ["6×3 m booth, power & Wi-Fi", "Listing in the attendee app", "Lead capture app", "2 conference passes"],
    team_size: 4,
    remaining: 6,
    sold_out: false,
  },
  {
    id: "sample-platinum",
    name: "Headline partner",
    description: "Front-of-house island and stage time.",
    tier: "platinum",
    price_cents: 799900,
    includes: ["Island booth at the entrance", "10-minute stage slot", "Logo on badges & signage", "Pre-event email feature"],
    team_size: 8,
    remaining: 1,
    sold_out: false,
  },
];

const TIER_STYLES: Record<string, { label: string; gradient: string; ink: string; chip: string }> = {
  platinum: {
    label: "Platinum",
    gradient: "linear-gradient(135deg, #e5e7eb 0%, #f9fafb 35%, #9ca3af 65%, #e5e7eb 100%)",
    ink: "#111827",
    chip: "#1f2937",
  },
  gold: {
    label: "Gold",
    gradient: "linear-gradient(135deg, #b8860b 0%, #f5d77a 35%, #c9a227 65%, #fbe7a1 100%)",
    ink: "#3b2a00",
    chip: "#7a5a00",
  },
  silver: {
    label: "Silver",
    gradient: "linear-gradient(135deg, #a1a1aa 0%, #f4f4f5 40%, #d4d4d8 70%, #fafafa 100%)",
    ink: "#27272a",
    chip: "#52525b",
  },
  bronze: {
    label: "Bronze",
    gradient: "linear-gradient(135deg, #8c4a1f 0%, #e0a473 40%, #a8622f 70%, #f0c39a 100%)",
    ink: "#3a1a05",
    chip: "#7a3c12",
  },
};

function tierStyle(tier: string, accent: string) {
  const key = txt(tier).toLowerCase();
  if (TIER_STYLES[key]) return TIER_STYLES[key];
  return {
    label: txt(tier),
    gradient: `linear-gradient(135deg, ${accent}, ${rgba(accent, 0.65)})`,
    ink: "#ffffff",
    chip: accent,
  };
}

export function ExhibitorsSectionPreview({
  p,
  accentHex = "#4f46e5",
  className,
}: {
  p: Record<string, unknown>;
  accentHex?: string;
  className?: string;
}) {
  const { previewLayout, live } = useLandingPreviewCtx();
  const isPublic = Boolean(live?.isPublic);
  const ev = live?.event || null;
  const eventId = txt(ev?.id);
  const { status, data } = useCommerceData<Record<string, any>>("booths", eventId);
  const layoutId = resolveLayoutId("exhibitors", p);
  const accent = isHex(txt(p.accentColor)) ? txt(p.accentColor) : isHex(accentHex) ? accentHex : "#4f46e5";
  const stack = previewLayout === "mobile";

  const realPackages: BoothRow[] = useMemo(
    () =>
      (Array.isArray(data?.packages) ? data.packages : []).map((b) => ({
        id: str(b.id),
        name: str(b.name),
        description: str(b.description),
        tier: str(b.tier),
        price_cents: Number(b.price_cents) || 0,
        includes: Array.isArray(b.includes) ? b.includes.map(str).filter(Boolean) : [],
        team_size: b.team_size == null ? null : Number(b.team_size),
        remaining: b.remaining == null ? null : Number(b.remaining),
        sold_out: Boolean(b.sold_out),
      })),
    [data],
  );
  const useSamples = !isPublic && status !== "loading" && realPackages.length === 0;
  const packages = useSamples ? SAMPLE_BOOTHS : realPackages;
  const currency = txt(data?.currency) || "USD";

  if (isPublic && (status === "error" || status === "idle" || (status === "ready" && !packages.length))) return null;

  const ctaLabel = txt(p.ctaLabel) || "Book this booth";
  const highlightLabel =
    packages.length < 2 ? "" : p.highlightLabel === undefined ? "Best value" : txt(p.highlightLabel);
  const featured = featuredIndex(packages.length, txt(p.highlight) || "auto");
  const hrefFor = (id: string) =>
    checkoutHref(eventId, useSamples || !id ? "exhibit" : `exhibit?package=${encodeURIComponent(id)}`, isPublic);
  const loading = status === "loading" && !packages.length;
  const stats = (Array.isArray(p.stats) ? p.stats : [])
    .map((s) => (s && typeof s === "object" ? s : {}))
    .filter((s) => txt(s.value) || txt(s.label));
  const fromPrice = packages.length ? Math.min(...packages.map((b) => b.price_cents)) : 0;

  if (layoutId === "exhibit_pitch") {
    const bg = isHex(txt(p.backgroundColor)) ? txt(p.backgroundColor) : "#0b1220";
    const dark = isDarkHex(bg);
    return (
      <CommerceShell p={p} defaultBg="#0b1220" className={className} wide>
        {dark ? (
          <div
            aria-hidden
            className="pointer-events-none absolute -right-40 top-0 -z-10 h-[600px] w-[600px] rounded-full blur-3xl"
            style={{ background: `radial-gradient(closest-side, ${rgba(accent, 0.3)}, transparent)` }}
          />
        ) : null}
        <div className={cn("gap-12", stack ? "flex flex-col" : "grid grid-cols-[1fr_1.1fr] items-center")}>
          <div>
            <SectionIntro p={p} accent={accent} dark={dark} icon={Store} defaultEyebrow="Exhibit with us" defaultTitle="Put your brand on the floor" align="left" />
            {stats.length ? (
              <div className={cn("grid gap-6 border-t pt-8", stats.length >= 3 ? "grid-cols-3" : "grid-cols-2", dark ? "border-white/10" : "border-zinc-200")}>
                {stats.map((s, i) => (
                  <div key={i}>
                    <p className={cn("text-3xl font-semibold tracking-tight", dark ? "text-white" : "text-zinc-950")}>{txt(s.value)}</p>
                    <p className={cn("mt-1 text-xs", dark ? "text-white/50" : "text-zinc-500")}>{txt(s.label)}</p>
                  </div>
                ))}
              </div>
            ) : null}
            {fromPrice && !loading ? (
              <p className={cn("mt-8 text-sm", dark ? "text-white/60" : "text-zinc-500")}>
                Booths from{" "}
                <span className={cn("font-semibold", dark ? "text-white" : "text-zinc-950")}>{formatPrice(fromPrice, currency)}</span>
              </p>
            ) : null}
          </div>
          <div className="space-y-3">
            {useSamples ? <SampleNotice kind="booths" dark={dark} /> : null}
            {loading
              ? [0, 1, 2].map((i) => <div key={i} className={cn("h-24 animate-pulse rounded-2xl", dark ? "bg-white/5" : "bg-zinc-100")} />)
              : packages.map((b, i) => {
                  const tier = tierStyle(b.tier, accent);
                  return (
                    <CtaLink
                      key={b.id || i}
                      href={hrefFor(b.id)}
                      isPublic={isPublic}
                      disabled={b.sold_out}
                      className={cn(
                        "group flex items-center gap-5 rounded-2xl border p-5 backdrop-blur transition-all duration-300",
                        dark ? "border-white/10 bg-white/[0.04] hover:bg-white/[0.07]" : "border-zinc-200 bg-white hover:shadow-lg",
                      )}
                    >
                      <span
                        className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl shadow-inner"
                        style={{ background: tier.gradient }}
                      >
                        <Store className="h-5 w-5" style={{ color: tier.ink }} aria-hidden />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className={cn("font-semibold", dark ? "text-white" : "text-zinc-950")}>{b.name}</p>
                          {tier.label ? (
                            <span className={cn("text-[10px] font-semibold uppercase tracking-[0.16em]", dark ? "text-white/40" : "text-zinc-400")}>
                              {tier.label}
                            </span>
                          ) : null}
                        </div>
                        <p className={cn("mt-0.5 truncate text-sm", dark ? "text-white/50" : "text-zinc-500")}>
                          {b.description || b.includes.slice(0, 2).join(" · ")}
                        </p>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className={cn("text-lg font-semibold", dark ? "text-white" : "text-zinc-950")}>
                          {b.sold_out ? "Sold out" : formatPrice(b.price_cents, currency)}
                        </p>
                        {!b.sold_out && b.remaining != null && b.remaining <= 5 ? (
                          <p className="text-[11px] font-medium text-amber-400">{b.remaining} left</p>
                        ) : null}
                      </div>
                      <ArrowRight
                        className={cn("h-4 w-4 shrink-0 transition-transform group-hover:translate-x-1", dark ? "text-white/40" : "text-zinc-400")}
                        aria-hidden
                      />
                    </CtaLink>
                  );
                })}
          </div>
        </div>
      </CommerceShell>
    );
  }

  // Default: "tier_showcase" — metallic tier cards.
  return (
    <CommerceShell p={p} defaultBg="#fafaf9" className={className} wide>
      <SectionIntro p={p} accent={accent} dark={false} icon={Store} defaultEyebrow="Exhibitors" defaultTitle="Book your booth" />
      {stats.length ? (
        <div className="-mt-4 mb-12 flex flex-wrap justify-center gap-3">
          {stats.map((s, i) => (
            <span key={i} className="inline-flex items-baseline gap-1.5 rounded-full bg-white px-4 py-2 text-sm ring-1 ring-zinc-200">
              <span className="font-semibold text-zinc-950">{txt(s.value)}</span>
              <span className="text-zinc-500">{txt(s.label)}</span>
            </span>
          ))}
        </div>
      ) : null}
      {useSamples ? <SampleNotice kind="booths" dark={false} /> : null}
      {loading ? (
        <SkeletonCards dark={false} />
      ) : (
        <div className={cn("grid items-stretch gap-6", gridColsFor(packages.length, stack, previewLayout))}>
          {packages.map((b, i) => {
            const tier = tierStyle(b.tier, accent);
            const isFeatured = i === featured;
            return (
              <div
                key={b.id || i}
                className={cn(
                  "relative flex flex-col overflow-hidden rounded-[28px] bg-white transition-all duration-300",
                  isFeatured
                    ? "shadow-[0_30px_70px_-25px_rgba(0,0,0,0.35)] ring-1 ring-zinc-900/10"
                    : "shadow-[0_1px_3px_rgba(0,0,0,0.05)] ring-1 ring-zinc-200",
                  isPublic && "hover:-translate-y-1 hover:shadow-[0_30px_70px_-25px_rgba(0,0,0,0.3)]",
                )}
              >
                {/* Metallic tier plate */}
                <div className="relative h-28 overflow-hidden" style={{ background: tier.gradient }}>
                  <div
                    aria-hidden
                    className="absolute inset-0 opacity-40 mix-blend-overlay"
                    style={{ background: "repeating-linear-gradient(115deg, rgba(255,255,255,0.5) 0 2px, transparent 2px 9px)" }}
                  />
                  <div className="relative flex h-full items-start justify-between p-6">
                    <span className="text-[11px] font-bold uppercase tracking-[0.28em]" style={{ color: tier.ink }}>
                      {tier.label || "Booth"}
                    </span>
                    {isFeatured && highlightLabel ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-black/80 px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.12em] text-white">
                        <Sparkles className="h-3 w-3" aria-hidden /> {highlightLabel}
                      </span>
                    ) : null}
                  </div>
                  <Store className="absolute -bottom-4 right-4 h-20 w-20 opacity-15" style={{ color: tier.ink }} aria-hidden />
                </div>

                <div className="flex flex-1 flex-col p-7">
                  <h4 className="text-xl font-semibold tracking-tight text-zinc-950">{b.name}</h4>
                  {b.description ? <p className="mt-1.5 text-sm leading-relaxed text-zinc-500">{b.description}</p> : null}
                  <div className="mt-5 flex items-baseline gap-2">
                    <PriceTag cents={b.price_cents} currency={currency} className="text-4xl font-semibold tracking-tight text-zinc-950" symbolClass="text-zinc-400" />
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {b.team_size ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-zinc-100 px-2.5 py-1 text-[11px] font-medium text-zinc-600">
                        <Users className="h-3 w-3" aria-hidden /> {b.team_size} staff passes
                      </span>
                    ) : null}
                    {!b.sold_out && b.remaining != null && b.remaining <= 10 ? (
                      <span className="inline-flex items-center rounded-full bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-700 ring-1 ring-amber-200">
                        {b.remaining === 1 ? "Last one" : `${b.remaining} left`}
                      </span>
                    ) : null}
                  </div>
                  {b.includes.length ? (
                    <ul className="mt-6 space-y-2.5 border-t border-zinc-100 pt-6">
                      {b.includes.map((inc, j) => (
                        <li key={j} className="flex items-start gap-2.5 text-sm text-zinc-600">
                          <Check className="mt-0.5 h-4 w-4 shrink-0" style={{ color: tier.chip }} strokeWidth={2.5} aria-hidden />
                          {inc}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  <CtaLink
                    href={hrefFor(b.id)}
                    isPublic={isPublic}
                    disabled={b.sold_out}
                    className={cn(
                      "mt-8 flex h-12 items-center justify-center gap-2 rounded-2xl text-sm font-semibold transition-all",
                      isFeatured ? "bg-zinc-950 text-white hover:bg-zinc-800" : "bg-zinc-100 text-zinc-900 hover:bg-zinc-200",
                    )}
                  >
                    {b.sold_out ? (
                      <>
                        <Lock className="h-3.5 w-3.5" aria-hidden /> Sold out
                      </>
                    ) : (
                      <>
                        {ctaLabel} <ArrowRight className="h-4 w-4" aria-hidden />
                      </>
                    )}
                  </CtaLink>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </CommerceShell>
  );
}
