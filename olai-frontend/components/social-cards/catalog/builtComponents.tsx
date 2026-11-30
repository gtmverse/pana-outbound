// @ts-nocheck
/** Catalog-facing components — JSON props in, inline styles out. */
import type { CSSProperties } from "react";
import BgPhotoFullBleed from "@/components/social-cards/ui/backgrounds/BgPhotoFullBleed";
import BgGradientBottomDark from "@/components/social-cards/ui/backgrounds/BgGradientBottomDark";
import BgGradientTopWhite from "@/components/social-cards/ui/backgrounds/BgGradientTopWhite";
import BrandRowLight from "@/components/social-cards/ui/brand/BrandRowLight";
import CtaBottomLeft from "@/components/social-cards/ui/cta/CtaBottomLeft";
import CtaBottomCenter from "@/components/social-cards/ui/cta/CtaBottomCenter";
import CtaPrimary from "@/components/social-cards/ui/cta/CtaPrimary";
import SubheadLight from "@/components/social-cards/ui/typography/SubheadLight";
import { COLORS, CARD_FONT } from "@/components/social-cards/ui/tokens";
import { CountdownRing, MetaIconRow } from "@/components/social-cards/primitives/countdownCard";
import { formatDisplayDates } from "@/components/social-cards/ui/utils/dateFormatter";
import { accentGradientWash } from "@/lib/social-cards/accentGradient";
import { withStyleProps, resolveFontFamily } from "./withStyleProps";

export function CatalogPlaceholder({ component, text }: { component: string; text?: string }) {
  return (
    <div
      style={{
        padding: 8,
        border: "1px dashed #cbd5e1",
        borderRadius: 8,
        fontSize: 12,
        color: "#64748b",
        fontFamily: CARD_FONT,
      }}
    >
      [{component}]{text ? `: ${text}` : ""}
    </div>
  );
}

export function HeadlineHeroLight(props: Record<string, unknown>) {
  const align = props.textAlign === "center" ? "center" : "left";
  const style = withStyleProps(
    {
      margin: "32px 0 0",
      maxWidth: align === "center" ? 920 : 900,
      fontSize: 60,
      fontWeight: 800,
      lineHeight: 1.06,
      letterSpacing: "-0.035em",
      color: COLORS.ink,
      textAlign: align,
      fontFamily: resolveFontFamily(props.fontFamily, CARD_FONT),
    },
    props,
  );
  return <h1 style={style}>{String(props.text ?? "")}</h1>;
}

export function HeadlineHeroDark(props: Record<string, unknown>) {
  const style = withStyleProps(
    {
      margin: "32px 0 0",
      fontSize: 72,
      fontWeight: 800,
      lineHeight: 1.05,
      color: "#ffffff",
      fontFamily: resolveFontFamily(props.fontFamily, CARD_FONT),
    },
    props,
  );
  return <h1 style={style}>{String(props.text ?? "")}</h1>;
}

export function SubheadLightCatalog(props: Record<string, unknown>) {
  const align = props.textAlign === "center" ? "center" : "left";
  return (
    <SubheadLight
      value={String(props.text ?? "")}
      align={align}
      editable={false}
    />
  );
}

export function SubheadDark(props: Record<string, unknown>) {
  const style = withStyleProps(
    {
      margin: "16px 0 0",
      fontSize: 28,
      fontWeight: 500,
      lineHeight: 1.38,
      color: "rgba(255,255,255,0.85)",
      fontFamily: CARD_FONT,
    },
    props,
  );
  return <p style={style}>{String(props.text ?? "")}</p>;
}

export function BrandRowLightCatalog(props: Record<string, unknown>) {
  return (
    <BrandRowLight
      eventName={String(props.eventName ?? props.text ?? "Event")}
      accent={String(props.accent ?? "#7c3aed")}
      centered={props.textAlign === "center"}
    />
  );
}

