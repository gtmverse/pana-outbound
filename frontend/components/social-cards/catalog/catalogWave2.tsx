// @ts-nocheck
/** Wave 2 catalog components — frames, backgrounds, brand, typography, CTAs. */
import LogoMarkSquare from "@/components/social-cards/ui/brand/LogoMarkSquare";
import { COLORS, CARD_FONT } from "@/components/social-cards/ui/tokens";
import { withStyleProps } from "./withStyleProps";
import { absoluteFill, accentOf, textOf } from "./catalogHelpers";

// ─── Section A: Canvas & Frames ─────────────────────────────────────────────

export function CardCanvas1080() {
  return <div aria-hidden style={{ ...absoluteFill(), borderRadius: 24 }} />;
}

export function CardCanvasLink() {
  return (
    <div
      aria-hidden
      style={{
        ...absoluteFill(),
        border: "2px dashed rgba(148,163,184,0.35)",
        borderRadius: 16,
      }}
    />
  );
}

export function CardCanvasStory() {
  return (
    <div
      aria-hidden
      style={{
        ...absoluteFill(),
        background: "linear-gradient(180deg, transparent 85%, rgba(15,23,42,0.06) 100%)",
      }}
    />
  );
}

export function FramePhotoHero(props: Record<string, unknown>) {
  const src = String(props.src ?? props.photoSrc ?? "");
  return (
    <>
      <div
        aria-hidden
        style={{
          ...absoluteFill(0),
          backgroundImage: src ? `url("${src}")` : undefined,
          backgroundColor: src ? undefined : "#1e293b",
          backgroundSize: "cover",
          backgroundPosition: String(props.objectPosition ?? "center 62%"),
        }}
      />
      <div
        aria-hidden
        style={{
          ...absoluteFill(1),
          background: "linear-gradient(180deg, rgba(255,255,255,0.92) 0%, transparent 28%)",
        }}
      />
      <div
        aria-hidden
        style={{
          ...absoluteFill(1),
          background: "linear-gradient(0deg, rgba(15,23,42,0.85) 0%, transparent 45%)",
        }}
      />
    </>
  );
}

export function FrameCinematicDark(props: Record<string, unknown>) {
  const accent = accentOf(props);
  return (
    <>
      <div aria-hidden style={{ ...absoluteFill(0), background: "linear-gradient(180deg, #0a0f1e 0%, #0f172a 50%, #0c1222 100%)" }} />
      <div
        aria-hidden
        style={{
          position: "absolute",
          top: "30%",
          left: "-20%",
          width: "140%",
          height: 2,
          background: `linear-gradient(90deg, transparent, ${accent}44, #3b82f644, transparent)`,
          transform: "rotate(-8deg)",
          zIndex: 0,
          pointerEvents: "none",
        }}
      />
    </>
  );
}

export function FrameLightClean() {
  return (
    <div
      aria-hidden
      style={{
        ...absoluteFill(),
        background: "#ffffff",
        boxShadow: "inset 0 0 0 1px rgba(15,23,42,0.06)",
      }}
    />
  );
}

export function FrameSoftPink(props: Record<string, unknown>) {
  const accent = accentOf(props, "#ec4899");
  return (
    <div
      aria-hidden
      style={{
        ...absoluteFill(),
        background: `linear-gradient(145deg, #fff1f2 0%, #fce7f3 40%, ${accent}18 100%)`,
      }}
    />
  );
}

export function FrameDarkGradient(props: Record<string, unknown>) {
  const accent = accentOf(props);
  return (
    <div
      aria-hidden
      style={{
        ...absoluteFill(),
        background: "linear-gradient(165deg, #0a0f1e 0%, #0f172a 45%, #1e1b4b 100%)",
        boxShadow: `inset 0 -120px 120px -80px ${accent}33`,
      }}
    />
  );
}

// ─── Section B: Backgrounds ─────────────────────────────────────────────────

