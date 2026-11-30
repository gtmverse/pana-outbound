import { useId, type CSSProperties, type ReactNode } from "react";
import type { SignatureBanner, SignatureBannerCopy, SignatureBannerPaint } from "@/lib/signatureBanners";
import { signatureBannerCopy, signatureBannerPaint } from "@/lib/signatureBanners";

const FONT = "Inter, Arial, Helvetica, sans-serif";
const WIDTH = 560;

function Arrow({ color, size = 20 }: { color: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden>
      <path
        d="M4.5 12h14.5M13.5 6.5 19.5 12l-6 5.5"
        stroke={color}
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function MicMark() {
  return (
    <svg width="92" height="72" viewBox="0 0 92 72" aria-hidden>
      <path
        d="M38 14c8 2 16 10 18 20"
        fill="none"
        stroke="#9eb0ff"
        strokeWidth="5"
        strokeLinecap="round"
      />
      <path
        d="M44 8c14 4 26 18 28 34"
        fill="none"
        stroke="#5b74f6"
        strokeWidth="6"
        strokeLinecap="round"
      />
      <path
        d="M50 2c18 6 34 24 36 44"
        fill="none"
        stroke="#3c57e8"
        strokeWidth="7"
        strokeLinecap="round"
      />
      <rect x="8" y="16" width="22" height="34" rx="11" fill="#f4f5fb" />
      <rect x="14" y="48" width="10" height="8" fill="#f4f5fb" />
      <path d="M8 58h28" stroke="#f4f5fb" strokeWidth="3" strokeLinecap="round" />
      <path d="M16 22h6M16 28h6M16 34h6" stroke="#c5c8dc" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}

function InstagramMark() {
  const id = `ig-${useId().replace(/:/g, "")}`;
  return (
    <svg width="46" height="46" viewBox="0 0 46 46" aria-hidden>
      <defs>
        <linearGradient id={id} x1="0" y1="46" x2="46" y2="0">
          <stop offset="0" stopColor="#f9ce34" />
          <stop offset="0.45" stopColor="#ee2a7b" />
          <stop offset="1" stopColor="#6228d7" />
        </linearGradient>
      </defs>
      <rect width="46" height="46" rx="12" fill={`url(#${id})`} />
      <rect x="13" y="13" width="20" height="20" rx="6" fill="none" stroke="#fff" strokeWidth="2" />
      <circle cx="23" cy="23" r="5" fill="none" stroke="#fff" strokeWidth="2" />
      <circle cx="30.2" cy="15.8" r="1.5" fill="#fff" />
    </svg>
  );
}

function Shell({
  href,
  interactive,
  style,
  children,
}: {
  href: string;
  interactive: boolean;
  style: CSSProperties;
  children: ReactNode;
}) {
  if (!interactive) {
    return <div style={style}>{children}</div>;
  }
  return (
    <a href={href} style={style}>
      {children}
    </a>
  );
}

function RoutineBanner({
  copy,
  href,
  interactive,
  paint,
}: {
  copy: SignatureBannerCopy;
  href: string;
  interactive: boolean;
  paint: SignatureBannerPaint;
}) {
  return (
    <Shell
      href={href}
      interactive={interactive}
      style={{
        width: WIDTH,
        height: 86,
        boxSizing: "border-box",
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 16,
        padding: "12px 14px 12px 22px",
        background: paint.background,
        textDecoration: "none",
        fontFamily: FONT,
      }}
    >
      <span style={{ minWidth: 0 }}>
        <span style={{ display: "block", color: paint.ink, fontSize: 18, fontWeight: 500, lineHeight: 1.25 }}>
          {copy.headline}
        </span>
        <span style={{ display: "block", marginTop: 2, color: paint.ink, fontSize: 18, fontWeight: 500, lineHeight: 1.25 }}>
          {copy.subline}
        </span>
      </span>
      <span
        style={{
          width: 58,
          height: 58,
          flexShrink: 0,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: paint.accent,
        }}
      >
        <Arrow color={paint.buttonInk} size={22} />
      </span>
    </Shell>
  );
}

function CalendarBanner({
  copy,
  href,
  interactive,
  paint,
}: {
  copy: SignatureBannerCopy;
  href: string;
  interactive: boolean;
  paint: SignatureBannerPaint;
}) {
  return (
    <Shell
      href={href}
      interactive={interactive}
      style={{
        width: WIDTH,
        height: 68,
        boxSizing: "border-box",
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 16,
        padding: "0 16px 0 22px",
        backgroundColor: paint.background,
        backgroundImage: `linear-gradient(${paint.grid} 1px, transparent 1px), linear-gradient(90deg, ${paint.grid} 1px, transparent 1px)`,
        backgroundSize: "24px 24px",
        textDecoration: "none",
        fontFamily: FONT,
      }}
    >
      <span
        style={{
          minWidth: 0,
          color: paint.ink,
          fontSize: 16,
          fontWeight: 500,
          lineHeight: 1.3,
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
        }}
      >
        {copy.headline}
      </span>
      <span
        style={{
          width: 44,
          height: 36,
          flexShrink: 0,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          borderRadius: 8,
          background: paint.accent,
        }}
      >
        <Arrow color={paint.buttonInk} size={18} />
      </span>
    </Shell>
  );
}

function PodcastBanner({
  copy,
  href,
  interactive,
  paint,
}: {
  copy: SignatureBannerCopy;
  href: string;
  interactive: boolean;
  paint: SignatureBannerPaint;
}) {
  return (
    <Shell
      href={href}
      interactive={interactive}
      style={{
        width: WIDTH,
        height: 108,
        boxSizing: "border-box",
        display: "flex",
        alignItems: "center",
        gap: 8,
        padding: "14px 16px 14px 18px",
        borderRadius: 18,
        background: paint.background,
        textDecoration: "none",
        fontFamily: FONT,
      }}
    >
      <span style={{ flexShrink: 0, display: "flex" }}>
        <MicMark />
      </span>
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{ display: "block", color: paint.ink, fontSize: 20, fontWeight: 600, lineHeight: 1.2 }}>
          {copy.headline}
        </span>
        <span style={{ display: "block", marginTop: 4, color: paint.muted, fontSize: 14, fontWeight: 400, lineHeight: 1.3 }}>
          {copy.subline}
        </span>
        <span style={{ display: "block", marginTop: 2, color: paint.muted, fontSize: 14, fontWeight: 400, lineHeight: 1.3 }}>
          {copy.detail}
        </span>
      </span>
      <span
        style={{
          width: 58,
          height: 58,
          flexShrink: 0,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          borderRadius: 14,
          background: paint.accent,
        }}
      >
        <Arrow color={paint.buttonInk} size={22} />
      </span>
    </Shell>
  );
}

function InstagramBanner({
  copy,
  href,
  interactive,
  paint,
}: {
  copy: SignatureBannerCopy;
  href: string;
  interactive: boolean;
  paint: SignatureBannerPaint;
}) {
  return (
    <Shell
      href={href}
      interactive={interactive}
      style={{
        width: WIDTH,
        height: 80,
        boxSizing: "border-box",
        display: "flex",
        alignItems: "center",
        gap: 14,
        padding: "0 22px",
        background: `linear-gradient(90deg, ${paint.background} 0%, ${paint.grid} 52%, ${paint.accent} 100%)`,
        textDecoration: "none",
        fontFamily: FONT,
      }}
    >
      <span style={{ flexShrink: 0, display: "flex" }}>
        <InstagramMark />
      </span>
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{ display: "block", color: paint.ink, fontSize: 18, fontWeight: 600, lineHeight: 1.25 }}>
          {copy.headline}
        </span>
        <span style={{ display: "block", marginTop: 2, color: paint.ink, fontSize: 16, fontWeight: 500, lineHeight: 1.25 }}>
          {copy.subline}
        </span>
      </span>
      <span style={{ flexShrink: 0, display: "flex" }}>
        <Arrow color={paint.ink} size={26} />
      </span>
    </Shell>
  );
}

function UpgradeBanner({
  copy,
  href,
  interactive,
  paint,
}: {
  copy: SignatureBannerCopy;
  href: string;
  interactive: boolean;
  paint: SignatureBannerPaint;
}) {
  return (
    <Shell
      href={href}
      interactive={interactive}
      style={{
        width: WIDTH,
        height: 104,
        boxSizing: "border-box",
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 16,
        padding: "16px 22px",
        borderRadius: 22,
        background: paint.background,
        textDecoration: "none",
        fontFamily: FONT,
      }}
    >
      <span style={{ minWidth: 0 }}>
        <span style={{ display: "block", color: paint.ink, fontSize: 18, fontWeight: 500, lineHeight: 1.3 }}>
          {copy.headline}
        </span>
        <span style={{ display: "block", marginTop: 4, color: paint.muted, fontSize: 15, fontWeight: 400, lineHeight: 1.3 }}>
          {copy.subline}
        </span>
      </span>
      <span
        style={{
          flexShrink: 0,
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          minWidth: 148,
          height: 48,
          padding: "0 22px",
          borderRadius: 999,
          border: `1.5px solid ${paint.accent}`,
          background: paint.background,
          boxShadow: `0 0 16px ${paint.accent}`,
          color: paint.ink,
          fontSize: 16,
          fontWeight: 500,
        }}
      >
        {copy.cta}
      </span>
    </Shell>
  );
}

export function SignatureBannerArt({
  banner,
  headline,
  subline,
  detail,
  cta,
  link,
  colors,
  interactive = true,
}: {
  banner: SignatureBanner;
  headline?: string;
  subline?: string;
  detail?: string;
  cta?: string;
  link?: string;
  colors?: Partial<SignatureBannerPaint> | null;
  interactive?: boolean;
}) {
  const copy = signatureBannerCopy(banner, { headline, subline, detail, cta });
  const paint = signatureBannerPaint(banner, colors);
  const href = link?.trim() || "#";
  if (banner.id === "banner-routine") return <RoutineBanner copy={copy} href={href} interactive={interactive} paint={paint} />;
  if (banner.id === "banner-calendar") return <CalendarBanner copy={copy} href={href} interactive={interactive} paint={paint} />;
  if (banner.id === "banner-podcast") return <PodcastBanner copy={copy} href={href} interactive={interactive} paint={paint} />;
  if (banner.id === "banner-instagram") return <InstagramBanner copy={copy} href={href} interactive={interactive} paint={paint} />;
  return <UpgradeBanner copy={copy} href={href} interactive={interactive} paint={paint} />;
}