export function BrandRowDark(props: Record<string, unknown>) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
      <div
        style={{
          width: 44,
          height: 44,
          borderRadius: 12,
          background: String(props.accent ?? "#7c3aed"),
          color: "#fff",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          fontWeight: 800,
          fontSize: 18,
        }}
      >
        {(String(props.eventName ?? "E") || "E")[0]?.toUpperCase()}
      </div>
      <span style={{ fontSize: 26, fontWeight: 700, color: "#fff" }}>
        {String(props.eventName ?? "Event")}
      </span>
    </div>
  );
}

export function EyebrowText(props: Record<string, unknown>) {
  const style = withStyleProps(
    {
      fontSize: 14,
      fontWeight: 700,
      letterSpacing: "0.12em",
      textTransform: "uppercase",
      color: String(props.color ?? "#10b981"),
      fontFamily: CARD_FONT,
    },
    props,
  );
  return <p style={style}>{String(props.text ?? "")}</p>;
}

export function BgPhotoFullBleedCatalog(props: Record<string, unknown>) {
  return (
    <BgPhotoFullBleed
      src={String(props.src ?? "")}
      position={String(props.objectPosition ?? "center 62%")}
    />
  );
}

export function BgGradientBottomDarkCatalog(props: Record<string, unknown>) {
  const opacity = typeof props.opacity === "number" ? props.opacity : 0.85;
  return (
    <div
      aria-hidden
      style={{
        position: "absolute",
        inset: 0,
        zIndex: 1,
        background: `linear-gradient(180deg, transparent 30%, rgba(15,23,42,${opacity}) 100%)`,
        pointerEvents: "none",
      }}
    />
  );
}

export function BgGradientTopWhiteCatalog() {
  return <BgGradientTopWhite />;
}

export function BgSolidColor(props: Record<string, unknown>) {
  return (
    <div
      aria-hidden
      style={{
        position: "absolute",
        inset: 0,
        zIndex: 0,
        backgroundColor: String(props.backgroundColor ?? "#ffffff"),
      }}
    />
  );
}

/** Soft accent wash — matches FrameLightGradient. */
export function BgAccentGradient(props: Record<string, unknown>) {
  const accent = String(props.accent ?? "#7c3aed");
  const strong = props.strong === true || props.variant === "bold";
  const wash = accentGradientWash(accent, strong);
  return (
    <>
      <div
        aria-hidden
        style={{
          position: "absolute",
          inset: 0,
          zIndex: 0,
          background: wash,
        }}
      />
      <div
        aria-hidden
        style={{
          position: "absolute",
          right: -80,
          bottom: -80,
          width: 400,
          height: 400,
          borderRadius: "50%",
          background: `radial-gradient(circle, ${accent}33 0%, transparent 70%)`,
          pointerEvents: "none",
          zIndex: 0,
        }}
      />
    </>
  );
}

export function CtaBottomLeftCatalog(props: Record<string, unknown>) {
  return (
    <CtaBottomLeft
      label={String(props.label ?? "Register Now")}
      accent={String(props.backgroundColor ?? props.accent ?? "#7c3aed")}
    />
  );
}

export function CtaBottomCenterCatalog(props: Record<string, unknown>) {
  return (
    <CtaBottomCenter
      label={String(props.label ?? "Register Now")}
      accent={String(props.backgroundColor ?? props.accent ?? "#7c3aed")}
    />
  );
}

export function CtaPrimaryCatalog(props: Record<string, unknown>) {
  return (
    <CtaPrimary
      label={String(props.label ?? "Register Now")}
      accent={String(props.backgroundColor ?? props.accent ?? "#7c3aed")}
      large={props.size === "large"}
    />
  );
}

export function MetaRowCalendar(props: Record<string, unknown>) {
  const style: CSSProperties = {
    display: "flex",
    gap: 16,
    fontSize: 18,
    color: String(props.color ?? COLORS.inkMuted),
    fontFamily: CARD_FONT,
  };
  return (
    <div style={style}>
      {props.date ? <span>{String(props.date)}</span> : null}
      {props.location ? <span>{String(props.location)}</span> : null}
    </div>
  );
}

export function AccentDivider(props: Record<string, unknown>) {
  return (
    <div
      style={{
        height: 2,
        width: props.width ? Number(props.width) : 64,
        backgroundColor: String(props.color ?? props.accent ?? "#7c3aed"),
        margin: "16px 0",
        alignSelf: props.textAlign === "center" ? "center" : "flex-start",
      }}
    />
  );
}

