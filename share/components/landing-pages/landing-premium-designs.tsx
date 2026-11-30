// @ts-nocheck
/**
 * Premium landing designs: Aurora / Editorial / Bento heroes, Ribbon / Ticket
 * event-detail cards, and the Footer block.
 *
 * Layout decisions follow `previewLayout` (not Tailwind breakpoints) so the editor
 * canvas matches the device frame it is showing.
 */
import { useEffect, useState, type CSSProperties, type MouseEvent, type ReactNode } from "react";
import {
  ArrowRight,
  ArrowUp,
  ArrowUpRight,
  CalendarDays,
  Clock,
  Facebook,
  Github,
  Globe,
  Instagram,
  Linkedin,
  MapPin,
  Twitter,
  Youtube,
} from "lucide-react";

import { cn } from "@/lib/utils";
import { openExternalUrlIfValid, safeHttpHref } from "@/lib/safeRedirect";
import { useLandingPreviewCtx } from "./landing-editor-section-preview";
import { formatPublicEventTime, LANDING_LOCALE } from "./landing-live-helpers";
import { resolveLayoutId } from "./block-catalog";
import { resolveNavLogoUrl } from "./landing-nav-logo";
import {
  contrastFill,
  hexRelativeLuminance,
  isHexColor,
  mixHex,
  normalizeHex,
  readableForeground,
} from "./landing-section-surface";
import {
  resolveBodyTypography,
  resolveTitleTypography,
  withTypographySize,
  type ResolvedTypography,
} from "./landing-section-typography";
import { LandingCopyInline } from "./landing-rich-text";
import { heroMinHeightClass } from "./landing-hero-height";

function str(v: unknown): string {
  return v == null ? "" : String(v).trim();
}

/* ------------------------------------------------------------------ */
/* Event meta                                                          */
/* ------------------------------------------------------------------ */

export type EventMeta = {
  date: string;
  day: string;
  month: string;
  year: string;
  weekday: string;
  time: string;
  venue: string;
  city: string;
  startMs: number | null;
};

