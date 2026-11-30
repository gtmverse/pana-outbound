"use client";

/**
 * Attendee badge. Its look comes from the event's badge design (badge-design.ts);
 * with no design saved it renders the original "Ticket" badge.
 * Keep this file identical in frontend/ and share/.
 */
import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent,
} from "react";
import { QRCodeSVG } from "qrcode.react";
import { CalendarDays, MapPin } from "lucide-react";
import type { AttendeePassInfo } from "@/lib/attendeePass";
import { badgeAccentFor, isHex, luminance, mix, resolveBadgeDesign, type BadgeDesign } from "./badge-design";

/** The badge's main colour, shared with the page backdrop. */
export function badgeAccent(pass: AttendeePassInfo | null | undefined): string {
  return badgeAccentFor(pass);
}

// Fixed locale + UTC so the server render and the browser agree.
function formatDay(d: Date, withYear: boolean): string {
  return d.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    ...(withYear ? { year: "numeric" } : {}),
    timeZone: "UTC",
  });
}

export function eventDateLabel(start?: string | null, end?: string | null): string {
  const parse = (v?: string | null) => {
    if (!v) return null;
    const d = new Date(`${v}T00:00:00Z`);
    return Number.isNaN(d.getTime()) ? null : d;
  };
  const s = parse(start);
  if (!s) return "";
  const e = parse(end);
  if (!e || e.getTime() === s.getTime()) return formatDay(s, true);
  if (s.getUTCFullYear() === e.getUTCFullYear() && s.getUTCMonth() === e.getUTCMonth()) {
    return `${s.getUTCDate()}–${formatDay(e, true)}`;
  }
  return `${formatDay(s, s.getUTCFullYear() !== e.getUTCFullYear())} – ${formatDay(e, true)}`;
}

export function splitName(full: string): [string, string] {
  const parts = full.trim().split(/\s+/);
  if (parts.length <= 1) return [parts[0] || "Guest", ""];
  return [parts[0], parts.slice(1).join(" ")];
}

/**
 * Shrink a single line of text until it fits its box, so a name never
 * wraps mid-word. The first paint uses an estimate to avoid a visible jump.
 */
export function useFitText(text: string, max: number, min: number, font: string) {
  const ref = useRef<HTMLParagraphElement>(null);
  const estimate = Math.max(min, Math.min(max, Math.floor(300 / Math.max(text.length, 1))));
  const [size, setSize] = useState(estimate);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => {
      let s = max;
      el.style.fontSize = `${s}px`;
      while (s > min && el.scrollWidth > el.clientWidth) {
        s -= 1;
        el.style.fontSize = `${s}px`;
      }
      setSize(s);
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    // Web fonts change widths once they load.
    document.fonts?.ready.then(fit).catch(() => {});
    return () => ro.disconnect();
  }, [text, max, min, font]);

  return [ref, size] as const;
}

// ── Guilloche: the engraved rosette lines used on banknotes and tickets ──

function rosette(cx: number, cy: number, R: number, r: number, d: number, turns: number): string {
  const steps = 720;
  let path = "";
  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * Math.PI * 2 * turns;
    const x = cx + (R - r) * Math.cos(t) + d * Math.cos(((R - r) / r) * t);
    const y = cy + (R - r) * Math.sin(t) - d * Math.sin(((R - r) / r) * t);
    path += `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`;
  }
  return path;
}

// Computed once at module load, identical on server and client.
const GUILLOCHE = [
  rosette(330, 40, 150, 26, 62, 13),
  rosette(330, 40, 118, 21, 48, 21),
];

const WAVES = Array.from({ length: 9 }, (_, i) => {
  const y0 = 150 + i * 12;
  let p = `M-10 ${y0}`;
  for (let x = 0; x <= 420; x += 10) {
    p += `L${x} ${(y0 + Math.sin(x / 26 + i * 0.6) * 7).toFixed(1)}`;
  }
  return p;
});