export function FooterNote(props: Record<string, unknown>) {
  const style = withStyleProps(
    {
      fontSize: 16,
      color: COLORS.inkMuted,
      textAlign: "center",
      fontFamily: CARD_FONT,
    },
    props,
  );
  return <p style={style}>{String(props.text ?? "")}</p>;
}

export function HeadlineXL(props: Record<string, unknown>) {
  const align = props.textAlign === "center" ? "center" : "left";
  const style = withStyleProps(
    {
      margin: 0,
      fontSize: 72,
      fontWeight: 800,
      lineHeight: 1.04,
      color: String(props.color ?? COLORS.ink),
      textAlign: align,
      fontFamily: CARD_FONT,
    },
    props,
  );
  return <h1 style={style}>{String(props.text ?? "")}</h1>;
}

export function BodyText(props: Record<string, unknown>) {
  const style = withStyleProps(
    {
      margin: "12px 0 0",
      fontSize: 22,
      lineHeight: 1.45,
      color: String(props.color ?? COLORS.inkMuted),
      fontFamily: CARD_FONT,
    },
    props,
  );
  return <p style={style}>{String(props.text ?? "")}</p>;
}

export function QuoteLarge(props: Record<string, unknown>) {
  return (
    <blockquote style={{ margin: 0, padding: 0 }}>
      <p
        style={{
          fontSize: 32,
          fontWeight: 600,
          lineHeight: 1.35,
          color: COLORS.ink,
          fontFamily: CARD_FONT,
        }}
      >
        &ldquo;{String(props.text ?? "")}&rdquo;
      </p>
      {props.author ? (
        <footer style={{ marginTop: 12, fontSize: 18, color: COLORS.inkMuted }}>
          — {String(props.author)}
          {props.role ? `, ${String(props.role)}` : ""}
        </footer>
      ) : null}
    </blockquote>
  );
}

export function CountdownNumberHuge(props: Record<string, unknown>) {
  return (
    <div
      style={{
        fontSize: 160,
        fontWeight: 900,
        lineHeight: 0.9,
        letterSpacing: "-0.04em",
        color: String(props.color ?? "#ffffff"),
        fontFamily: CARD_FONT,
      }}
    >
      {String(props.value ?? "3")}
    </div>
  );
}

export function CountdownLabel(props: Record<string, unknown>) {
  return (
    <div
      style={{
        marginTop: 8,
        fontSize: 28,
        fontWeight: 700,
        letterSpacing: "0.14em",
        textTransform: "uppercase",
        color: String(props.color ?? "rgba(255,255,255,0.9)"),
        fontFamily: CARD_FONT,
      }}
    >
      {String(props.text ?? "Days Left")}
    </div>
  );
}

export function UrgencyBadge(props: Record<string, unknown>) {
  return (
    <span
      style={{
        display: "inline-block",
        padding: "8px 16px",
        borderRadius: 999,
        fontSize: 14,
        fontWeight: 700,
        letterSpacing: "0.08em",
        textTransform: "uppercase",
        color: "#fff",
        backgroundColor: String(props.backgroundColor ?? "#ef4444"),
        fontFamily: CARD_FONT,
      }}
    >
      {String(props.text ?? "Limited seats")}
    </span>
  );
}

export function StatLine(props: Record<string, unknown>) {
  return (
    <p
      style={{
        margin: 0,
        fontSize: 20,
        fontWeight: 600,
        color: String(props.color ?? COLORS.inkMuted),
        fontFamily: CARD_FONT,
      }}
    >
      {String(props.text ?? "")}
    </p>
  );
}

export function StatNumber(props: Record<string, unknown>) {
  return (
    <div style={{ fontFamily: CARD_FONT }}>
      <div style={{ fontSize: 48, fontWeight: 800, color: COLORS.ink, lineHeight: 1 }}>
        {String(props.value ?? "")}
      </div>
      {props.label ? (
        <div style={{ marginTop: 4, fontSize: 16, color: COLORS.inkMuted }}>{String(props.label)}</div>
      ) : null}
    </div>
  );
}

