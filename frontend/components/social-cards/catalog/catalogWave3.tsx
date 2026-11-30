// @ts-nocheck
/** Wave 2 catalog components — meta, media, stats, content blocks, decor. */
import { COLORS, CARD_FONT } from "@/components/social-cards/ui/tokens";
import { absoluteFill, accentOf, textOf } from "./catalogHelpers";

// ─── Section F: Meta & Icons ────────────────────────────────────────────────

function iconSvg(path: string, size = 20) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden>
      <path d={path} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function IconCalendar() {
  return iconSvg("M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 012 2v14a2 2 0 01-2 2H5a2 2 0 01-2-2V6a2 2 0 012-2z");
}

export function IconLocation() {
  return iconSvg("M12 21s7-4.5 7-11a7 7 0 10-14 0c0 6.5 7 11 7 11z M12 11a2 2 0 100-4 2 2 0 000 4z");
}

export function IconClock() {
  return iconSvg("M12 22a10 10 0 100-20 10 10 0 000 20z M12 6v6l4 2");
}

export function IconUsers() {
  return iconSvg("M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2M9 11a4 4 0 100-8 4 4 0 000 8zM23 21v-2a4 4 0 00-3-3.87M16 3.13a4 4 0 010 7.75");
}

export function IconQuote() {
  return (
    <span aria-hidden style={{ fontSize: 32, lineHeight: 1, color: "currentColor", opacity: 0.35 }}>
      &ldquo;
    </span>
  );
}

function metaRowStyle(color?: string) {
  return {
    display: "flex",
    alignItems: "center",
    gap: 10,
    fontSize: 18,
    color: color ?? COLORS.inkMuted,
    fontFamily: CARD_FONT,
  } as const;
}

export function MetaRowStack(props: Record<string, unknown>) {
  const rows = Array.isArray(props.items) ? props.items : [props.date, props.location, props.time].filter(Boolean);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10, fontFamily: CARD_FONT }}>
      {rows.map((row, i) => (
        <div key={i} style={metaRowStyle(String(props.color ?? ""))}>
          {String(row)}
        </div>
      ))}
    </div>
  );
}

export function MetaRowTime(props: Record<string, unknown>) {
  return (
    <div style={metaRowStyle(String(props.color ?? ""))}>
      <IconClock />
      <span>{textOf(props, "text", "time")}</span>
    </div>
  );
}

export function MetaRowDivider() {
  return <div style={{ height: 1, background: "#e2e8f0", margin: "12px 0", width: "100%" }} />;
}

// ─── Section G: Media & Speakers ────────────────────────────────────────────

export function AvatarCircleSM(props: Record<string, unknown>) {
  const src = String(props.src ?? "");
  const size = 48;
  return src ? (
    <img src={src} alt={String(props.alt ?? "")} style={{ width: size, height: size, borderRadius: "50%", objectFit: "cover" }} />
  ) : (
    <div style={{ width: size, height: size, borderRadius: "50%", background: "#e2e8f0" }} />
  );
}

export function AvatarWithRing(props: Record<string, unknown>) {
  const accent = accentOf(props);
  const src = String(props.src ?? "");
  const size = Number(props.size) || 88;
  return (
    <div
      style={{
        width: size + 8,
        height: size + 8,
        borderRadius: "50%",
        padding: 4,
        background: `linear-gradient(135deg, ${accent}, #6366f1)`,
        flexShrink: 0,
      }}
    >
      {src ? (
        <img src={src} alt="" style={{ width: size, height: size, borderRadius: "50%", objectFit: "cover", display: "block" }} />
      ) : (
        <div style={{ width: size, height: size, borderRadius: "50%", background: "#cbd5e1" }} />
      )}
    </div>
  );
}

export function HeadshotHero(props: Record<string, unknown>) {
  const src = String(props.src ?? props.imageUrl ?? "");
  const accent = accentOf(props);
  return (
    <div style={{ position: "relative", width: "100%", maxWidth: 320, margin: "0 auto" }}>
      {src ? (
        <img src={src} alt="" style={{ width: "100%", aspectRatio: "3/4", objectFit: "cover", borderRadius: 20 }} />
      ) : (
        <div
          style={{
            width: "100%",
            aspectRatio: "3/4",
            borderRadius: 20,
            background: `linear-gradient(180deg, ${accent}44, #1e293b)`,
          }}
        />
      )}
    </div>
  );
}