const BADGE_CSS = `
@keyframes eb-drop { 0% { transform: translateY(-36px) rotate(-6deg); opacity: 0 } 40% { opacity: 1 } 62% { transform: translateY(3px) rotate(2.4deg) } 82% { transform: translateY(0) rotate(-.9deg) } 100% { transform: none } }
@keyframes eb-sweep { 0% { transform: translateX(-140%) skewX(-18deg) } 100% { transform: translateX(260%) skewX(-18deg) } }
@keyframes eb-stamp { 0% { transform: scale(2.2) rotate(-12deg); opacity: 0 } 70% { transform: scale(.94) rotate(-12deg); opacity: 1 } 100% { transform: scale(1) rotate(-12deg); opacity: 1 } }
@keyframes eb-holo { 0% { filter: hue-rotate(0deg) } 100% { filter: hue-rotate(360deg) } }
@keyframes eb-band { 0% { background-position: 120% 0 } 100% { background-position: -120% 0 } }
.eb-swing { animation: eb-drop 1.15s cubic-bezier(.2,.9,.3,1) both; transform-origin: 50% -80px }
.eb-sweep { animation: eb-sweep 1.5s 1s ease-in-out both }
.eb-holo { animation: eb-holo 6s linear infinite }
.eb-vip { background-size: 240% 100% !important; animation: eb-band 4s linear infinite }
.eb-stamp { animation: eb-stamp .5s 1.25s cubic-bezier(.2,1.4,.4,1) both }
.eb-tilt { transform: perspective(1200px) rotateX(var(--eb-rx,0deg)) rotateY(var(--eb-ry,0deg)); transition: transform .3s cubic-bezier(.2,.8,.3,1) }
.eb-foil { background: radial-gradient(circle at var(--eb-mx,50%) var(--eb-my,30%), rgba(255,255,255,.6), transparent 40%), conic-gradient(from 210deg at var(--eb-mx,50%) var(--eb-my,30%), #ff7af5, #7ae7ff, #9dff8a, #ffe97a, #ff7af5); mix-blend-mode: soft-light; opacity: var(--eb-foil,0); transition: opacity .35s }
@media (prefers-reduced-motion: reduce) { .eb-swing, .eb-sweep, .eb-stamp, .eb-vip, .eb-holo { animation: none !important } .eb-tilt { transform: none !important } }
@media print { .eb-swing, .eb-sweep, .eb-stamp, .eb-vip, .eb-holo { animation: none !important } .eb-tilt { transform: none !important } .eb-foil, .eb-sweep, .eb-lanyard { display: none !important } .eb-card { box-shadow: none !important; border: 1px solid #e4e4e7 } * { -webkit-print-color-adjust: exact; print-color-adjust: exact } }
`;