export function MetaRowLocation(props: Record<string, unknown>) {
  return (
    <p style={{ margin: 0, fontSize: 18, color: COLORS.inkMuted, fontFamily: CARD_FONT }}>
      {String(props.text ?? "")}
    </p>
  );
}

export function BulletCheckList(props: Record<string, unknown>) {
  const items = Array.isArray(props.items) ? props.items : [];
  return (
    <ul style={{ margin: "16px 0 0", padding: 0, listStyle: "none", fontFamily: CARD_FONT }}>
      {items.map((item, i) => (
        <li
          key={i}
          style={{
            display: "flex",
            gap: 12,
            alignItems: "flex-start",
            marginBottom: 12,
            fontSize: 20,
            color: COLORS.ink,
          }}
        >
          <span style={{ color: "#22c55e", fontWeight: 700 }}>✓</span>
          <span>{String(item)}</span>
        </li>
      ))}
    </ul>
  );
}

export function BulletCheckItem(props: Record<string, unknown>) {
  return (
    <div style={{ display: "flex", gap: 12, fontSize: 20, color: COLORS.ink, fontFamily: CARD_FONT }}>
      <span style={{ color: "#22c55e", fontWeight: 700 }}>✓</span>
      <span>{String(props.text ?? "")}</span>
    </div>
  );
}

export function BgWarmOverlay(props: Record<string, unknown>) {
  const opacity = typeof props.opacity === "number" ? props.opacity : 0.35;
  return (
    <div
      aria-hidden
      style={{
        position: "absolute",
        inset: 0,
        zIndex: 1,
        background: `linear-gradient(180deg, rgba(251,191,36,${opacity * 0.4}) 0%, transparent 40%)`,
        pointerEvents: "none",
      }}
    />
  );
}

export function BgDotGridLight() {
  return (
    <div
      aria-hidden
      style={{
        position: "absolute",
        inset: 0,
        zIndex: 0,
        backgroundImage: "radial-gradient(#cbd5e1 1px, transparent 1px)",
        backgroundSize: "24px 24px",
        opacity: 0.5,
      }}
    />
  );
}

export function CtaGhost(props: Record<string, unknown>) {
  return (
    <button
      type="button"
      style={{
        padding: "14px 28px",
        borderRadius: 12,
        border: `2px solid ${String(props.color ?? "#7c3aed")}`,
        background: "transparent",
        color: String(props.color ?? "#7c3aed"),
        fontSize: 18,
        fontWeight: 700,
        fontFamily: CARD_FONT,
        cursor: "default",
      }}
    >
      {String(props.label ?? "Learn More")}
    </button>
  );
}

export function SpeakerRowHorizontal(props: Record<string, unknown>) {
  const src = String(props.imageUrl ?? props.src ?? "");
  return (
    <div style={{ display: "flex", gap: 16, alignItems: "center", fontFamily: CARD_FONT }}>
      {src ? (
        <img
          src={src}
          alt=""
          style={{ width: 64, height: 64, borderRadius: "50%", objectFit: "cover" }}
        />
      ) : (
        <div style={{ width: 64, height: 64, borderRadius: "50%", background: "#e2e8f0" }} />
      )}
      <div>
        <div style={{ fontSize: 22, fontWeight: 700, color: COLORS.ink }}>{String(props.name ?? "")}</div>
        <div style={{ fontSize: 16, color: COLORS.inkMuted }}>{String(props.title ?? "")}</div>
      </div>
    </div>
  );
}

export function AvatarCircleMD(props: Record<string, unknown>) {
  const src = String(props.src ?? "");
  return (
    <img
      src={src}
      alt={String(props.alt ?? "")}
      style={{ width: 72, height: 72, borderRadius: "50%", objectFit: "cover", display: "block" }}
    />
  );
}

