// @ts-nocheck
import type { ReactNode } from "react";
import type { SocialCardBranding, SocialCardVariant } from "@/lib/social-cards/types";

export const CARD_FONT =
  'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';

export const COLORS = {
  navy: "#0f172a",
  navyMid: "#1e1b4b",
  purple: "#7c3aed",
  purpleLight: "#a78bfa",
  pink: "#ec4899",
  pinkDark: "#9d174d",
  pinkBg: "#fdf2f8",
  pinkBgMid: "#fce7f3",
  orange: "#f97316",
  white: "#ffffff",
  muted: "rgba(255,255,255,0.75)",
};

export function accentColor(branding: SocialCardBranding) {
  return branding?.accent || COLORS.purple;
}

function hexToRgb(hex: string) {
  const h = hex.replace("#", "");
  if (h.length !== 6) return "236, 72, 153";
  const n = parseInt(h, 16);
  return `${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}`;
}

type CardFrameProps = {
  variant: SocialCardVariant;
  branding: SocialCardBranding;
  children: ReactNode;
  backgroundImage?: string;
  imageOverlay?: boolean;
  /** Soft pink/lavender card like SaaSBoomi reference */
  softLight?: boolean;
};

/** Isolated full-bleed frame — inline styles only for reliable PNG export. */
export function CardFrame({
  variant,
  branding,
  children,
  backgroundImage,
  imageOverlay = false,
  softLight = false,
}: CardFrameProps) {
  const ac = accentColor(branding);
  const dark = variant === "dark";
  const rgb = hexToRgb(ac);

  const baseBg = dark
    ? `linear-gradient(155deg, ${COLORS.navy} 0%, ${COLORS.navyMid} 45%, ${ac} 120%)`
    : softLight
      ? `linear-gradient(160deg, ${COLORS.pinkBg} 0%, ${COLORS.white} 40%, ${COLORS.pinkBgMid} 100%)`
      : COLORS.white;

  return (
    <div
      data-social-card-export
      style={{
        position: "relative",
        width: "100%",
        height: "100%",
        overflow: "hidden",
        isolation: "isolate",
        fontFamily: CARD_FONT,
        color: dark ? COLORS.white : "#111827",
        background: baseBg,
        boxSizing: "border-box",
      }}
    >
      {dark && !backgroundImage ? (
        <>
          <div
            style={{
              position: "absolute",
              right: -120,
              bottom: -80,
              width: 520,
              height: 520,
              borderRadius: "50%",
              background: `radial-gradient(circle, ${ac}55 0%, transparent 70%)`,
              pointerEvents: "none",
            }}
          />
          <div
            style={{
              position: "absolute",
              left: -80,
              top: 200,
              width: 360,
              height: 360,
              borderRadius: "50%",
              background: `radial-gradient(circle, ${COLORS.purpleLight}33 0%, transparent 70%)`,
              pointerEvents: "none",
            }}
          />
        </>
      ) : null}
      {!dark && softLight ? (
        <>
          {[
            { top: 120, right: 80, size: 10, color: ac },
            { top: 200, right: 140, size: 6, color: COLORS.orange },
            { top: 280, right: 60, size: 8, color: ac },
            { top: 380, right: 120, size: 5, color: COLORS.orange },
            { top: 480, right: 90, size: 7, color: ac },
            { top: 160, right: 200, size: 4, color: `rgba(${rgb},0.4)` },
            { top: 340, right: 180, size: 4, color: `rgba(${rgb},0.35)` },
          ].map((d, i) => (
            <div
              key={i}
              style={{
                position: "absolute",
                top: d.top,
                right: d.right,
                width: d.size,
                height: d.size,
                borderRadius: "50%",
                background: d.color,
                pointerEvents: "none",
              }}
            />
          ))}
          <div
            style={{
              position: "absolute",
              right: 100,
              top: 240,
              width: 60,
              height: 2,
              borderRadius: 2,
              background: `rgba(${rgb},0.25)`,
              transform: "rotate(-25deg)",
              pointerEvents: "none",
            }}
          />
          <div
            style={{
              position: "absolute",
              right: 70,
              top: 420,
              width: 40,
              height: 2,
              borderRadius: 2,
              background: `rgba(251,113,133,0.35)`,
              transform: "rotate(15deg)",
              pointerEvents: "none",
            }}
          />
        </>
      ) : !dark ? (
        <div
          style={{
            position: "absolute",
            inset: 0,
            backgroundImage:
              "linear-gradient(rgba(124,58,237,0.04) 1px, transparent 1px), linear-gradient(90deg, rgba(124,58,237,0.04) 1px, transparent 1px)",
            backgroundSize: "48px 48px",
            pointerEvents: "none",
          }}
        />
      ) : null}
      {backgroundImage && imageOverlay ? (
        <>
          <img
            src={backgroundImage}
            alt=""
            crossOrigin="anonymous"
            style={{
              position: "absolute",
              inset: 0,
              width: "100%",
              height: "100%",
              objectFit: "cover",
              objectPosition: "center",
            }}
          />
          <div
            style={{
              position: "absolute",
              inset: 0,
              background: `linear-gradient(180deg, rgba(15,23,42,0.88) 0%, rgba(15,23,42,0.92) 50%, rgba(30,27,75,0.95) 100%)`,
            }}
          />
        </>
      ) : null}
      <div
        style={{
          position: "relative",
          zIndex: 2,
          display: "flex",
          flexDirection: "column",
          height: "100%",
          padding: "72px",
          boxSizing: "border-box",
        }}
      >
        {children}
      </div>
    </div>
  );
}