/** Parse `YYYY-MM-DD` as a local date so the day never shifts across time zones. */
function parseEventDate(raw: unknown): Date | null {
  const s = str(raw);
  if (!s) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  const d = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function resolveEventMeta(
  ev: Record<string, unknown> | null | undefined,
  p: Record<string, unknown> = {},
): EventMeta {
  const d = parseEventDate(ev?.start_date);
  const dateOverride = str(p.sessionDate);
  const locationOverride = str(p.sessionLocation);
  return {
    date:
      dateOverride ||
      (d ? d.toLocaleDateString(LANDING_LOCALE, { day: "numeric", month: "long", year: "numeric" }) : ""),
    day: d ? String(d.getDate()) : "",
    month: d ? d.toLocaleDateString(LANDING_LOCALE, { month: "short" }) : "",
    year: d ? String(d.getFullYear()) : "",
    weekday: d ? d.toLocaleDateString(LANDING_LOCALE, { weekday: "long" }) : "",
    time: str(p.sessionTime) || formatPublicEventTime(ev?.start_time),
    venue: locationOverride || str(ev?.venue_name),
    city: [ev?.city, ev?.country].map(str).filter(Boolean).join(", "),
    startMs: d ? d.getTime() : null,
  };
}

/** Days until the event; computed after mount so server and client markup agree. */
function useDaysToGo(startMs: number | null): number | null {
  const [days, setDays] = useState<number | null>(null);
  useEffect(() => {
    if (startMs == null) {
      setDays(null);
      return;
    }
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    setDays(Math.round((startMs - today.getTime()) / 86_400_000));
  }, [startMs]);
  return days;
}

/** On the published page empty facts are hidden; in the editor they show a hint. */
function useIsPublic(): boolean {
  const { live } = useLandingPreviewCtx();
  return Boolean(live?.isPublic);
}

/* ------------------------------------------------------------------ */
/* Hero designs                                                        */
/* ------------------------------------------------------------------ */

export type PremiumHeroCopy = {
  headline: string;
  sub: string;
  badge: string | null;
  primaryCta: string;
  secondaryCta: string;
  onPrimary?: (e: MouseEvent) => void;
  onSecondary?: (e: MouseEvent) => void;
  primaryBtnColor: string;
  titleTypo: ResolvedTypography;
  bodyTypo: ResolvedTypography;
  sideUrl: string;
  bgUrl: string;
  variant: string;
  overlay: number;
  baseHex: string;
  gradient: [string, string, string];
  isDark: boolean;
  pullUnderNav: boolean;
  navFixed: boolean;
};

export const PREMIUM_HERO_LAYOUTS = new Set(["aurora_spotlight", "editorial_split", "bento_showcase"]);

function Pressable({
  label,
  onClick,
  className,
  style,
  children,
}: {
  label: string;
  onClick?: (e: MouseEvent) => void;
  className: string;
  style?: CSSProperties;
  children?: ReactNode;
}) {
  const body = (
    <>
      {label}
      {children}
    </>
  );
  return onClick ? (
    <button type="button" onClick={onClick} className={className} style={style}>
      {body}
    </button>
  ) : (
    <span className={className} style={style}>
      {body}
    </span>
  );
}

function HeroBackdrop({ copy }: { copy: PremiumHeroCopy }) {
  if (copy.variant === "image" && copy.bgUrl) {
    return (
      <>
        <div className="absolute inset-0 bg-cover bg-center" style={{ backgroundImage: `url(${copy.bgUrl})` }} />
        <div className="absolute inset-0 bg-zinc-950" style={{ opacity: copy.overlay / 100 }} />
      </>
    );
  }
  if (copy.variant === "gradient") {
    const [a, b, c] = copy.gradient;
    return <div className="absolute inset-0" style={{ backgroundImage: `linear-gradient(135deg, ${a}, ${b}, ${c})` }} />;
  }
  return <div className="absolute inset-0" style={{ backgroundColor: copy.baseHex }} />;
}

function heroTitle(copy: PremiumHeroCopy, sizeClass: string, extra = "") {
  return withTypographySize(copy.titleTypo, cn("font-semibold text-balance", sizeClass, extra), copy.titleTypo.style);
}

function heroBody(copy: PremiumHeroCopy, extra = "") {
  return withTypographySize(
    copy.bodyTypo,
    cn("text-pretty break-words line-clamp-4", extra),
    copy.bodyTypo.style,
  );
}

function navOffset(copy: PremiumHeroCopy, mobile: boolean) {
  if (!(copy.pullUnderNav || copy.navFixed)) return "";
  return mobile ? "pt-24" : "pt-32";
}

function titleSize(layout: string, desktop: string, tablet: string, mobile: string) {
  return layout === "mobile" ? mobile : layout === "tablet" ? tablet : desktop;
}

/** Dark, centered hero with drifting colour light and a glass fact bar. */
export function AuroraHero({ p, copy, accentHex, className }) {
  const { previewLayout, live } = useLandingPreviewCtx();
  const isPublic = useIsPublic();
  const meta = resolveEventMeta(live?.event, p);
  const mobile = previewLayout === "mobile";
  const accent = normalizeHex(accentHex, "#6366f1");
  const glowB = copy.variant === "gradient" ? copy.gradient[1] : "#7c3aed";
  const customTitleColor = Boolean(copy.titleTypo.style?.color);
  const facts = [
    { Icon: CalendarDays, label: "Date", value: meta.date, hint: "Event date" },
    { Icon: MapPin, label: "Venue", value: meta.venue, hint: "Venue name" },
    { Icon: Globe, label: "City", value: meta.city, hint: "City, country" },
  ].filter((f) => f.value || !isPublic);

  return (
    <section
      className={cn(
        "relative isolate flex w-full flex-col items-center overflow-hidden text-white",
        heroMinHeightClass(p),
        copy.pullUnderNav && !copy.navFixed && "-mt-14",
        className,
      )}
    >
      <HeroBackdrop copy={copy} />
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden>
        <div
          className="lp-aurora-blob absolute -left-[10%] top-[-25%] h-[70%] w-[55%] rounded-full opacity-70 mix-blend-screen blur-[90px]"
          style={{ background: accent }}
        />
        <div
          className="lp-aurora-blob absolute right-[-10%] top-[-10%] h-[65%] w-[50%] rounded-full opacity-60 mix-blend-screen blur-[100px] [animation-delay:-6s]"
          style={{ background: glowB }}
        />
        <div
          className="lp-aurora-blob absolute bottom-[-35%] left-1/3 h-[60%] w-[45%] rounded-full bg-cyan-400 opacity-25 mix-blend-screen blur-[110px] [animation-delay:-12s]"
        />
        <div
          className="absolute inset-0 opacity-40 [mask-image:radial-gradient(ellipse_at_center,black_15%,transparent_70%)]"
          style={{
            backgroundImage:
              "linear-gradient(rgba(255,255,255,0.07) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.07) 1px, transparent 1px)",
            backgroundSize: "64px 64px",
          }}
        />
        <div className="absolute inset-x-0 bottom-0 h-40 bg-gradient-to-t from-black/50 to-transparent" />
      </div>

      <div
        className={cn(
          "relative z-[1] flex w-full max-w-5xl flex-1 flex-col items-center justify-center text-center",
          mobile ? "px-5 py-16" : "px-10 py-24",
          navOffset(copy, mobile),
        )}
      >
        {copy.badge ? (
          <span className="mb-7 inline-flex items-center gap-2.5 rounded-full border border-white/15 bg-white/[0.06] py-1.5 pl-2 pr-4 text-[12px] font-medium text-white/85 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] backdrop-blur-md">
            <span className="relative flex h-2 w-2" aria-hidden>
              <span className="absolute inline-flex h-full w-full rounded-full opacity-70 motion-safe:animate-ping" style={{ background: accent }} />
              <span className="relative inline-flex h-2 w-2 rounded-full" style={{ background: accent }} />
            </span>
            <LandingCopyInline value={copy.badge} />
          </span>
        ) : null}

        {copy.headline ? (
          <h1
            {...heroTitle(
              copy,
              titleSize(previewLayout, "text-[4.5rem] leading-[0.98]", "text-[3.25rem] leading-[1.02]", "text-[2.4rem] leading-[1.05]"),
              cn(
                "max-w-4xl tracking-[-0.04em]",
                !customTitleColor && "bg-gradient-to-b from-white via-white to-white/55 bg-clip-text text-transparent",
              ),
            )}
          >
            <LandingCopyInline value={copy.headline} />
          </h1>
        ) : null}

        {copy.sub ? (
          <p
            {...heroBody(
              copy,
              cn("mt-6 max-w-2xl leading-[1.7]", mobile ? "text-[15px]" : "text-lg", !copy.bodyTypo.style?.color && "text-white/65"),
            )}
          >
            <LandingCopyInline value={copy.sub} />
          </p>
        ) : null}

        {copy.primaryCta || copy.secondaryCta ? (
          <div className={cn("mt-10 flex flex-wrap justify-center gap-3", mobile && "w-full flex-col")}>
            {copy.primaryCta ? (
              <Pressable
                label={copy.primaryCta}
                onClick={copy.onPrimary}
                className="group inline-flex h-12 items-center justify-center gap-2 rounded-full px-7 text-[15px] font-semibold shadow-[inset_0_1px_0_rgba(255,255,255,0.25),0_10px_30px_-10px_rgba(0,0,0,0.6)] transition-all duration-200 hover:brightness-110 motion-safe:hover:-translate-y-0.5"
                style={{ ...contrastFill(copy.primaryBtnColor), boxShadow: `0 12px 36px -12px ${copy.primaryBtnColor}` }}
              >
                <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" aria-hidden />
              </Pressable>
            ) : null}
            {copy.secondaryCta ? (
              <Pressable
                label={copy.secondaryCta}
                onClick={copy.onSecondary}
                className="inline-flex h-12 items-center justify-center rounded-full border border-white/15 bg-white/[0.06] px-7 text-[15px] font-medium text-white backdrop-blur-md transition-colors hover:bg-white/[0.12]"
              />
            ) : null}
          </div>
        ) : null}

        {facts.length ? (
          <div
            className={cn(
              "mt-16 w-full max-w-3xl overflow-hidden rounded-2xl border border-white/10 bg-white/[0.04] text-left shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] backdrop-blur-xl",
              mobile ? "divide-y divide-white/10" : "grid divide-x divide-white/10",
            )}
            style={mobile ? undefined : { gridTemplateColumns: `repeat(${facts.length}, minmax(0, 1fr))` }}
          >
            {facts.map(({ Icon, label, value, hint }) => (
              <div key={label} className="flex items-center gap-3 px-5 py-4">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/[0.08] ring-1 ring-white/10">
                  <Icon className="h-4 w-4 text-white/80" aria-hidden />
                </span>
                <span className="min-w-0">
                  <span className="block text-[10.5px] font-semibold uppercase tracking-[0.18em] text-white/45">{label}</span>
                  <span className={cn("block truncate text-sm font-medium", value ? "text-white" : "italic text-white/35")}>
                    {value || hint}
                  </span>
                </span>
              </div>
            ))}
          </div>
        ) : null}
      </div>
    </section>
  );
}

/** Light magazine-style split: oversized type, framed photo, floating date card. */
export function EditorialHero({ p, copy, accentHex, className }) {
  const { previewLayout, live } = useLandingPreviewCtx();
  const isPublic = useIsPublic();
  const meta = resolveEventMeta(live?.event, p);
  const mobile = previewLayout === "mobile";
  const stacked = previewLayout !== "desktop";
  const accent = normalizeHex(accentHex, "#ea580c");
  const dark = copy.isDark;
  const ink = dark ? "text-white" : "text-zinc-950";
  const muted = dark ? "text-white/65" : "text-zinc-600";
  const hair = dark ? "border-white/15" : "border-zinc-900/10";
  const eyebrow = [copy.badge, meta.date].filter(Boolean);
  const facts = [
    { label: "When", value: [meta.weekday, meta.time].filter(Boolean).join(" · ") || meta.date },
    { label: "Where", value: meta.venue },
    { label: "City", value: meta.city },
  ].filter((f) => f.value || !isPublic);

  return (
    <section
      className={cn(
        "relative isolate w-full overflow-hidden",
        heroMinHeightClass(p),
        copy.pullUnderNav && !copy.navFixed && "-mt-14",
        className,
      )}
    >
      <HeroBackdrop copy={copy} />
      {!dark ? (
        <div
          className="pointer-events-none absolute -right-40 -top-40 h-[520px] w-[520px] rounded-full opacity-[0.12] blur-3xl"
          style={{ background: accent }}
          aria-hidden
        />
      ) : null}

      <div
        className={cn(
          "relative z-[1] mx-auto grid w-full max-w-6xl items-center",
          stacked ? "grid-cols-1 gap-14" : "grid-cols-[1.05fr_0.95fr] gap-16",
          mobile ? "px-5 py-14" : "px-10 py-20",
          navOffset(copy, mobile),
        )}
      >
        <div className="min-w-0">
          {eyebrow.length ? (
            <div className="mb-7 flex items-center gap-3">
              <span className="h-px w-10" style={{ background: accent }} aria-hidden />
              <span className={cn("text-[11.5px] font-semibold uppercase tracking-[0.22em]", muted)}>
                {copy.badge ? <LandingCopyInline value={copy.badge} /> : null}
                {copy.badge && meta.date ? <span className="mx-2 opacity-50">/</span> : null}
                {meta.date}
              </span>
            </div>
          ) : null}

          {copy.headline ? (
            <h1
              {...heroTitle(
                copy,
                titleSize(previewLayout, "text-[4.25rem] leading-[0.98]", "text-[3.25rem] leading-[1.02]", "text-[2.5rem] leading-[1.04]"),
                cn("tracking-[-0.045em]", !copy.titleTypo.style?.color && ink),
              )}
            >
              <LandingCopyInline value={copy.headline} />
            </h1>
          ) : null}

          {copy.sub ? (
            <p {...heroBody(copy, cn("mt-6 max-w-xl text-[17px] leading-[1.7]", !copy.bodyTypo.style?.color && muted))}>
              <LandingCopyInline value={copy.sub} />
            </p>
          ) : null}

          {copy.primaryCta || copy.secondaryCta ? (
            <div className="mt-9 flex flex-wrap items-center gap-x-6 gap-y-3">
              {copy.primaryCta ? (
                <Pressable
                  label={copy.primaryCta}
                  onClick={copy.onPrimary}
                  className="group inline-flex h-12 items-center gap-2 rounded-full pl-6 pr-2 text-[15px] font-semibold shadow-[0_12px_30px_-14px_rgba(0,0,0,0.5)] transition-all hover:brightness-110 motion-safe:hover:-translate-y-0.5"
                  style={contrastFill(copy.primaryBtnColor)}
                >
                  <span className="flex h-8 w-8 items-center justify-center rounded-full bg-black/15 transition-transform group-hover:translate-x-0.5" aria-hidden>
                    <ArrowRight className="h-4 w-4" />
                  </span>
                </Pressable>
              ) : null}
              {copy.secondaryCta ? (
                <Pressable
                  label={copy.secondaryCta}
                  onClick={copy.onSecondary}
                  className={cn(
                    "inline-flex items-center gap-1.5 text-[15px] font-semibold underline decoration-2 underline-offset-[6px] transition-colors",
                    dark ? "text-white decoration-white/30 hover:decoration-white" : "text-zinc-900 decoration-zinc-900/20 hover:decoration-zinc-900",
                  )}
                >
                  <ArrowUpRight className="h-4 w-4" aria-hidden />
                </Pressable>
              ) : null}
            </div>
          ) : null}

          {facts.length ? (
            <dl
              className={cn("mt-12 grid gap-6 border-t pt-6", hair, mobile ? "grid-cols-1" : "")}
              style={mobile ? undefined : { gridTemplateColumns: `repeat(${facts.length}, minmax(0, 1fr))` }}
            >
              {facts.map((f) => (
                <div key={f.label} className="min-w-0">
                  <dt className={cn("text-[10.5px] font-semibold uppercase tracking-[0.2em]", dark ? "text-white/45" : "text-zinc-400")}>
                    {f.label}
                  </dt>
                  <dd className={cn("mt-1.5 text-[15px] font-medium leading-snug", f.value ? ink : "italic text-zinc-400")}>
                    {f.value || "From event details"}
                  </dd>
                </div>
              ))}
            </dl>
          ) : null}
        </div>

        <div className={cn("relative", stacked ? "mx-auto w-full max-w-lg" : "")}>
          <div
            className="absolute -bottom-5 -right-5 h-[85%] w-[85%] rounded-[32px]"
            style={{ background: `${accent}22` }}
            aria-hidden
          />
          <div className="relative aspect-[4/5] overflow-hidden rounded-[28px] bg-zinc-200 shadow-[0_2px_6px_rgba(0,0,0,0.06),0_40px_80px_-30px_rgba(0,0,0,0.45)] ring-1 ring-black/5">
            {copy.sideUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={copy.sideUrl} alt="" className="h-full w-full object-cover" />
            ) : (
              <div
                className="flex h-full items-center justify-center text-xs text-zinc-400"
                style={{ background: `linear-gradient(135deg, ${accent}33, ${accent}0d)` }}
              >
                {isPublic ? null : "Hero image"}
              </div>
            )}
            <div className="absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-black/30 to-transparent" aria-hidden />
          </div>

          {meta.day ? (
            <div
              className={cn(
                "absolute rounded-2xl bg-white px-5 py-4 text-center text-zinc-900 shadow-[0_24px_48px_-16px_rgba(0,0,0,0.35)] ring-1 ring-black/5",
                mobile ? "-bottom-6 left-4" : "-left-8 bottom-10",
              )}
            >
              <p className="text-[11px] font-bold uppercase tracking-[0.2em]" style={{ color: accent }}>
                {meta.month}
              </p>
              <p className="text-[2.6rem] font-semibold leading-none tracking-[-0.04em] tabular-nums">{meta.day}</p>
              <p className="mt-1 text-[11px] font-medium text-zinc-500">{meta.year}</p>
            </div>
          ) : null}

          {meta.city ? (
            <span className="absolute right-4 top-4 inline-flex items-center gap-1.5 rounded-full bg-white/85 px-3 py-1.5 text-xs font-semibold text-zinc-800 shadow-sm backdrop-blur">
              <MapPin className="h-3.5 w-3.5" style={{ color: accent }} aria-hidden />
              {meta.city}
            </span>
          ) : null}
        </div>
      </div>
    </section>
  );
}