/** Dark cinematic background with bokeh — countdown cards. */
export function BgCinematicDark(props: Record<string, unknown>) {
  const accent = String(props.accent ?? "#7c3aed");
  const orbs = [
    { top: "8%", left: "15%", size: 180, rgb: "59,130,246", opacity: 0.35 },
    { top: "55%", left: "8%", size: 120, rgb: "124,58,237", opacity: 0.25 },
    { top: "20%", right: "12%", size: 200, rgb: "99,102,241", opacity: 0.3 },
    { top: "70%", right: "20%", size: 140, rgb: "59,130,246", opacity: 0.2 },
  ];
  return (
    <>
      <div
        aria-hidden
        style={{
          position: "absolute",
          inset: 0,
          zIndex: 0,
          background: "linear-gradient(180deg, #0a0f1e 0%, #0f172a 50%, #0c1222 100%)",
        }}
      />
      {orbs.map((orb, i) => (
        <div
          key={i}
          aria-hidden
          style={{
            position: "absolute",
            top: orb.top,
            left: orb.left,
            right: (orb as { right?: string }).right,
            width: orb.size,
            height: orb.size,
            borderRadius: "50%",
            background: `radial-gradient(circle, rgba(${orb.rgb},${orb.opacity}) 0%, transparent 70%)`,
            pointerEvents: "none",
            zIndex: 0,
          }}
        />
      ))}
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
          pointerEvents: "none",
          zIndex: 0,
        }}
      />
    </>
  );
}

export function CountdownRingCatalog(props: Record<string, unknown>) {
  return (
    <CountdownRing
      number={String(props.value ?? "3")}
      unit={String(props.label ?? "DAYS LEFT")}
      accent={String(props.accent ?? "#7c3aed")}
    />
  );
}

export function MetaIconRowCatalog(props: Record<string, unknown>) {
  const icon = props.icon === "pin" ? "pin" : "calendar";
  const text = String(props.text ?? "");
  if (!text) return null;
  return <MetaIconRow icon={icon} text={text} />;
}

export function DateFormatterCatalog(props: Record<string, unknown>) {
  const raw = String(props.text ?? props.value ?? "");
  const formatted = formatDisplayDates(raw) || raw;
  if (!formatted) return null;
  return (
    <span style={{ fontFamily: CARD_FONT, fontSize: 18, color: COLORS.inkMuted }}>{formatted}</span>
  );
}

export function HeadlineLG(props: Record<string, unknown>) {
  const style = withStyleProps(
    {
      margin: "40px 0 0",
      fontSize: 52,
      fontWeight: 800,
      lineHeight: 1.08,
      letterSpacing: "-0.03em",
      color: String(props.color ?? COLORS.ink),
      textAlign: props.textAlign === "center" ? "center" : "left",
      fontFamily: CARD_FONT,
    },
    props,
  );
  return <h1 style={style}>{String(props.text ?? "")}</h1>;
}