export function BgBokehOrbs(props: Record<string, unknown>) {
  const accent = accentOf(props);
  const orbs = [
    { top: "10%", left: "12%", size: 200, color: accent, opacity: 0.25 },
    { top: "60%", left: "5%", size: 140, color: "#3b82f6", opacity: 0.2 },
    { top: "25%", right: "8%", size: 180, color: "#6366f1", opacity: 0.22 },
    { bottom: "15%", right: "18%", size: 120, color: accent, opacity: 0.18 },
  ];
  return (
    <>
      <div aria-hidden style={{ ...absoluteFill(0), background: "#0f172a" }} />
      {orbs.map((orb, i) => (
        <div
          key={i}
          aria-hidden
          style={{
            position: "absolute",
            top: orb.top,
            left: orb.left,
            right: (orb as { right?: string }).right,
            bottom: (orb as { bottom?: string }).bottom,
            width: orb.size,
            height: orb.size,
            borderRadius: "50%",
            background: `radial-gradient(circle, ${orb.color}${Math.round(orb.opacity * 255).toString(16).padStart(2, "0")} 0%, transparent 70%)`,
            pointerEvents: "none",
            zIndex: 0,
          }}
        />
      ))}
    </>
  );
}

export function BgWavePattern() {
  return (
    <div
      aria-hidden
      style={{
        ...absoluteFill(),
        background: "#f8fafc",
        backgroundImage: `url("data:image/svg+xml,${encodeURIComponent(
          '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 120" preserveAspectRatio="none"><path d="M0,60 C300,120 600,0 900,60 C1050,90 1150,30 1200,60 L1200,120 L0,120 Z" fill="%23e2e8f0" opacity="0.5"/></svg>',
        )}")`,
        backgroundRepeat: "repeat-x",
        backgroundPosition: "bottom",
        backgroundSize: "100% 80px",
      }}
    />
  );
}

export function BgRadialAccent(props: Record<string, unknown>) {
  const accent = accentOf(props);
  return (
    <div
      aria-hidden
      style={{
        ...absoluteFill(),
        background: `radial-gradient(ellipse 80% 60% at 50% 0%, ${accent}33 0%, transparent 70%), #ffffff`,
      }}
    />
  );
}

export function BgSplitDiagonal(props: Record<string, unknown>) {
  const accent = accentOf(props);
  return (
    <div
      aria-hidden
      style={{
        ...absoluteFill(),
        background: `linear-gradient(135deg, #ffffff 48%, ${accent} 48%, ${accent} 100%)`,
      }}
    />
  );
}

export function BgLightStreak(props: Record<string, unknown>) {
  const accent = accentOf(props);
  return (
    <>
      <div aria-hidden style={{ ...absoluteFill(0), background: "#0f172a" }} />
      <div
        aria-hidden
        style={{
          position: "absolute",
          top: "35%",
          left: "-30%",
          width: "160%",
          height: 3,
          background: `linear-gradient(90deg, transparent, ${accent}88, #fff8, transparent)`,
          transform: "rotate(-12deg)",
          zIndex: 0,
          pointerEvents: "none",
        }}
      />
    </>
  );
}

export function BgAuroraGradient(props: Record<string, unknown>) {
  const accent = accentOf(props);
  return (
    <div
      aria-hidden
      style={{
        ...absoluteFill(),
        background: `
          radial-gradient(ellipse 60% 50% at 20% 30%, ${accent}55 0%, transparent 55%),
          radial-gradient(ellipse 50% 40% at 80% 20%, #22d3ee44 0%, transparent 50%),
          radial-gradient(ellipse 70% 60% at 60% 80%, #6366f144 0%, transparent 55%),
          linear-gradient(180deg, #0a0f1e 0%, #0f172a 100%)
        `,
      }}
    />
  );
}

export function BgMeshGradient(props: Record<string, unknown>) {
  const accent = accentOf(props);
  return (
    <div
      aria-hidden
      style={{
        ...absoluteFill(),
        background: `
          radial-gradient(at 20% 30%, ${accent}44 0%, transparent 50%),
          radial-gradient(at 80% 20%, #3b82f633 0%, transparent 45%),
          radial-gradient(at 60% 80%, #ec489933 0%, transparent 50%),
          radial-gradient(at 10% 90%, #22c55e22 0%, transparent 40%),
          #f8fafc
        `,
      }}
    />
  );
}

export function BgNoiseTexture() {
  return (
    <div
      aria-hidden
      style={{
        ...absoluteFill(),
        background: "#f1f5f9",
        backgroundImage: `url("data:image/svg+xml,${encodeURIComponent(
          '<svg viewBox="0 0 256 256" xmlns="http://www.w3.org/2000/svg"><filter id="n"><feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="4" stitchTiles="stitch"/></filter><rect width="100%" height="100%" filter="url(#n)" opacity="0.08"/></svg>',
        )}")`,
        opacity: 0.9,
      }}
    />
  );
}