export function SpeakerNameTitle(props: Record<string, unknown>) {
  return (
    <div style={{ fontFamily: CARD_FONT, textAlign: props.textAlign === "center" ? "center" : "left" }}>
      <p style={{ margin: 0, fontSize: 24, fontWeight: 800, color: COLORS.ink }}>{textOf(props, "name")}</p>
      <p style={{ margin: "4px 0 0", fontSize: 16, color: COLORS.inkMuted }}>{textOf(props, "title", "role")}</p>
    </div>
  );
}

export function SpeakerGrid3x3(props: Record<string, unknown>) {
  const items = Array.isArray(props.items) ? props.items.slice(0, 9) : [];
  const accent = accentOf(props);
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 20, width: "100%", fontFamily: CARD_FONT }}>
      {(items.length ? items : Array.from({ length: 6 }, (_, i) => ({ name: `Speaker ${i + 1}`, title: "Role" }))).map(
        (item, i) => {
          const sp = item as Record<string, unknown>;
          const name = String(sp.name ?? "");
          return (
            <div key={i} style={{ textAlign: "center" }}>
              <div
                style={{
                  width: 80,
                  height: 80,
                  borderRadius: "50%",
                  margin: "0 auto",
                  background: `linear-gradient(135deg, ${accent}, #6366f1)`,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  color: "#fff",
                  fontWeight: 800,
                  fontSize: 28,
                }}
              >
                {name.charAt(0) || "?"}
              </div>
              <p style={{ margin: "10px 0 0", fontSize: 15, fontWeight: 700 }}>{name}</p>
              <p style={{ margin: 2, fontSize: 13, color: COLORS.inkMuted }}>{String(sp.title ?? "")}</p>
            </div>
          );
        },
      )}
    </div>
  );
}

export function PhotoStrip(props: Record<string, unknown>) {
  const urls = Array.isArray(props.images) ? props.images : Array.isArray(props.items) ? props.items : [];
  const slots = urls.length ? urls.slice(0, 4) : [null, null, null, null];
  return (
    <div style={{ display: "flex", gap: 8, width: "100%", fontFamily: CARD_FONT }}>
      {slots.map((url, i) => (
        <div
          key={i}
          style={{
            flex: 1,
            height: 100,
            borderRadius: 12,
            background: url ? `url("${String(url)}") center/cover` : "#e2e8f0",
            overflow: "hidden",
          }}
        />
      ))}
    </div>
  );
}

export function ImageFrame(props: Record<string, unknown>) {
  const src = String(props.src ?? "");
  const accent = accentOf(props);
  return (
    <div style={{ padding: 6, borderRadius: 16, background: `linear-gradient(135deg, ${accent}, #6366f1)`, display: "inline-block" }}>
      {src ? (
        <img src={src} alt="" style={{ display: "block", width: "100%", maxWidth: 280, borderRadius: 12, objectFit: "cover" }} />
      ) : (
        <div style={{ width: 280, height: 180, borderRadius: 12, background: "#cbd5e1" }} />
      )}
    </div>
  );
}

export function VideoThumbnail(props: Record<string, unknown>) {
  const src = String(props.src ?? props.thumbnail ?? "");
  return (
    <div style={{ position: "relative", borderRadius: 16, overflow: "hidden", maxWidth: 360 }}>
      {src ? (
        <img src={src} alt="" style={{ width: "100%", display: "block", aspectRatio: "16/9", objectFit: "cover" }} />
      ) : (
        <div style={{ width: "100%", aspectRatio: "16/9", background: "#1e293b" }} />
      )}
      <div
        style={{
          position: "absolute",
          inset: 0,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "rgba(0,0,0,0.25)",
        }}
      >
        <div
          style={{
            width: 56,
            height: 56,
            borderRadius: "50%",
            background: "rgba(255,255,255,0.95)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            fontSize: 22,
            paddingLeft: 4,
          }}
        >
          ▶
        </div>
      </div>
    </div>
  );
}

export function MapEmbed(props: Record<string, unknown>) {
  const label = textOf(props, "text", "address", "label") || "Event Location";
  const accent = accentOf(props);
  return (
    <div
      style={{
        width: "100%",
        maxWidth: 400,
        height: 180,
        borderRadius: 16,
        background: `linear-gradient(135deg, #e2e8f0, #cbd5e1)`,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: 8,
        fontFamily: CARD_FONT,
        border: `2px solid ${accent}33`,
      }}
    >
      <span style={{ fontSize: 36 }}>🗺️</span>
      <span style={{ fontSize: 16, fontWeight: 600, color: COLORS.ink, padding: "0 16px", textAlign: "center" }}>{label}</span>
    </div>
  );
}