export function HeaderArt({ base, ink }: { base: string; ink: string }) {
  const id = base.slice(1);
  return (
    <svg className="absolute inset-0 h-full w-full" viewBox="0 0 400 290" preserveAspectRatio="xMidYMid slice" aria-hidden>
      <defs>
        <linearGradient id={`eb-bg-${id}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={mix(base, 255, 0.22)} />
          <stop offset=".5" stopColor={base} />
          <stop offset="1" stopColor={mix(base, 0, 0.6)} />
        </linearGradient>
        <radialGradient id={`eb-glow-${id}`} cx=".85" cy=".1" r=".7">
          <stop offset="0" stopColor="#fff" stopOpacity=".35" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </radialGradient>
        <filter id="eb-grain">
          <feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="2" stitchTiles="stitch" />
          <feColorMatrix values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 .07 0" />
        </filter>
      </defs>
      <rect width="400" height="290" fill={`url(#eb-bg-${id})`} />
      <rect width="400" height="290" fill={`url(#eb-glow-${id})`} />
      <g fill="none" stroke={ink} strokeWidth=".55">
        <path d={GUILLOCHE[0]} opacity=".16" />
        <path d={GUILLOCHE[1]} opacity=".12" />
        {WAVES.map((d, i) => (
          <path key={i} d={d} opacity={0.05 + (i % 3) * 0.03} />
        ))}
      </g>
      <rect width="400" height="290" filter="url(#eb-grain)" />
    </svg>
  );
}

/** Satin lanyard printed with the organiser's name, ending in a chrome clip. */
function Lanyard({ accent, label }: { accent: string; label: string }) {
  const text = `${label}  ✦  `.repeat(10);
  const satin = `linear-gradient(90deg, ${mix(accent, 0, 0.55)} 0%, ${mix(accent, 0, 0.15)} 30%, ${mix(accent, 255, 0.1)} 50%, ${mix(accent, 0, 0.15)} 70%, ${mix(accent, 0, 0.55)} 100%)`;
  const strap = (side: "left" | "right") => (
    <div
      className="absolute bottom-3 h-[210px] w-[26px] overflow-hidden"
      style={{
        background: satin,
        left: side === "left" ? "calc(50% - 30px)" : "calc(50% + 4px)",
        transform: `rotate(${side === "left" ? 7 : -7}deg)`,
        transformOrigin: "bottom center",
        boxShadow: "0 4px 14px rgba(15,23,42,.25)",
      }}
    >
      <span
        className="absolute left-1/2 top-0 -translate-x-1/2 whitespace-nowrap py-2 text-[8px] font-bold uppercase leading-none tracking-[0.34em] text-white/80"
        style={{ writingMode: "vertical-rl" }}
      >
        {text}
      </span>
    </div>
  );
  return (
    <div className="eb-lanyard pointer-events-none relative mx-auto -mb-4 h-[220px] w-full" aria-hidden>
      {strap("left")}
      {strap("right")}
      <div className="absolute bottom-0 left-1/2 z-10 -translate-x-1/2">
        <div className="mx-auto h-4 w-9 rounded-t-lg border-[3px] border-b-0 border-zinc-400" />
        <div className="h-6 w-14 rounded-md bg-[linear-gradient(180deg,#fafafa,#a1a1aa_45%,#e4e4e7_55%,#71717a)] shadow-[0_3px_8px_rgba(0,0,0,.3)] ring-1 ring-black/15">
          <div className="mx-auto mt-[7px] h-1.5 w-7 rounded-full bg-zinc-600/60" />
        </div>
      </div>
    </div>
  );
}

/** Small holographic seal, the kind printed on real event credentials. */
function HoloSeal({ label, animate }: { label: string; animate: boolean }) {
  return (
    <div className="relative h-12 w-12 shrink-0" aria-hidden>
      <div
        className={`${animate ? "eb-holo " : ""}absolute inset-0 rounded-full bg-[conic-gradient(from_0deg,#ff9ae8,#9ae6ff,#b9ff9a,#fff19a,#ffb19a,#ff9ae8)] shadow-[0_2px_10px_rgba(0,0,0,.25)] ring-1 ring-white/60`}
      />
      <div className="absolute inset-[3px] rounded-full border border-white/70 bg-[repeating-radial-gradient(circle,rgba(255,255,255,.35)_0_1px,transparent_1px_3px)]" />
      <div className="absolute inset-0 flex items-center justify-center text-[15px] font-black text-white [text-shadow:0_1px_3px_rgba(0,0,0,.35)]">
        {label}
      </div>
    </div>
  );
}

/**
 * Conference-style badge: lanyard, header in the event colour, the attendee,
 * a QR that holds only the pass code, and a colour band for the role.
 */
export function EventBadge({
  pass,
  size = "lg",
  backdrop = "#ffffff",
  design,
  variant = "screen",
}: {
  pass: AttendeePassInfo;
  size?: "md" | "lg";
  /** Colour behind the badge, so the ticket notches look cut out. */
  backdrop?: string;
  /** Preview a design that isn't saved yet (badge editor). */
  design?: BadgeDesign | null;
  /**
   * "print": the same card for paper. No lanyard, motion or shadow; square
   * corners; fills its parent's height (the attendee area takes the slack).
   */
  variant?: "screen" | "print";
}) {
  const cardRef = useRef<HTMLDivElement>(null);
  const frame = useRef(0);
  const event = pass.event ?? {};
  const attendee = pass.attendee ?? {};
  const t = resolveBadgeDesign(pass, design);
  const accent = t.accent;
  const print = variant === "print";
  const effects = t.show.effects && !print;
  const compact = size === "md";
  const code = pass.qr_value || pass.badge_slug;
  const [first, rest] = splitName(pass.attendee_name || "Guest");
  const role = t.role(attendee.role || "attendee", attendee.role_label || "Attendee");
  const when = t.show.dates ? eventDateLabel(event.start_date, event.end_date) : "";
  const where = t.show.venue ? [event.venue_name, event.city].filter(Boolean).join(", ") : "";
  const eventName = event.name || "Event";
  const organizer = t.texts.organizer;
  const sealLetter = (event.organizer_name || eventName).trim()[0]?.toUpperCase() || "★";
  const micro = `${eventName} · ${code} · `.repeat(14).toUpperCase();
  const company = t.show.company ? attendee.company : "";
  const jobTitle = t.show.job_title ? attendee.job_title : "";
  // Dark type means a light header.
  const headerLight = isHex(t.headerInk) && luminance(t.headerInk) < 0.4;

  const [firstRef, firstSize] = useFitText(first, compact ? 40 : 50, 20, t.fontName);
  // The surname always sits a step below the first name, however long that is.
  const restMax = Math.max(12, Math.min(compact ? 20 : 24, Math.round(firstSize * 0.62)));
  const [restRef, restSize] = useFitText(rest, restMax, 11, t.fontName);

  const onMove = useCallback(
    (e: PointerEvent<HTMLDivElement>) => {
      if (!effects || e.pointerType === "touch") return;
      const el = cardRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width;
      const y = (e.clientY - r.top) / r.height;
      cancelAnimationFrame(frame.current);
      frame.current = requestAnimationFrame(() => {
        el.style.setProperty("--eb-ry", `${(x - 0.5) * 12}deg`);
        el.style.setProperty("--eb-rx", `${(0.5 - y) * 10}deg`);
        el.style.setProperty("--eb-mx", `${x * 100}%`);
        el.style.setProperty("--eb-my", `${y * 100}%`);
        el.style.setProperty("--eb-foil", "0.55");
      });
    },
    [effects],
  );

  const onLeave = useCallback(() => {
    const el = cardRef.current;
    if (!el) return;
    cancelAnimationFrame(frame.current);
    el.style.setProperty("--eb-rx", "0deg");
    el.style.setProperty("--eb-ry", "0deg");
    el.style.setProperty("--eb-foil", "0");
  }, []);

  const headingFont = t.fontHeading ? { fontFamily: t.fontHeading } : undefined;
  const nameFont = t.fontName ? { fontFamily: t.fontName } : undefined;
  const pillDark = !headerLight;

  return (
    <div
      className={print ? "h-full w-full" : `mx-auto w-full ${compact ? "max-w-[330px]" : "max-w-[380px]"}`}
      style={{ "--eb-page": backdrop } as CSSProperties}
    >
      <style>{BADGE_CSS}</style>
      {t.fontsHref ? <link rel="stylesheet" href={t.fontsHref} /> : null}
      <div className={print ? "h-full" : effects ? "eb-swing" : ""}>
        {compact || print || !t.show.lanyard ? null : <Lanyard accent={accent} label={organizer || eventName} />}
        <div
          ref={cardRef}
          onPointerMove={onMove}
          onPointerLeave={onLeave}
          className={
            print
              ? "eb-card relative flex h-full flex-col overflow-hidden"
              : `${effects ? "eb-tilt " : ""}eb-card relative overflow-hidden rounded-[28px] shadow-[0_40px_80px_-30px_rgba(15,23,42,.5),0_12px_24px_-12px_rgba(15,23,42,.18),0_0_0_1px_rgba(15,23,42,.06)]`
          }
          style={{ backgroundColor: t.bodyColor }}
        >
          {/* ── Header ─────────────────────────────────────────────── */}
          <div className={`relative shrink-0 ${compact ? "px-5 pb-6 pt-7" : "px-7 pb-8 pt-10"}`} style={{ color: t.headerInk }}>
            {t.headerStyle === "solid" ? (
              <div className="absolute inset-0" style={{ backgroundColor: t.headerColor }} aria-hidden />
            ) : t.headerStyle === "image" ? (
              <>
                <div className="absolute inset-0" style={{ backgroundColor: t.headerColor }} aria-hidden />
                {t.headerImage ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={t.headerImage} alt="" className="absolute inset-0 h-full w-full object-cover" />
                ) : null}
                <div
                  className="absolute inset-0"
                  style={{
                    background: headerLight
                      ? "linear-gradient(180deg,rgba(255,255,255,.55),rgba(255,255,255,.8))"
                      : "linear-gradient(180deg,rgba(0,0,0,.25),rgba(0,0,0,.6))",
                  }}
                  aria-hidden
                />
              </>
            ) : t.headerImage ? (
              <>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={t.headerImage} alt="" className="absolute inset-0 h-full w-full object-cover" />
                <div className="absolute inset-0 opacity-[.92]">
                  <HeaderArt base={t.headerColor} ink={t.headerInk} />
                </div>
              </>
            ) : (
              <HeaderArt base={t.headerColor} ink={t.headerInk} />
            )}
            {t.preset === "minimal" ? (
              <div className="absolute inset-x-0 top-0 h-1.5" style={{ backgroundColor: accent }} aria-hidden />
            ) : null}
            {compact || print || !t.show.lanyard ? null : (
              <div className="absolute left-1/2 top-4 h-2 w-14 -translate-x-1/2 rounded-full bg-black/40 shadow-[inset_0_1px_2px_rgba(0,0,0,.6),0_1px_0_rgba(255,255,255,.25)]" aria-hidden />
            )}

            <div className="relative">
              <div className="flex items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-2.5">
                  {t.show.logo && event.logo_url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={event.logo_url}
                      alt={organizer || "Organiser logo"}
                      className="h-8 w-8 shrink-0 rounded-lg bg-white object-contain p-1 shadow-md"
                    />
                  ) : null}
                  <span
                    className="truncate text-[10px] font-bold uppercase tracking-[0.28em]"
                    style={{ color: t.headerSub, ...headingFont }}
                  >
                    {organizer}
                  </span>
                </div>
                {t.texts.admit ? (
                  <span
                    className="shrink-0 rounded-full border px-2.5 py-[3px] text-[9px] font-bold uppercase tracking-[0.22em]"
                    style={{
                      borderColor: pillDark ? "rgba(255,255,255,.35)" : "rgba(0,0,0,.18)",
                      color: t.headerInk,
                      background: pillDark ? "rgba(255,255,255,.1)" : "rgba(255,255,255,.35)",
                    }}
                  >
                    {t.texts.admit}
                  </span>
                ) : null}
              </div>

              <h1
                className={`mt-7 text-balance font-black uppercase leading-[0.92] tracking-[-0.02em] ${
                  compact ? "text-[26px]" : eventName.length > 22 ? "text-[30px]" : "text-[36px]"
                }`}
                style={{ textShadow: pillDark ? "0 2px 24px rgba(0,0,0,.22)" : "none", ...headingFont }}
              >
                {eventName}
              </h1>

              <div className="mt-5 flex items-end justify-between gap-3">
                <div className="min-w-0 space-y-1.5 text-[12.5px] font-semibold" style={{ color: t.headerSub }}>
                  {when ? (
                    <p className="flex items-center gap-1.5">
                      <CalendarDays className="h-3.5 w-3.5 shrink-0" aria-hidden />
                      {when}
                    </p>
                  ) : null}
                  {where ? (
                    <p className="flex min-w-0 items-center gap-1.5">
                      <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden />
                      <span className="truncate">{where}</span>
                    </p>
                  ) : null}
                </div>
                {t.show.seal ? <HoloSeal label={sealLetter} animate={effects} /> : null}
              </div>
            </div>
          </div>

          {/* ── Tear line ──────────────────────────────────────────── */}
          <div className="relative z-10 h-0 shrink-0" aria-hidden>
            <div className="absolute -left-3 -top-3 h-6 w-6 rounded-full bg-[var(--eb-page,#ffffff)] shadow-[inset_-3px_0_4px_-2px_rgba(15,23,42,.18)]" />
            <div className="absolute -right-3 -top-3 h-6 w-6 rounded-full bg-[var(--eb-page,#ffffff)] shadow-[inset_3px_0_4px_-2px_rgba(15,23,42,.18)]" />
            <div
              className="absolute left-5 right-5 top-0 border-t border-dashed"
              style={{ borderColor: t.bodyDark ? "rgba(255,255,255,.18)" : "#d4d4d8" }}
            />
          </div>

          {/* ── Attendee ───────────────────────────────────────────── */}
          <div
            className={`relative ${compact ? "px-5 pb-5 pt-6" : "px-7 pb-6 pt-7"} ${print ? "flex flex-1 flex-col justify-center" : ""}`}
          >
            <div className="flex items-center gap-5">
              <div className="min-w-0 flex-1">
                <div className="mb-3 h-1 w-8 rounded-full" style={{ background: t.bodyAccent }} aria-hidden />
                <p
                  ref={firstRef}
                  className="overflow-hidden whitespace-nowrap font-black leading-[0.95] tracking-[-0.03em]"
                  style={{ fontSize: firstSize, color: t.bodyInk, ...nameFont }}
                >
                  {first}
                </p>
                {rest ? (
                  <p
                    ref={restRef}
                    className="mt-1 overflow-hidden text-ellipsis whitespace-nowrap font-semibold leading-tight tracking-[-0.01em]"
                    style={{ fontSize: restSize, color: t.bodySub, ...nameFont }}
                  >
                    {rest}
                  </p>
                ) : null}
                {company || jobTitle ? (
                  <div className="mt-4 space-y-0.5">
                    {company ? (
                      <p className="truncate text-[13px] font-bold" style={{ color: t.bodyInk }}>
                        {company}
                      </p>
                    ) : null}
                    {jobTitle ? (
                      <p className="truncate text-[10.5px] font-semibold uppercase tracking-[0.16em]" style={{ color: t.bodyMuted }}>
                        {jobTitle}
                      </p>
                    ) : null}
                  </div>
                ) : null}
              </div>

              {/* QR sits above every visual effect and is always black on white so it scans. */}
              <div className="relative z-30 shrink-0 text-center">
                <div className="relative rounded-[18px] bg-white p-2.5 shadow-[0_8px_24px_-10px_rgba(15,23,42,.4)] ring-1 ring-zinc-100">
                  {(
                    [
                      "left-0 top-0 border-l-2 border-t-2 rounded-tl-[18px]",
                      "right-0 top-0 border-r-2 border-t-2 rounded-tr-[18px]",
                      "left-0 bottom-0 border-l-2 border-b-2 rounded-bl-[18px]",
                      "right-0 bottom-0 border-r-2 border-b-2 rounded-br-[18px]",
                    ] as const
                  ).map((c) => (
                    <span
                      key={c}
                      className={`absolute h-4 w-4 ${c}`}
                      style={{ borderColor: t.bodyDark ? accent : t.bodyAccent }}
                      aria-hidden
                    />
                  ))}
                  <QRCodeSVG
                    value={code}
                    size={compact ? 96 : 108}
                    level="M"
                    marginSize={0}
                    fgColor="#09090b"
                    bgColor="#ffffff"
                    title={`Check-in code ${code}`}
                  />
                </div>
                <p className="mt-2.5 font-mono text-[12px] font-bold tracking-[0.24em]" style={{ color: t.bodyInk }}>
                  {code}
                </p>
                {t.texts.scan ? (
                  <p className="mt-0.5 text-[8.5px] font-bold uppercase tracking-[0.24em]" style={{ color: t.bodyMuted }}>
                    {t.texts.scan}
                  </p>
                ) : null}
              </div>
            </div>

            {pass.checked_in && !print ? (
              <div
                className={`${effects ? "eb-stamp " : ""}pointer-events-none absolute bottom-5 left-6 z-20 -rotate-12 rounded-md border-[3px] border-emerald-600/80 px-2.5 py-1 text-[12px] font-black uppercase tracking-[0.2em] text-emerald-600/90 mix-blend-multiply`}
                aria-label="Checked in"
              >
                ✓ Checked in
              </div>
            ) : null}
          </div>

          {/* ── Role band with security microprint ─────────────────── */}
          <div
            className={`relative shrink-0 overflow-hidden text-center ${role.sheen && effects ? "eb-vip" : ""} ${compact ? "py-3" : "py-[18px]"}`}
            style={{ background: role.bg, color: role.ink }}
          >
            <p className="pointer-events-none absolute inset-x-0 top-1 select-none overflow-hidden whitespace-nowrap text-[5.5px] font-bold tracking-[0.3em] opacity-30" aria-hidden>
              {micro}
            </p>
            <p className="pointer-events-none absolute inset-x-0 bottom-1 select-none overflow-hidden whitespace-nowrap text-[5.5px] font-bold tracking-[0.3em] opacity-30" aria-hidden>
              {micro}
            </p>
            <span
              className={`relative font-black tracking-[0.34em] ${compact ? "text-lg" : "text-[24px]"}`}
              style={headingFont}
            >
              {role.label}
            </span>
          </div>

          {/* Holographic foil on hover + one-time shine (both below the QR). */}
          {effects ? (
            <>
              <div className="eb-foil pointer-events-none absolute inset-0 z-20" aria-hidden />
              <div className="pointer-events-none absolute inset-0 z-20 overflow-hidden" aria-hidden>
                <div className="eb-sweep absolute inset-y-0 w-1/3 bg-gradient-to-r from-transparent via-white/40 to-transparent" />
              </div>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}