// ─── Section C: Brand ───────────────────────────────────────────────────────

export function LogoMarkGradient(props: Record<string, unknown>) {
  const accent = accentOf(props);
  const label = textOf(props, "label", "text", "eventName") || "E";
  const initial = label.charAt(0).toUpperCase();
  const size = Number(props.size) || 44;
  return (
    <div
      style={{
        width: size,
        height: size,
        borderRadius: Math.round(size * 0.25),
        background: `linear-gradient(135deg, ${accent}, #6366f1)`,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        color: "#fff",
        fontSize: Math.round(size * 0.38),
        fontWeight: 800,
        flexShrink: 0,
        fontFamily: CARD_FONT,
      }}
    >
      {initial}
    </div>
  );
}

export function LogoMarkSolid(props: Record<string, unknown>) {
  return (
    <LogoMarkSquare
      label={textOf(props, "label", "text", "eventName") || "Event"}
      accent={accentOf(props)}
      size={Number(props.size) || 44}
    />
  );
}

export function EventNameHero(props: Record<string, unknown>) {
  const accent = accentOf(props);
  const name = textOf(props, "text", "eventName", "name") || "Event Name";
  const style = withStyleProps(
    {
      margin: 0,
      fontSize: 56,
      fontWeight: 900,
      lineHeight: 1.05,
      letterSpacing: "-0.03em",
      background: `linear-gradient(135deg, ${accent}, #6366f1)`,
      WebkitBackgroundClip: "text",
      WebkitTextFillColor: "transparent",
      backgroundClip: "text",
      fontFamily: CARD_FONT,
    },
    props,
  );
  return <h1 style={style}>{name}</h1>;
}

export function DecorBadgeCorner(props: Record<string, unknown>) {
  const accent = accentOf(props);
  const text = textOf(props, "text", "label") || "NEW";
  return (
    <div
      style={{
        position: "absolute",
        top: 0,
        right: 0,
        padding: "10px 28px",
        background: accent,
        color: "#fff",
        fontSize: 13,
        fontWeight: 800,
        letterSpacing: "0.1em",
        textTransform: "uppercase",
        borderBottomLeftRadius: 16,
        fontFamily: CARD_FONT,
        zIndex: 3,
      }}
    >
      {text}
    </div>
  );
}

export function SponsorRowFooter(props: Record<string, unknown>) {
  const logos = Array.isArray(props.logos) ? props.logos : [];
  const label = textOf(props, "text", "label") || "Proudly sponsored by";
  return (
    <div style={{ textAlign: "center", fontFamily: CARD_FONT, marginTop: 24 }}>
      <p style={{ margin: "0 0 12px", fontSize: 13, color: COLORS.inkMuted, letterSpacing: "0.06em", textTransform: "uppercase" }}>
        {label}
      </p>
      <div style={{ display: "flex", justifyContent: "center", gap: 20, flexWrap: "wrap" }}>
        {(logos.length ? logos : ["Sponsor A", "Sponsor B", "Sponsor C"]).slice(0, 5).map((logo, i) => (
          <span
            key={i}
            style={{
              fontSize: 15,
              fontWeight: 700,
              color: COLORS.inkMuted,
              padding: "6px 14px",
              border: "1px solid #e2e8f0",
              borderRadius: 8,
            }}
          >
            {String(logo)}
          </span>
        ))}
      </div>
    </div>
  );
}

// ─── Section D: Typography extras ───────────────────────────────────────────

export function HeadlineAccent(props: Record<string, unknown>) {
  const accent = accentOf(props);
  const style = withStyleProps(
    {
      margin: "24px 0 0",
      fontSize: 48,
      fontWeight: 800,
      lineHeight: 1.1,
      color: accent,
      fontFamily: CARD_FONT,
    },
    props,
  );
  return <h2 style={style}>{textOf(props, "text")}</h2>;
}

export function MetaLabel(props: Record<string, unknown>) {
  return (
    <span
      style={{
        fontSize: 12,
        fontWeight: 700,
        letterSpacing: "0.14em",
        textTransform: "uppercase",
        color: String(props.color ?? COLORS.inkMuted),
        fontFamily: CARD_FONT,
      }}
    >
      {textOf(props, "text", "label")}
    </span>
  );
}