export function SpeakerGridRow(props: Record<string, unknown>) {
  const items = Array.isArray(props.items) ? props.items : [];
  const accent = String(props.accent ?? "#7c3aed");
  return (
    <div
      style={{
        display: "flex",
        justifyContent: "space-between",
        gap: 20,
        marginTop: 48,
        width: "100%",
        fontFamily: CARD_FONT,
      }}
    >
      {items.slice(0, 4).map((item, i) => {
        const sp = item as Record<string, unknown>;
        const name = String(sp.name ?? "");
        const title = String(sp.title ?? "");
        const imageUrl = String(sp.imageUrl ?? sp.image ?? "");
        const initial = name.charAt(0).toUpperCase() || "?";
        return (
          <div key={i} style={{ flex: 1, textAlign: "center", minWidth: 0 }}>
            {imageUrl ? (
              <img
                src={imageUrl}
                alt=""
                style={{
                  width: 130,
                  height: 130,
                  borderRadius: "50%",
                  objectFit: "cover",
                  display: "block",
                  margin: "0 auto",
                  border: `4px solid ${accent}33`,
                }}
              />
            ) : (
              <div
                style={{
                  width: 130,
                  height: 130,
                  borderRadius: "50%",
                  margin: "0 auto",
                  background: `linear-gradient(135deg, ${accent}, #6366f1)`,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontSize: 44,
                  fontWeight: 800,
                  color: "#fff",
                }}
              >
                {initial}
              </div>
            )}
            <p
              style={{
                margin: "16px 0 0",
                fontSize: 20,
                fontWeight: 700,
                color: "#1f2937",
                lineHeight: 1.25,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {name}
            </p>
            {title ? (
              <p style={{ margin: "4px 0 0", fontSize: 15, color: COLORS.inkMuted }}>{title}</p>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

/** Navy → indigo dark wash for announcement / agenda / venue cards. */
export function BgDarkGradient(props: Record<string, unknown>) {
  const accent = String(props.accent ?? "#7c3aed");
  return (
    <div
      aria-hidden
      style={{
        position: "absolute",
        inset: 0,
        zIndex: 0,
        background: `linear-gradient(165deg, #0a0f1e 0%, #0f172a 45%, #1e1b4b 100%)`,
        boxShadow: `inset 0 -120px 120px -80px ${accent}33`,
      }}
    />
  );
}

export function VenuePinGraphic(props: Record<string, unknown>) {
  const accent = String(props.accent ?? "#7c3aed");
  return (
    <div
      style={{
        marginTop: 48,
        width: 120,
        height: 120,
        borderRadius: 24,
        background: `linear-gradient(135deg, ${accent}, #1e3a8a)`,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        fontSize: 56,
        flexShrink: 0,
      }}
      aria-hidden
    >
      📍
    </div>
  );
}

export function VenueAddressBlock(props: Record<string, unknown>) {
  return (
    <p
      style={{
        margin: "16px 0 0",
        fontSize: 26,
        lineHeight: 1.4,
        color: "rgba(255,255,255,0.85)",
        fontWeight: 500,
        fontFamily: CARD_FONT,
      }}
    >
      {String(props.text ?? props.address ?? "")}
    </p>
  );
}

export function NumberBadge(props: Record<string, unknown>) {
  const accent = String(props.accent ?? props.color ?? "#7c3aed");
  return (
    <div
      style={{
        width: 72,
        height: 72,
        borderRadius: 12,
        background: accent,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        fontSize: 22,
        fontWeight: 800,
        color: "#fff",
        flexShrink: 0,
        fontFamily: CARD_FONT,
      }}
    >
      {String(props.value ?? props.number ?? "1")}
    </div>
  );
}

export function AgendaDayRow(props: Record<string, unknown>) {
  const accent = String(props.accent ?? "#7c3aed");
  const showBorder = props.showBorder !== false;
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: 24,
        padding: "20px 0",
        borderBottom: showBorder ? "1px solid rgba(255,255,255,0.12)" : undefined,
        fontFamily: CARD_FONT,
      }}
    >
      <NumberBadge value={props.dayNumber ?? props.number ?? "1"} accent={accent} />
      <div style={{ minWidth: 0 }}>
        <p style={{ margin: 0, fontSize: 28, fontWeight: 700, color: "#fff" }}>
          {String(props.title ?? "")}
        </p>
        {props.subtitle ? (
          <p style={{ margin: "6px 0 0", fontSize: 20, color: "rgba(255,255,255,0.65)" }}>
            {String(props.subtitle)}
          </p>
        ) : null}
      </div>
    </div>
  );
}

export function AgendaTimeline(props: Record<string, unknown>) {
  const items = Array.isArray(props.items) ? props.items : [];
  const accent = String(props.accent ?? "#7c3aed");
  const rows =
    items.length > 0
      ? items.slice(0, 4)
      : [
          { title: "Day 1", subtitle: "Keynotes & panels" },
          { title: "Day 2", subtitle: "Workshops & demos" },
          { title: "Day 3", subtitle: "Networking & awards" },
        ];
  return (
    <div style={{ marginTop: 40, width: "100%", fontFamily: CARD_FONT }}>
      {rows.map((row, i) => {
        const r = row as Record<string, unknown>;
        return (
          <AgendaDayRow
            key={i}
            dayNumber={i + 1}
            title={String(r.title ?? "")}
            subtitle={String(r.subtitle ?? "")}
            accent={accent}
            showBorder={i < rows.length - 1}
          />
        );
      })}
    </div>
  );
}