// ─── Section H: Stats & Countdown extras ────────────────────────────────────

export function CountdownBoxRow(props: Record<string, unknown>) {
  const units = Array.isArray(props.units)
    ? props.units
    : [
        { value: props.days ?? "05", label: "Days" },
        { value: props.hours ?? "12", label: "Hours" },
        { value: props.minutes ?? "30", label: "Min" },
      ];
  const accent = accentOf(props);
  return (
    <div style={{ display: "flex", gap: 16, fontFamily: CARD_FONT }}>
      {units.slice(0, 4).map((u, i) => {
        const unit = u as Record<string, unknown>;
        return (
          <div key={i} style={{ textAlign: "center" }}>
            <div
              style={{
                minWidth: 72,
                padding: "16px 12px",
                borderRadius: 12,
                background: "rgba(255,255,255,0.1)",
                border: `1px solid ${accent}44`,
                fontSize: 36,
                fontWeight: 800,
                color: "#fff",
              }}
            >
              {String(unit.value ?? "00")}
            </div>
            <div style={{ marginTop: 6, fontSize: 12, fontWeight: 700, letterSpacing: "0.08em", color: "rgba(255,255,255,0.7)", textTransform: "uppercase" }}>
              {String(unit.label ?? "")}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function CountdownUnitLabel(props: Record<string, unknown>) {
  return (
    <span
      style={{
        fontSize: 14,
        fontWeight: 700,
        letterSpacing: "0.12em",
        textTransform: "uppercase",
        color: String(props.color ?? "rgba(255,255,255,0.75)"),
        fontFamily: CARD_FONT,
      }}
    >
      {textOf(props, "text", "label") || "Days Left"}
    </span>
  );
}

export function StatPill(props: Record<string, unknown>) {
  const accent = accentOf(props);
  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 8,
        padding: "10px 18px",
        borderRadius: 999,
        background: `${accent}18`,
        color: accent,
        fontSize: 16,
        fontWeight: 700,
        fontFamily: CARD_FONT,
      }}
    >
      <strong>{textOf(props, "value")}</strong>
      {textOf(props, "label") ? <span style={{ fontWeight: 500, opacity: 0.85 }}>{textOf(props, "label")}</span> : null}
    </span>
  );
}

export function StatPillRow(props: Record<string, unknown>) {
  const items = Array.isArray(props.items) ? props.items : [];
  const accent = accentOf(props);
  const defaults = [
    { value: "500+", label: "Attendees" },
    { value: "40+", label: "Speakers" },
    { value: "3", label: "Days" },
  ];
  const rows = items.length ? items : defaults;
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 12, fontFamily: CARD_FONT }}>
      {rows.slice(0, 4).map((item, i) => {
        const row = item as Record<string, unknown>;
        return <StatPill key={i} value={row.value} label={row.label} accent={accent} />;
      })}
    </div>
  );
}

export function PrizeHighlightBlock(props: Record<string, unknown>) {
  const accent = accentOf(props, "#f59e0b");
  return (
    <div
      style={{
        padding: "24px 28px",
        borderRadius: 16,
        background: `linear-gradient(135deg, ${accent}22, ${accent}08)`,
        border: `1px solid ${accent}44`,
        fontFamily: CARD_FONT,
      }}
    >
      <p style={{ margin: 0, fontSize: 14, fontWeight: 700, color: accent, textTransform: "uppercase", letterSpacing: "0.08em" }}>
        {textOf(props, "eyebrow") || "Grand Prize"}
      </p>
      <p style={{ margin: "8px 0 0", fontSize: 28, fontWeight: 800, color: COLORS.ink }}>{textOf(props, "text", "title")}</p>
      {textOf(props, "subtitle") ? (
        <p style={{ margin: "6px 0 0", fontSize: 16, color: COLORS.inkMuted }}>{textOf(props, "subtitle")}</p>
      ) : null}
    </div>
  );
}

export function ProgressBar(props: Record<string, unknown>) {
  const accent = accentOf(props);
  const value = Math.min(100, Math.max(0, Number(props.value) || 65));
  return (
    <div style={{ width: "100%", fontFamily: CARD_FONT }}>
      {textOf(props, "label") ? (
        <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 8, fontSize: 14, color: COLORS.inkMuted }}>
          <span>{textOf(props, "label")}</span>
          <span>{value}%</span>
        </div>
      ) : null}
      <div style={{ height: 10, borderRadius: 999, background: "#e2e8f0", overflow: "hidden" }}>
        <div style={{ width: `${value}%`, height: "100%", background: accent, borderRadius: 999 }} />
      </div>
    </div>
  );
}

