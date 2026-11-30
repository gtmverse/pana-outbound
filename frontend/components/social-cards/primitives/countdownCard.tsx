// @ts-nocheck
import type { ReactNode } from "react";
import type { SocialCardBranding } from "@/lib/social-cards/types";
import { CARD_FONT, COLORS, accentColor, pickBackgroundImage } from "./cardFrame";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function formatDisplayDates(raw?: string): string {
  if (!raw?.trim()) return "";
  const iso = /(\d{4})-(\d{2})-(\d{2})/g;
  const matches = [...raw.matchAll(iso)];
  if (matches.length === 0) return raw;

  const fmt = (y: string, m: string, d: string) => {
    const mi = parseInt(m, 10) - 1;
    return `${MONTHS[mi] || m} ${parseInt(d, 10)}, ${y}`;
  };

  if (matches.length === 1) {
    const [, y, m, d] = matches[0];
    return fmt(y, m, d);
  }

  const [, y1, m1, d1] = matches[0];
  const [, y2, m2, d2] = matches[1];
  if (y1 === y2 && m1 === m2) {
    return `${MONTHS[parseInt(m1, 10) - 1]} ${parseInt(d1, 10)} – ${parseInt(d2, 10)}, ${y1}`;
  }
  return `${MONTHS[parseInt(m1, 10) - 1]} ${parseInt(d1, 10)} – ${MONTHS[parseInt(m2, 10) - 1]} ${parseInt(d2, 10)}, ${y2}`;
}

export function parseCountdownNumber(content: {
  countdown_days?: string;
  countdown_label?: string;
  headline?: string;
}): string {
  if (content.countdown_days?.trim()) return content.countdown_days.trim();
  const src = content.countdown_label || content.headline || "3";
  const m = src.match(/(\d+)/);
  return m ? m[1] : "3";
}

function CalendarIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden>
      <rect x="3" y="5" width="18" height="16" rx="2" stroke="currentColor" strokeWidth="1.8" />
      <path d="M3 9h18M8 3v4M16 3v4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

function PinIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path
        d="M12 21s7-4.5 7-11a7 7 0 10-14 0c0 6.5 7 11 7 11z"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <circle cx="12" cy="10" r="2.5" stroke="currentColor" strokeWidth="1.8" />
    </svg>
  );
}

type CountdownFrameProps = {
  branding: SocialCardBranding;
  children: ReactNode;
  coverImage?: string;
};

/** Cinematic dark frame with bokeh — countdown / last-call hero cards. */
export function CountdownFrame({ branding, children, coverImage }: CountdownFrameProps) {
  const ac = accentColor(branding);
  const photo = pickBackgroundImage(coverImage);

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
        color: COLORS.white,
        background: `linear-gradient(180deg, #0a0f1e 0%, ${COLORS.navy} 50%, #0c1222 100%)`,
        boxSizing: "border-box",
      }}
    >
      {photo ? (
        <>
          <img
            src={photo}
            alt=""
            crossOrigin="anonymous"
            style={{
              position: "absolute",
              inset: "-10%",
              width: "120%",
              height: "120%",
              objectFit: "cover",
              filter: "blur(6px) brightness(0.35) saturate(0.9)",
            }}
          />
          <div
            style={{
              position: "absolute",
              inset: 0,
              background: "linear-gradient(180deg, rgba(10,15,30,0.75) 0%, rgba(15,23,42,0.88) 100%)",
            }}
          />
        </>
      ) : null}

      {/* Bokeh lights */}
      {[
        { top: "8%", left: "15%", w: 180, color: "59,130,246", o: 0.35 },
        { top: "55%", left: "8%", w: 120, color: "124,58,237", o: 0.25 },
        { top: "20%", right: "12%", w: 200, color: "99,102,241", o: 0.3 },
        { top: "70%", right: "20%", w: 140, color: "59,130,246", o: 0.2 },
        { top: "40%", left: "45%", w: 90, color: "124,58,237", o: 0.15 },
      ].map((b, i) => (
        <div
          key={i}
          style={{
            position: "absolute",
            top: b.top,
            left: b.left,
            right: b.right,
            width: b.w,
            height: b.w,
            borderRadius: "50%",
            background: `radial-gradient(circle, rgba(${b.color},${b.o}) 0%, transparent 70%)`,
            pointerEvents: "none",
          }}
        />
      ))}

      {/* Light streak */}
      <div
        style={{
          position: "absolute",
          top: "30%",
          left: "-20%",
          width: "140%",
          height: 2,
          background: `linear-gradient(90deg, transparent, ${ac}44, #3b82f644, transparent)`,
          transform: "rotate(-8deg)",
          pointerEvents: "none",
        }}
      />

      <div
        style={{
          position: "relative",
          zIndex: 2,
          display: "flex",
          flexDirection: "column",
          height: "100%",
          padding: "64px 72px 72px",
          boxSizing: "border-box",
        }}
      >
        {children}
      </div>
    </div>
  );
}

export function CountdownRing({
  number,
  unit,
  accent,
  unitNode,
}: {
  number: ReactNode;
  unit: ReactNode;
  accent: string;
  unitNode?: ReactNode;
}) {
  return (
    <div style={{ position: "relative", width: 320, height: 320, margin: "0 auto" }}>
      <div
        style={{
          position: "absolute",
          inset: -24,
          borderRadius: "50%",
          background: `radial-gradient(circle, ${accent}44 0%, transparent 65%)`,
        }}
      />
      <div
        style={{
          position: "absolute",
          inset: 0,
          borderRadius: "50%",
          padding: 5,
          background: `linear-gradient(135deg, #3b82f6 0%, ${accent} 50%, #6366f1 100%)`,
          boxShadow: `0 0 48px ${accent}66, 0 0 96px #3b82f633`,
        }}
      >
        <div
          style={{
            width: "100%",
            height: "100%",
            borderRadius: "50%",
            background: "rgba(10,15,30,0.85)",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <span
            style={{
              fontSize: 120,
              fontWeight: 900,
              lineHeight: 1,
              letterSpacing: "-0.04em",
              color: "#fff",
              textShadow: `0 0 40px ${accent}88`,
            }}
          >
            {number}
          </span>
          <span
            style={{
              marginTop: 4,
              fontSize: 28,
              fontWeight: 800,
              letterSpacing: "0.12em",
              textTransform: "uppercase",
              color: "rgba(255,255,255,0.95)",
            }}
          >
            {unitNode || unit}
          </span>
        </div>
      </div>
    </div>
  );
}

export function MetaIconRow({ icon, text }: { icon: "calendar" | "pin"; text: string }) {
  if (!text) return null;
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        gap: 12,
        marginTop: 14,
        color: "rgba(255,255,255,0.88)",
        fontSize: 22,
        fontWeight: 500,
      }}
    >
      <span style={{ opacity: 0.9, display: "flex" }}>
        {icon === "calendar" ? <CalendarIcon /> : <PinIcon />}
      </span>
      <span>{text}</span>
    </div>
  );
}

export function CenteredCta({ label, color }: { label: string; color: string }) {
  return (
    <div style={{ textAlign: "center", width: "100%", marginTop: 8 }}>
      <div
        style={{
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          padding: "20px 56px",
          borderRadius: 14,
          background: `linear-gradient(135deg, ${color}, #6366f1)`,
          color: "#fff",
          fontSize: 26,
          fontWeight: 700,
          boxShadow: `0 12px 32px ${color}66, 0 4px 12px rgba(0,0,0,0.3)`,
        }}
      >
        {label}
      </div>
    </div>
  );
}