export function TaglinePill(props: Record<string, unknown>) {
  const accent = accentOf(props);
  return (
    <span
      style={{
        display: "inline-block",
        padding: "8px 18px",
        borderRadius: 999,
        fontSize: 15,
        fontWeight: 600,
        color: accent,
        background: `${accent}18`,
        fontFamily: CARD_FONT,
      }}
    >
      {textOf(props, "text", "label")}
    </span>
  );
}

export function CaptionText(props: Record<string, unknown>) {
  const style = withStyleProps(
    {
      margin: "8px 0 0",
      fontSize: 14,
      lineHeight: 1.4,
      color: String(props.color ?? COLORS.inkMuted),
      fontFamily: CARD_FONT,
    },
    props,
  );
  return <p style={style}>{textOf(props, "text")}</p>;
}

export function SessionTypeBadge(props: Record<string, unknown>) {
  const accent = accentOf(props);
  return (
    <span
      style={{
        display: "inline-block",
        padding: "6px 14px",
        borderRadius: 8,
        fontSize: 13,
        fontWeight: 700,
        letterSpacing: "0.06em",
        textTransform: "uppercase",
        color: "#fff",
        background: accent,
        fontFamily: CARD_FONT,
      }}
    >
      {textOf(props, "text", "label") || "Keynote"}
    </span>
  );
}

// ─── Section E: CTAs ────────────────────────────────────────────────────────

function ctaBase(props: Record<string, unknown>, extra: CSSProperties = {}) {
  return {
    padding: props.size === "large" ? "18px 36px" : "14px 28px",
    borderRadius: 12,
    border: "none",
    fontSize: props.size === "large" ? 20 : 18,
    fontWeight: 700,
    fontFamily: CARD_FONT,
    cursor: "default",
    display: "inline-flex",
    alignItems: "center",
    gap: 10,
    ...extra,
  } as CSSProperties;
}

export function CtaBottomRight(props: Record<string, unknown>) {
  const accent = accentOf(props);
  return (
    <div style={{ display: "flex", justifyContent: "flex-end", width: "100%" }}>
      <button type="button" style={ctaBase(props, { background: accent, color: "#fff" })}>
        {textOf(props, "label") || "Register Now"}
      </button>
    </div>
  );
}

export function CtaGradient(props: Record<string, unknown>) {
  const accent = accentOf(props);
  return (
    <button
      type="button"
      style={ctaBase(props, {
        background: `linear-gradient(135deg, ${accent}, #6366f1)`,
        color: "#fff",
        boxShadow: `0 8px 24px ${accent}44`,
      })}
    >
      {textOf(props, "label") || "Get Tickets"}
    </button>
  );
}

export function CtaUrgentOrange(props: Record<string, unknown>) {
  return (
    <button
      type="button"
      style={ctaBase(props, {
        background: String(props.backgroundColor ?? "#f97316"),
        color: "#fff",
        boxShadow: "0 8px 24px rgba(249,115,22,0.35)",
      })}
    >
      {textOf(props, "label") || "Register Now — Limited Spots"}
    </button>
  );
}

export function CtaWithArrow(props: Record<string, unknown>) {
  const accent = accentOf(props);
  return (
    <button type="button" style={ctaBase(props, { background: accent, color: "#fff" })}>
      {textOf(props, "label") || "Learn More"}
      <span aria-hidden style={{ fontSize: 20 }}>→</span>
    </button>
  );
}

export function CtaSecondary(props: Record<string, unknown>) {
  const accent = accentOf(props);
  return (
    <button
      type="button"
      style={ctaBase(props, {
        background: "transparent",
        color: accent,
        border: `2px solid ${accent}`,
      })}
    >
      {textOf(props, "label") || "View Details"}
    </button>
  );
}

export function CtaFloating(props: Record<string, unknown>) {
  const accent = accentOf(props);
  return (
    <button
      type="button"
      style={ctaBase(props, {
        background: accent,
        color: "#fff",
        borderRadius: 999,
        boxShadow: `0 12px 32px ${accent}55`,
        position: "absolute",
        bottom: 32,
        right: 32,
        zIndex: 4,
      })}
    >
      {textOf(props, "label") || "Register"}
    </button>
  );
}