// ─── Section I: Content blocks ──────────────────────────────────────────────

export function FaqList(props: Record<string, unknown>) {
  const items = Array.isArray(props.items) ? props.items : [];
  const defaults = [
    { q: "When does registration close?", a: "48 hours before the event." },
    { q: "Is parking included?", a: "Yes, for all ticket tiers." },
  ];
  const rows = items.length ? items : defaults;
  return (
    <div style={{ fontFamily: CARD_FONT, width: "100%" }}>
      {rows.slice(0, 4).map((item, i) => {
        const row = item as Record<string, unknown>;
        return <FaqAccordionRow key={i} question={row.q ?? row.question} answer={row.a ?? row.answer} />;
      })}
    </div>
  );
}

export function FaqAccordionRow(props: Record<string, unknown>) {
  return (
    <div style={{ padding: "16px 0", borderBottom: "1px solid #e2e8f0", fontFamily: CARD_FONT }}>
      <p style={{ margin: 0, fontSize: 18, fontWeight: 700, color: COLORS.ink }}>{textOf(props, "question", "q")}</p>
      {textOf(props, "answer", "a") ? (
        <p style={{ margin: "8px 0 0", fontSize: 15, color: COLORS.inkMuted, lineHeight: 1.45 }}>{textOf(props, "answer", "a")}</p>
      ) : null}
    </div>
  );
}

export function SponsorLogoCell(props: Record<string, unknown>) {
  const src = String(props.src ?? props.logo ?? "");
  const name = textOf(props, "name", "text") || "Sponsor";
  return (
    <div
      style={{
        height: 64,
        padding: "0 20px",
        borderRadius: 12,
        border: "1px solid #e2e8f0",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: "#fff",
        fontFamily: CARD_FONT,
        fontWeight: 700,
        color: COLORS.inkMuted,
        fontSize: 14,
      }}
    >
      {src ? <img src={src} alt={name} style={{ maxHeight: 36, maxWidth: 120, objectFit: "contain" }} /> : name}
    </div>
  );
}

export function SponsorLogoGrid(props: Record<string, unknown>) {
  const items = Array.isArray(props.logos) ? props.logos : Array.isArray(props.items) ? props.items : [];
  const slots = items.length ? items : ["Gold Co", "Silver Inc", "Bronze LLC", "Partner"];
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: 12, width: "100%" }}>
      {slots.slice(0, 4).map((logo, i) => (
        <SponsorLogoCell key={i} name={typeof logo === "string" ? logo : (logo as Record<string, unknown>).name} src={(logo as Record<string, unknown>).src} />
      ))}
    </div>
  );
}

export function TicketTierCard(props: Record<string, unknown>) {
  const accent = accentOf(props);
  return (
    <div
      style={{
        padding: 24,
        borderRadius: 16,
        border: `2px solid ${accent}44`,
        background: "#fff",
        fontFamily: CARD_FONT,
        maxWidth: 280,
      }}
    >
      <p style={{ margin: 0, fontSize: 13, fontWeight: 700, color: accent, textTransform: "uppercase" }}>{textOf(props, "tier", "label") || "General"}</p>
      <p style={{ margin: "8px 0 0", fontSize: 36, fontWeight: 800, color: COLORS.ink }}>{textOf(props, "price") || "$99"}</p>
      <p style={{ margin: "8px 0 0", fontSize: 15, color: COLORS.inkMuted }}>{textOf(props, "description", "text")}</p>
    </div>
  );
}

export function WorkshopCard(props: Record<string, unknown>) {
  const accent = accentOf(props);
  return (
    <div style={{ padding: 20, borderRadius: 14, background: `${accent}10`, borderLeft: `4px solid ${accent}`, fontFamily: CARD_FONT }}>
      <SessionTypeBadge text={textOf(props, "type") || "Workshop"} accent={accent} />
      <p style={{ margin: "12px 0 0", fontSize: 22, fontWeight: 700, color: COLORS.ink }}>{textOf(props, "title")}</p>
      <p style={{ margin: "6px 0 0", fontSize: 15, color: COLORS.inkMuted }}>{textOf(props, "time")} · {textOf(props, "speaker")}</p>
    </div>
  );
}