export function EventBrand({
  name,
  dark = true,
  accent,
}: {
  name: string;
  dark?: boolean;
  accent?: string;
}) {
  const ac = accent || COLORS.purple;
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
      <div
        style={{
          width: 36,
          height: 36,
          borderRadius: 8,
          background: `linear-gradient(135deg, ${ac}, ${COLORS.navyMid})`,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          color: "#fff",
          fontSize: 14,
          fontWeight: 800,
        }}
      >
        {(name || "E").charAt(0).toUpperCase()}
      </div>
      <span
        style={{
          fontSize: 22,
          fontWeight: 700,
          letterSpacing: "-0.02em",
          color: dark ? "rgba(255,255,255,0.95)" : COLORS.pinkDark,
        }}
      >
        {name || "Event"}
      </span>
    </div>
  );
}

export function SpeakerAvatar({
  name,
  photoUrl,
  accent,
  size = 120,
}: {
  name: string;
  photoUrl?: string;
  accent: string;
  size?: number;
}) {
  const initial = (name || "S").charAt(0).toUpperCase();
  const src = photoUrl?.trim() || "";
  return (
    <div
      style={{
        width: size,
        height: size,
        borderRadius: "50%",
        overflow: "hidden",
        margin: "0 auto",
        border: `3px solid ${COLORS.white}`,
        boxShadow: `0 4px 20px rgba(0,0,0,0.12), 0 0 0 2px ${accent}33`,
        background: `linear-gradient(145deg, ${accent}, #be185d)`,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        color: "#fff",
        fontSize: size * 0.38,
        fontWeight: 800,
      }}
    >
      {src ? (
        <img
          src={src}
          alt=""
          crossOrigin="anonymous"
          style={{ width: "100%", height: "100%", objectFit: "cover" }}
        />
      ) : (
        initial
      )}
    </div>
  );
}

export function Cta({
  label,
  color,
  large = false,
}: {
  label: string;
  color: string;
  large?: boolean;
}) {
  return (
    <div
      style={{
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        padding: large ? "20px 48px" : "18px 40px",
        borderRadius: 14,
        background: color,
        color: "#fff",
        fontSize: large ? 26 : 24,
        fontWeight: 700,
        boxShadow: `0 8px 28px ${color}55`,
        alignSelf: "flex-start",
      }}
    >
      {label}
    </div>
  );
}

export function MetaLine({ text, dark = true }: { text: string; dark?: boolean }) {
  if (!text) return null;
  return (
    <p
      style={{
        margin: "16px 0 0",
        fontSize: 24,
        lineHeight: 1.4,
        color: dark ? COLORS.muted : "#6b7280",
      }}
    >
      {text}
    </p>
  );
}

export function Headline({
  children,
  size = "lg",
  light = false,
  accent,
}: {
  children: ReactNode;
  size?: "lg" | "xl" | "hero";
  light?: boolean;
  accent?: string;
}) {
  const sizes = { lg: 52, xl: 64, hero: 72 };
  return (
    <h1
      style={{
        margin: "40px 0 0",
        fontSize: sizes[size],
        fontWeight: 800,
        lineHeight: 1.08,
        letterSpacing: "-0.03em",
        color: light ? accent || COLORS.pinkDark : "#fff",
      }}
    >
      {children}
    </h1>
  );
}

export function Subhead({ children, dark = true }: { children: ReactNode; dark?: boolean }) {
  return (
    <p
      style={{
        margin: "16px 0 0",
        fontSize: 26,
        lineHeight: 1.4,
        color: dark ? "rgba(255,255,255,0.88)" : "#4b5563",
        fontWeight: 500,
        maxWidth: 720,
      }}
    >
      {children}
    </p>
  );
}

export function Spacer() {
  return <div style={{ flex: 1 }} />;
}

/** Only use cover images that look like photos (not landing page screenshots). */
export function pickBackgroundImage(url?: string): string | undefined {
  if (!url?.trim()) return undefined;
  const u = url.toLowerCase();
  if (
    u.includes("screenshot") ||
    u.includes("landing") ||
    u.includes(".svg") ||
    u.includes("placeholder") ||
    u.includes("thumbnail") ||
    u.includes("preview")
  ) {
    return undefined;
  }
  if (/\.(jpe?g|png|webp)(\?|#|$)/i.test(url)) {
    return url;
  }
  return undefined;
}

export function resolveSpeakers(
  contentItems: { title?: string; subtitle?: string; image?: string }[] | undefined,
  eventSpeakers: { name?: string; title?: string; photo_url?: string; image?: string }[] | undefined,
  count = 4,
) {
  const fromContent = (contentItems || []).map((it) => ({
    name: it.title || "",
    title: it.subtitle || "",
    photo_url: it.image || "",
  }));
  const fromEvent = (eventSpeakers || []).map((s) => ({
    name: s.name || "",
    title: s.title || "",
    photo_url: s.photo_url || s.image || "",
  }));
  const merged = [...fromContent.filter((s) => s.name), ...fromEvent.filter((s) => s.name)];
  const seen = new Set<string>();
  const unique = merged.filter((s) => {
    const key = s.name.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return unique.slice(0, count);
}