/** Headline over a bento grid of photo, date, countdown and venue tiles. */
export function BentoHero({ p, copy, accentHex, className }) {
  const { previewLayout, live } = useLandingPreviewCtx();
  const isPublic = useIsPublic();
  const meta = resolveEventMeta(live?.event, p);
  const daysToGo = useDaysToGo(meta.startMs);
  const mobile = previewLayout === "mobile";
  const tablet = previewLayout === "tablet";
  const accent = normalizeHex(copy.primaryBtnColor || accentHex, "#4f46e5");
  const dark = copy.isDark;
  const ink = dark ? "text-white" : "text-zinc-950";
  const muted = dark ? "text-white/65" : "text-zinc-600";
  const tile = dark
    ? "border border-white/10 bg-white/[0.05] text-white"
    : "border border-zinc-200/70 bg-white text-zinc-900 shadow-[0_1px_2px_rgba(16,24,40,0.04)]";
  const mapsHref =
    isPublic && (meta.venue || meta.city)
      ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([meta.venue, meta.city].filter(Boolean).join(", "))}`
      : "";
  const countdown =
    daysToGo == null ? null : daysToGo > 1 ? { n: String(daysToGo), l: "days to go" } : daysToGo === 1 ? { n: "1", l: "day to go" } : daysToGo === 0 ? { n: "Today", l: "doors open" } : null;

  const grid = mobile
    ? "grid-cols-2"
    : tablet
      ? "grid-cols-2"
      : "grid-cols-4 grid-rows-[repeat(2,minmax(160px,1fr))]";

  return (
    <section
      className={cn(
        "relative isolate flex w-full flex-col justify-center overflow-hidden",
        heroMinHeightClass(p),
        copy.pullUnderNav && !copy.navFixed && "-mt-14",
        className,
      )}
    >
      <HeroBackdrop copy={copy} />
      <div
        className={cn(
          "relative z-[1] mx-auto w-full max-w-6xl",
          mobile ? "px-5 py-14" : "px-10 py-20",
          navOffset(copy, mobile),
        )}
      >
        <div className={cn("grid items-end gap-8", previewLayout === "desktop" ? "grid-cols-[1.2fr_0.8fr] gap-14" : "grid-cols-1")}>
          <div className="min-w-0">
            {copy.badge ? (
              <span
                className={cn(
                  "mb-6 inline-flex items-center gap-2 rounded-full px-3 py-1 text-[11.5px] font-semibold",
                  dark ? "bg-white/10 text-white/85 ring-1 ring-white/15" : "bg-white text-zinc-700 shadow-sm ring-1 ring-zinc-200",
                )}
              >
                <span className="h-1.5 w-1.5 rounded-full" style={{ background: accent }} aria-hidden />
                <LandingCopyInline value={copy.badge} />
              </span>
            ) : null}
            {copy.headline ? (
              <h1
                {...heroTitle(
                  copy,
                  titleSize(previewLayout, "text-[4rem] leading-[1]", "text-[3rem] leading-[1.04]", "text-[2.35rem] leading-[1.06]"),
                  cn("tracking-[-0.04em]", !copy.titleTypo.style?.color && ink),
                )}
              >
                <LandingCopyInline value={copy.headline} />
              </h1>
            ) : null}
          </div>
          <div className="min-w-0">
            {copy.sub ? (
              <p {...heroBody(copy, cn("text-base leading-[1.7]", !copy.bodyTypo.style?.color && muted))}>
                <LandingCopyInline value={copy.sub} />
              </p>
            ) : null}
            {copy.primaryCta || copy.secondaryCta ? (
              <div className="mt-6 flex flex-wrap gap-3">
                {copy.primaryCta ? (
                  <Pressable
                    label={copy.primaryCta}
                    onClick={copy.onPrimary}
                    className="inline-flex h-11 items-center gap-2 rounded-xl px-5 text-sm font-semibold shadow-[inset_0_1px_0_rgba(255,255,255,0.2),0_10px_24px_-12px_rgba(0,0,0,0.5)] transition-all hover:brightness-110 motion-safe:hover:-translate-y-0.5"
                    style={contrastFill(copy.primaryBtnColor)}
                  >
                    <ArrowRight className="h-4 w-4" aria-hidden />
                  </Pressable>
                ) : null}
                {copy.secondaryCta ? (
                  <Pressable
                    label={copy.secondaryCta}
                    onClick={copy.onSecondary}
                    className={cn(
                      "inline-flex h-11 items-center rounded-xl px-5 text-sm font-semibold transition-colors",
                      dark ? "bg-white/10 text-white ring-1 ring-white/15 hover:bg-white/15" : "bg-white text-zinc-900 ring-1 ring-zinc-200 hover:bg-zinc-50",
                    )}
                  />
                ) : null}
              </div>
            ) : null}
          </div>
        </div>

        <div className={cn("mt-12 grid gap-4", grid)}>
          <div
            className={cn(
              "relative overflow-hidden rounded-3xl bg-zinc-200",
              mobile || tablet ? "col-span-2 aspect-[16/10]" : "col-span-2 row-span-2",
            )}
          >
            {copy.sideUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={copy.sideUrl} alt="" className="absolute inset-0 h-full w-full object-cover transition-transform duration-700 motion-safe:hover:scale-[1.03]" />
            ) : (
              <div
                className="flex h-full items-center justify-center text-xs text-zinc-400"
                style={{ background: `linear-gradient(135deg, ${accent}33, ${accent}0d)` }}
              >
                {isPublic ? null : "Hero image"}
              </div>
            )}
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/45 via-transparent to-transparent" aria-hidden />
          </div>

          <div className="flex flex-col justify-between rounded-3xl p-6" style={contrastFill(accent)}>
            <div className="flex items-center justify-between">
              <span className="text-[10.5px] font-semibold uppercase tracking-[0.2em] opacity-75">Save the date</span>
              <CalendarDays className="h-4 w-4 opacity-75" aria-hidden />
            </div>
            {meta.day ? (
              <div className="mt-6">
                <p className="text-[3.25rem] font-semibold leading-none tracking-[-0.05em] tabular-nums">{meta.day}</p>
                <p className="mt-1 text-sm font-medium opacity-85">
                  {meta.month} {meta.year}
                  {meta.time ? ` · ${meta.time}` : ""}
                </p>
              </div>
            ) : (
              <p className="mt-6 text-sm font-medium italic opacity-70">{isPublic ? "To be announced" : "Event date"}</p>
            )}
          </div>

          <div className="flex flex-col justify-between rounded-3xl bg-zinc-950 p-6 text-white ring-1 ring-white/10">
            <div className="flex items-center justify-between">
              <span className="text-[10.5px] font-semibold uppercase tracking-[0.2em] text-white/50">Countdown</span>
              <Clock className="h-4 w-4 text-white/50" aria-hidden />
            </div>
            <div className="mt-6">
              <p className="text-[3.25rem] font-semibold leading-none tracking-[-0.05em] tabular-nums">
                {countdown ? countdown.n : "—"}
              </p>
              <p className="mt-1 text-sm font-medium text-white/60">{countdown ? countdown.l : meta.weekday || "Mark your calendar"}</p>
            </div>
          </div>

          <div className={cn("flex items-center justify-between gap-4 rounded-3xl p-6", tile, "col-span-2")}>
            <div className="flex min-w-0 items-center gap-4">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl" style={{ background: `${accent}1a`, color: accent }}>
                <MapPin className="h-5 w-5" aria-hidden />
              </span>
              <div className="min-w-0">
                <p className={cn("truncate text-base font-semibold", !meta.venue && "italic opacity-50")}>
                  {meta.venue || (isPublic ? "Venue to be announced" : "Venue name")}
                </p>
                <p className={cn("truncate text-sm", dark ? "text-white/60" : "text-zinc-500")}>{meta.city || (isPublic ? "" : "City, country")}</p>
              </div>
            </div>
            {mapsHref ? (
              <a
                href={mapsHref}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Open in Maps"
                className={cn(
                  "flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-colors",
                  dark ? "bg-white/10 hover:bg-white/20" : "bg-zinc-100 hover:bg-zinc-200",
                )}
              >
                <ArrowUpRight className="h-4 w-4" />
              </a>
            ) : null}
          </div>
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Event detail cards                                                  */
/* ------------------------------------------------------------------ */

type DetailRow = {
  label: string;
  primary: string;
  secondary: string;
  Icon: any;
  placeholder: boolean;
};

/** One elevated bar with dividers — reads like a boarding-pass summary. */
export function DetailsRibbon({
  rows,
  accent,
  previewLayout,
  valueTypo,
  bodyTypo,
}: {
  rows: DetailRow[];
  accent: string;
  previewLayout: string;
  valueTypo: { className: string; style?: CSSProperties };
  bodyTypo: ResolvedTypography;
}) {
  const stacked = previewLayout === "mobile";
  return (
    <div
      className={cn(
        "overflow-hidden rounded-3xl border border-zinc-200/70 bg-white shadow-[0_1px_2px_rgba(16,24,40,0.04),0_24px_48px_-24px_rgba(16,24,40,0.18)]",
        stacked ? "divide-y divide-zinc-100" : "grid divide-x divide-zinc-100",
      )}
      style={stacked ? undefined : { gridTemplateColumns: `repeat(${rows.length}, minmax(0, 1fr))` }}
    >
      {rows.map(({ label, primary, secondary, Icon, placeholder }, i) => (
        <div key={`${label}-${i}`} className="group/rib relative flex items-start gap-4 px-6 py-6 transition-colors hover:bg-zinc-50/70 sm:px-7">
          <span
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full"
            style={{ background: `${accent}14`, color: accent }}
          >
            <Icon className="h-[18px] w-[18px]" strokeWidth={2} aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[10.5px] font-semibold uppercase tracking-[0.18em] text-zinc-400">{label}</p>
            {placeholder ? (
              <p className="mt-2 text-sm italic text-zinc-300">Auto-filled from event</p>
            ) : (
              <>
                {primary ? (
                  <p
                    className={cn("mt-1.5 text-[17px] font-semibold leading-snug tracking-[-0.01em] text-zinc-900", valueTypo.className)}
                    style={valueTypo.style}
                  >
                    <LandingCopyInline value={primary} />
                  </p>
                ) : null}
                {secondary ? (
                  <p className={cn("mt-0.5 text-sm text-zinc-500", bodyTypo.sizeClassName)} style={bodyTypo.style}>
                    <LandingCopyInline value={secondary} />
                  </p>
                ) : null}
              </>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

/** Ticket stubs: icon stub, perforation with notches, details. */
export function DetailsTickets({
  rows,
  accent,
  previewLayout,
  notchColor,
  valueTypo,
  bodyTypo,
}: {
  rows: DetailRow[];
  accent: string;
  previewLayout: string;
  notchColor: string;
  valueTypo: { className: string; style?: CSSProperties };
  bodyTypo: ResolvedTypography;
}) {
  const cols = previewLayout === "desktop" ? Math.min(rows.length, 3) : previewLayout === "tablet" ? 2 : 1;
  return (
    <div className="grid gap-5" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
      {rows.map(({ label, primary, secondary, Icon, placeholder }, i) => (
        <div
          key={`${label}-${i}`}
          className="relative flex overflow-hidden rounded-2xl bg-white shadow-[0_1px_2px_rgba(16,24,40,0.05),0_12px_32px_-16px_rgba(16,24,40,0.2)] ring-1 ring-zinc-200/70 transition-transform duration-300 motion-safe:hover:-translate-y-1"
        >
          <div className="flex w-20 shrink-0 items-center justify-center" style={contrastFill(accent)}>
            <Icon className="h-6 w-6" strokeWidth={1.75} aria-hidden />
          </div>
          <div className="relative w-0 border-l-2 border-dashed border-zinc-200" aria-hidden>
            <span className="absolute -left-[9px] -top-2 h-4 w-4 rounded-full" style={{ background: notchColor }} />
            <span className="absolute -bottom-2 -left-[9px] h-4 w-4 rounded-full" style={{ background: notchColor }} />
          </div>
          <div className="min-w-0 flex-1 px-5 py-5">
            <p className="text-[10.5px] font-semibold uppercase tracking-[0.18em]" style={{ color: accent }}>
              {label}
            </p>
            {placeholder ? (
              <p className="mt-2 text-sm italic text-zinc-300">Auto-filled from event</p>
            ) : (
              <>
                {primary ? (
                  <p
                    className={cn("mt-1.5 text-base font-semibold leading-snug tracking-[-0.01em] text-zinc-900", valueTypo.className)}
                    style={valueTypo.style}
                  >
                    <LandingCopyInline value={primary} />
                  </p>
                ) : null}
                {secondary ? (
                  <p className={cn("mt-0.5 text-[13px] text-zinc-500", bodyTypo.sizeClassName)} style={bodyTypo.style}>
                    <LandingCopyInline value={secondary} />
                  </p>
                ) : null}
              </>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Footer                                                              */
/* ------------------------------------------------------------------ */

const SOCIAL_ICONS: Record<string, any> = {
  linkedin: Linkedin,
  x: Twitter,
  twitter: Twitter,
  instagram: Instagram,
  facebook: Facebook,
  youtube: Youtube,
  github: Github,
};

function socialIcon(platform: string) {
  return SOCIAL_ICONS[platform.toLowerCase()] ?? Globe;
}

export function SiteFooterPreview({
  p,
  accentHex = "#4f46e5",
  className,
}: {
  p: Record<string, unknown>;
  accentHex?: string;
  className?: string;
}) {
  const { previewLayout, scrollToAnchor, live } = useLandingPreviewCtx();
  const isPublic = useIsPublic();
  const layoutId = resolveLayoutId("site_footer", p);
  const ev = live?.event;
  const meta = resolveEventMeta(ev, {});
  const mobile = previewLayout === "mobile";
  const accent = normalizeHex(accentHex, "#4f46e5");

  const defaultBg = layoutId === "centered" ? "#ffffff" : "#09090b";
  const bg = isHexColor(str(p.backgroundColor)) ? str(p.backgroundColor) : defaultBg;
  const dark = hexRelativeLuminance(bg) < 0.4;
  const fg = dark ? "text-white" : "text-zinc-900";
  const muted = dark ? "text-white/55" : "text-zinc-500";
  const soft = dark ? "text-white/70 hover:text-white" : "text-zinc-600 hover:text-zinc-950";
  const hair = dark ? "border-white/10" : "border-zinc-200";

  const titleTypo = resolveTitleTypography(p);
  const bodyTypo = resolveBodyTypography(p);

  const companyLogoUrl = str(ev?.company_logo_url) || str(live?.workspaceLogoUrl);
  const logoUrl = resolveNavLogoUrl({ sectionLogoUrl: p.logo_url, companyLogoUrl, navVariant: dark ? "dark" : "light" });
  const brand = str(p.logoText) || str(ev?.name) || (isPublic ? "" : "Your brand");
  const tagline = str(p.tagline);
  const year = new Date().getFullYear();
  const copyright = str(p.copyright) || (brand ? `© ${year} ${brand}. All rights reserved.` : `© ${year}`);

  const links = (Array.isArray(p.links) ? p.links : [])
    .map((row) => (typeof row === "object" && row ? row : {}))
    .filter((row) => str(row.label));
  const socials = (Array.isArray(p.socialLinks) ? p.socialLinks : [])
    .map((row) => (typeof row === "object" && row ? row : {}))
    .filter((row) => str(row.platform) && (str(row.url) || !isPublic));

  const go = (e: MouseEvent, anchor: string, url: string) => {
    if (!live) return;
    e.preventDefault();
    if (url && openExternalUrlIfValid(url)) return;
    if (anchor) scrollToAnchor?.(anchor);
  };
  const backToTop = (e: MouseEvent) => {
    if (!isPublic) return;
    e.preventDefault();
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const logo = logoUrl ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={logoUrl} alt={brand || "Logo"} className="h-8 w-auto max-w-[180px] object-contain" />
  ) : brand ? (
    <span {...withTypographySize(titleTypo, cn("text-lg font-semibold tracking-[-0.02em]", !titleTypo.style?.color && fg), titleTypo.style)}>
      <LandingCopyInline value={brand} />
    </span>
  ) : null;

  const linkNodes = links.map((row, i) => (
    <button
      key={i}
      type="button"
      onClick={(e) => go(e, str(row.anchor_id), str(row.external_url))}
      className={cn("text-left text-sm font-medium transition-colors", soft)}
    >
      {str(row.label)}
    </button>
  ));

  const socialNodes = socials.length ? (
    <div className="flex flex-wrap items-center gap-2">
      {socials.map((row, i) => {
        const Icon = socialIcon(str(row.platform));
        const cls = cn(
          "flex h-9 w-9 items-center justify-center rounded-full transition-colors",
          dark ? "bg-white/[0.06] text-white/75 ring-1 ring-white/10 hover:bg-white/15 hover:text-white" : "bg-zinc-100 text-zinc-600 hover:bg-zinc-200 hover:text-zinc-900",
        );
        const href = safeHttpHref(withScheme(str(row.url)));
        return isPublic && href ? (
          <a key={i} href={href} target="_blank" rel="noopener noreferrer" aria-label={str(row.platform)} className={cls}>
            <Icon className="h-4 w-4" aria-hidden />
          </a>
        ) : (
          <span key={i} className={cls} aria-label={str(row.platform)}>
            <Icon className="h-4 w-4" aria-hidden />
          </span>
        );
      })}
    </div>
  ) : null;

  const taglineNode = tagline ? (
    <p {...withTypographySize(bodyTypo, cn("text-sm leading-relaxed", !bodyTypo.style?.color && muted), bodyTypo.style)}>
      <LandingCopyInline value={tagline} />
    </p>
  ) : null;

  const bottomBar = (
    <div className={cn("flex items-center gap-4 border-t pt-6 text-[13px]", hair, mobile ? "flex-col text-center" : "justify-between")}>
      <p className={muted}>
        <LandingCopyInline value={copyright} />
      </p>
      <button type="button" onClick={backToTop} className={cn("inline-flex items-center gap-1.5 font-medium transition-colors", soft)}>
        Back to top
        <ArrowUp className="h-3.5 w-3.5" aria-hidden />
      </button>
    </div>
  );

  const eventFacts = [
    { Icon: CalendarDays, value: [meta.date, meta.time].filter(Boolean).join(" · ") },
    { Icon: MapPin, value: [meta.venue, meta.city].filter(Boolean).join(", ") },
  ].filter((f) => f.value);

  const pad = mobile ? "px-5" : "px-10";

  if (layoutId === "centered") {
    return (
      <footer className={cn("w-full border-t", hair, fg, className)} style={{ backgroundColor: bg }}>
        <div className={cn("mx-auto flex max-w-4xl flex-col items-center gap-6 py-16 text-center", pad)}>
          {logo}
          {taglineNode ? <div className="max-w-md">{taglineNode}</div> : null}
          {linkNodes.length ? <nav className="flex flex-wrap justify-center gap-x-8 gap-y-3">{linkNodes}</nav> : null}
          {socialNodes}
          <div className="w-full">{bottomBar}</div>
        </div>
      </footer>
    );
  }

  if (layoutId === "cta_band") {
    const ctaTitle = str(p.ctaTitle);
    const ctaSubtitle = str(p.ctaSubtitle);
    const ctaLabel = str(p.ctaLabel);
    const deep = mixHex(accent, "#000000", 0.55);
    return (
      <footer className={cn("w-full", fg, className)} style={{ backgroundColor: bg }}>
        <div className={cn("mx-auto max-w-6xl pt-16", pad)}>
          {ctaTitle || ctaLabel ? (
            <div
              className={cn("relative isolate overflow-hidden rounded-[32px] text-white", mobile ? "px-6 py-12 text-center" : "px-14 py-16")}
              style={{ backgroundImage: `linear-gradient(135deg, ${accent}, ${deep})` }}
            >
              <div className="pointer-events-none absolute -right-24 -top-24 h-80 w-80 rounded-full bg-white/20 blur-3xl" aria-hidden />
              <div
                className="pointer-events-none absolute inset-0 opacity-30 [mask-image:linear-gradient(to_left,black,transparent_70%)]"
                style={{
                  backgroundImage:
                    "linear-gradient(rgba(255,255,255,0.12) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.12) 1px, transparent 1px)",
                  backgroundSize: "40px 40px",
                }}
                aria-hidden
              />
              <div className={cn("relative flex gap-8", mobile ? "flex-col items-center" : "items-end justify-between")}>
                <div className="max-w-2xl">
                  {meta.date ? (
                    <p className="mb-4 text-[11.5px] font-semibold uppercase tracking-[0.22em] text-white/70">
                      {[meta.date, meta.city].filter(Boolean).join("  ·  ")}
                    </p>
                  ) : null}
                  {ctaTitle ? (
                    <h2
                      {...withTypographySize(
                        titleTypo,
                        cn("text-balance font-semibold tracking-[-0.035em]", mobile ? "text-[2rem] leading-[1.08]" : "text-[3rem] leading-[1.02]"),
                        titleTypo.style,
                      )}
                    >
                      <LandingCopyInline value={ctaTitle} />
                    </h2>
                  ) : null}
                  {ctaSubtitle ? (
                    <p className="mt-4 text-base leading-relaxed text-white/75">
                      <LandingCopyInline value={ctaSubtitle} />
                    </p>
                  ) : null}
                </div>
                {ctaLabel ? (
                  <button
                    type="button"
                    onClick={(e) => go(e, str(p.ctaAnchor), str(p.ctaExternalUrl))}
                    className="group inline-flex h-12 shrink-0 items-center gap-2 rounded-full bg-white px-7 text-[15px] font-semibold shadow-[0_16px_40px_-16px_rgba(0,0,0,0.6)] transition-transform motion-safe:hover:-translate-y-0.5"
                    style={{ color: readableForeground("#ffffff", deep) }}
                  >
                    {ctaLabel}
                    <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" aria-hidden />
                  </button>
                ) : null}
              </div>
            </div>
          ) : null}

          <div className={cn("flex gap-6 py-10", mobile ? "flex-col items-center text-center" : "items-center justify-between")}>
            {logo}
            {linkNodes.length ? <nav className={cn("flex flex-wrap gap-x-7 gap-y-2", mobile && "justify-center")}>{linkNodes}</nav> : null}
            {socialNodes}
          </div>
          <div className="pb-8">{bottomBar}</div>
        </div>
      </footer>
    );
  }

  // Columns (default)
  const wordmark = brand && !mobile && p.showWordmark !== false ? brand : "";
  return (
    <footer className={cn("relative isolate w-full overflow-hidden", fg, className)} style={{ backgroundColor: bg }}>
      <div
        className="pointer-events-none absolute left-1/2 top-0 h-px w-2/3 -translate-x-1/2"
        style={{ background: `linear-gradient(90deg, transparent, ${accent}, transparent)` }}
        aria-hidden
      />
      <div className={cn("mx-auto max-w-6xl pt-16", pad)}>
        <div
          className={cn("grid gap-12 pb-14", mobile ? "grid-cols-1" : previewLayout === "tablet" ? "grid-cols-2" : "grid-cols-[1.5fr_1fr_1fr]")}
        >
          <div className="max-w-sm space-y-5">
            {logo}
            {taglineNode}
            {socialNodes}
          </div>
          {linkNodes.length ? (
            <div>
              <p className={cn("mb-4 text-[11px] font-semibold uppercase tracking-[0.2em]", muted)}>Explore</p>
              <nav className="flex flex-col gap-3">{linkNodes}</nav>
            </div>
          ) : null}
          {p.showEventInfo !== false && (eventFacts.length || !isPublic) ? (
            <div>
              <p className={cn("mb-4 text-[11px] font-semibold uppercase tracking-[0.2em]", muted)}>The event</p>
              <ul className="space-y-3">
                {(eventFacts.length ? eventFacts : [{ Icon: CalendarDays, value: "Date, venue and city fill in from the event" }]).map(
                  ({ Icon, value }, i) => (
                    <li key={i} className={cn("flex items-start gap-2.5 text-sm", dark ? "text-white/75" : "text-zinc-600")}>
                      <Icon className="mt-0.5 h-4 w-4 shrink-0" style={{ color: accent }} aria-hidden />
                      <span className={!eventFacts.length ? "italic opacity-60" : ""}>{value}</span>
                    </li>
                  ),
                )}
              </ul>
            </div>
          ) : null}
        </div>
        <div className="pb-8">{bottomBar}</div>
      </div>
      {wordmark ? (
        <p
          className={cn(
            "pointer-events-none -mb-[0.22em] select-none truncate whitespace-nowrap px-6 text-center font-semibold leading-none tracking-[-0.05em]",
            previewLayout === "tablet" ? "text-[6rem]" : "text-[9rem]",
          )}
          style={{
            backgroundImage: dark
              ? "linear-gradient(to bottom, rgba(255,255,255,0.09), rgba(255,255,255,0))"
              : "linear-gradient(to bottom, rgba(9,9,11,0.07), rgba(9,9,11,0))",
            WebkitBackgroundClip: "text",
            backgroundClip: "text",
            color: "transparent",
          }}
          aria-hidden
        >
          {brand}
        </p>
      ) : null}
    </footer>
  );
}

/** People often paste `linkedin.com/in/…` without a scheme. */
function withScheme(url: string): string {
  if (!url || /^[a-z][a-z0-9+.-]*:/i.test(url)) return url;
  return `https://${url.replace(/^\/+/, "")}`;
}