export function PanelCard(props: Record<string, unknown>) {
  const accent = accentOf(props);
  const panelists = Array.isArray(props.panelists) ? props.panelists : [];
  return (
    <div style={{ padding: 20, borderRadius: 14, border: "1px solid #e2e8f0", fontFamily: CARD_FONT }}>
      <p style={{ margin: 0, fontSize: 12, fontWeight: 700, color: accent, letterSpacing: "0.08em", textTransform: "uppercase" }}>Panel</p>
      <p style={{ margin: "8px 0 0", fontSize: 22, fontWeight: 700 }}>{textOf(props, "title")}</p>
      {panelists.length ? (
        <p style={{ margin: "8px 0 0", fontSize: 15, color: COLORS.inkMuted }}>{panelists.map(String).join(" · ")}</p>
      ) : null}
    </div>
  );
}

export function ContentDivider(props: Record<string, unknown>) {
  return (
    <div
      style={{
        height: Number(props.height) || 1,
        width: props.width ? Number(props.width) : "100%",
        background: String(props.color ?? "#e2e8f0"),
        margin: "20px 0",
      }}
    />
  );
}

// Re-export SessionTypeBadge used by WorkshopCard — import at top would cycle; inline duplicate minimal:
function SessionTypeBadge(props: Record<string, unknown>) {
  const accent = accentOf(props);
  return (
    <span style={{ display: "inline-block", padding: "4px 10px", borderRadius: 6, fontSize: 11, fontWeight: 700, color: "#fff", background: accent, textTransform: "uppercase" }}>
      {textOf(props, "text", "label") || "Session"}
    </span>
  );
}

// ─── Section J: Decor ───────────────────────────────────────────────────────

export function DecorCornerGlow(props: Record<string, unknown>) {
  const accent = accentOf(props);
  return (
    <>
      <div
        aria-hidden
        style={{
          position: "absolute",
          top: -80,
          right: -80,
          width: 240,
          height: 240,
          borderRadius: "50%",
          background: `radial-gradient(circle, ${accent}44 0%, transparent 70%)`,
          pointerEvents: "none",
          zIndex: 0,
        }}
      />
      <div
        aria-hidden
        style={{
          position: "absolute",
          bottom: -60,
          left: -60,
          width: 180,
          height: 180,
          borderRadius: "50%",
          background: `radial-gradient(circle, ${accent}22 0%, transparent 70%)`,
          pointerEvents: "none",
          zIndex: 0,
        }}
      />
    </>
  );
}

export function DecorGiftBox3D() {
  return (
    <div style={{ fontSize: 72, lineHeight: 1, margin: "16px 0" }} aria-hidden>
      🎁
    </div>
  );
}

export function DiagonalLineSet(props: Record<string, unknown>) {
  const accent = accentOf(props);
  return (
    <div aria-hidden style={{ ...absoluteFill(), overflow: "hidden" }}>
      {[20, 45, 70].map((top, i) => (
        <div
          key={i}
          style={{
            position: "absolute",
            top: `${top}%`,
            left: "-20%",
            width: "140%",
            height: 2,
            background: `linear-gradient(90deg, transparent, ${accent}33, transparent)`,
            transform: `rotate(${-8 + i * 4}deg)`,
          }}
        />
      ))}
    </div>
  );
}

export function WarmTintOverlay(props: Record<string, unknown>) {
  const opacity = typeof props.opacity === "number" ? props.opacity : 0.3;
  return (
    <div
      aria-hidden
      style={{
        ...absoluteFill(2),
        background: `linear-gradient(180deg, rgba(251,191,36,${opacity}) 0%, transparent 50%)`,
      }}
    />
  );
}

export function ConfettiOverlay() {
  const colors = ["#7c3aed", "#ec4899", "#3b82f6", "#22c55e", "#f59e0b"];
  const pieces = Array.from({ length: 24 }, (_, i) => ({
    left: `${(i * 17) % 100}%`,
    top: `${(i * 23) % 100}%`,
    color: colors[i % colors.length],
    rotate: (i * 37) % 360,
    size: 6 + (i % 4) * 2,
  }));
  return (
    <div aria-hidden style={{ ...absoluteFill(3), overflow: "hidden" }}>
      {pieces.map((p, i) => (
        <div
          key={i}
          style={{
            position: "absolute",
            left: p.left,
            top: p.top,
            width: p.size,
            height: p.size * 0.4,
            background: p.color,
            transform: `rotate(${p.rotate}deg)`,
            borderRadius: 1,
            opacity: 0.7,
          }}
        />
      ))}
    </div>
  );
}
