"use client";

/**
 * Printable badges for check-in: a flat layout at real paper size (no lanyard,
 * no animation), and printBadges() which prints one badge per page.
 * Keep this file identical in frontend/ and share/.
 */
import { useLayoutEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { QRCodeSVG } from "qrcode.react";
import type { AttendeePassInfo } from "@/lib/attendeePass";
import { EventBadge, HeaderArt, eventDateLabel, splitName, useFitText } from "./EventBadge";
import {
  badgePrintSize,
  isHex,
  luminance,
  resolveBadgeDesign,
  type BadgeDesign,
  type BadgePrintSize,
} from "./badge-design";

/** Width of the on-screen badge card ("lg"); the print copy is laid out at this width, then scaled. */
const CARD_WIDTH = 380;

/**
 * One badge at its printed size. Portrait sizes print the real badge card (the
 * same component attendees see), scaled to the paper; the card grows taller or
 * wider as needed so the design fills the page without being cropped.
 * Landscape sizes use a flat layout made for that shape.
 */
export function PrintBadge({
  pass,
  size,
  design,
}: {
  pass: AttendeePassInfo;
  size: BadgePrintSize;
  design?: BadgeDesign | null;
}) {
  if (size.landscape) return <FlatPrintBadge pass={pass} size={size} design={design} />;
  return <CardPrintBadge pass={pass} size={size} design={design} />;
}

function CardPrintBadge({
  pass,
  size,
  design,
}: {
  pass: AttendeePassInfo;
  size: BadgePrintSize;
  design?: BadgeDesign | null;
}) {
  const t = resolveBadgeDesign(pass, design);
  const ratio = size.heightPx / size.widthPx;
  const boxRef = useRef<HTMLDivElement>(null);
  /** Height the card needs at CARD_WIDTH; null until measured. */
  const [natural, setNatural] = useState<number | null>(null);

  useLayoutEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const measure = () => {
      const prev = { width: el.style.width, height: el.style.height };
      el.style.width = `${CARD_WIDTH}px`;
      el.style.height = "auto";
      const h = el.scrollHeight;
      el.style.width = prev.width;
      el.style.height = prev.height;
      setNatural(h);
    };
    measure();
    // Web fonts can rewrap the event name once they load.
    document.fonts?.ready.then(measure).catch(() => {});
  }, [pass, design, size.id]);

  // Fill the page's shape: keep the design width unless the content is taller
  // than the page allows, then widen the card so nothing is cut off.
  const cardWidth = natural && natural > CARD_WIDTH * ratio ? natural / ratio : CARD_WIDTH;
  const cardHeight = cardWidth * ratio;
  const scale = size.widthPx / cardWidth;

  return (
    <div
      className="eb-print-card"
      style={{
        width: size.width,
        height: size.height,
        overflow: "hidden",
        position: "relative",
        backgroundColor: t.bodyColor,
        WebkitPrintColorAdjust: "exact",
        printColorAdjust: "exact",
      }}
    >
      <div
        ref={boxRef}
        style={{
          width: cardWidth,
          height: cardHeight,
          transform: `scale(${scale})`,
          transformOrigin: "top left",
        }}
      >
        <EventBadge pass={pass} design={design} variant="print" backdrop="#ffffff" />
      </div>
    </div>
  );
}

/** Flat badge for landscape paper. Text scales with the card (container units). */
function FlatPrintBadge({
  pass,
  size,
  design,
}: {
  pass: AttendeePassInfo;
  size: BadgePrintSize;
  design?: BadgeDesign | null;
}) {
  const t = resolveBadgeDesign(pass, design);
  const event = pass.event ?? {};
  const attendee = pass.attendee ?? {};
  const code = String(pass.qr_value || pass.badge_slug || "").trim();
  const [first, rest] = splitName(pass.attendee_name || "Guest");
  const role = t.role(attendee.role || "attendee", attendee.role_label || "Attendee");
  const when = t.show.dates ? eventDateLabel(event.start_date, event.end_date) : "";
  const where = t.show.venue ? [event.venue_name, event.city].filter(Boolean).join(", ") : "";
  const company = t.show.company ? attendee.company : "";
  const jobTitle = t.show.job_title ? attendee.job_title : "";
  const land = size.landscape;
  const w = size.widthPx;

  // Name sizes are in px of the on-screen card; print uses the same CSS px (96/in).
  const [firstRef, firstSize] = useFitText(first, Math.round(w * (land ? 0.1 : 0.14)), Math.round(w * 0.06), `${t.fontName}${size.id}`);
  const [restRef, restSize] = useFitText(rest, Math.round(firstSize * 0.6), Math.round(w * 0.04), `${t.fontName}${size.id}`);

  const headingFont = t.fontHeading ? { fontFamily: t.fontHeading } : {};
  const nameFont = t.fontName ? { fontFamily: t.fontName } : {};
  const headerDarkInk = isHex(t.headerInk) && luminance(t.headerInk) < 0.4;
  // Narrow ID cards stack everything; other portrait sizes put the QR beside the details.
  const stacked = size.id === "cr80";
  const qrSize = land ? "27cqw" : stacked ? "40cqw" : "30cqw";

  return (
    <div
      className="eb-print-card"
      style={{
        width: size.width,
        height: size.height,
        containerType: "size",
        backgroundColor: t.bodyColor,
        color: t.bodyInk,
        overflow: "hidden",
        display: "flex",
        flexDirection: "column",
        position: "relative",
        fontFamily: '"Geist", ui-sans-serif, system-ui, sans-serif',
        WebkitPrintColorAdjust: "exact",
        printColorAdjust: "exact",
      }}
    >
      {/* Header */}
      <div style={{ position: "relative", padding: land ? "4cqh 5cqw 3.5cqh" : "6cqw 6cqw 5cqw", color: t.headerInk, flex: "0 0 auto" }}>
        {t.headerStyle === "solid" ? (
          <div style={{ position: "absolute", inset: 0, backgroundColor: t.headerColor }} />
        ) : t.headerStyle === "image" ? (
          <>
            <div style={{ position: "absolute", inset: 0, backgroundColor: t.headerColor }} />
            {t.headerImage ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={t.headerImage} alt="" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }} />
            ) : null}
            <div
              style={{
                position: "absolute",
                inset: 0,
                background: headerDarkInk
                  ? "linear-gradient(180deg,rgba(255,255,255,.55),rgba(255,255,255,.8))"
                  : "linear-gradient(180deg,rgba(0,0,0,.3),rgba(0,0,0,.6))",
              }}
            />
          </>
        ) : (
          <HeaderArt base={t.headerColor} ink={t.headerInk} />
        )}
        {t.preset === "minimal" ? (
          <div style={{ position: "absolute", left: 0, right: 0, top: 0, height: "1.6cqw", backgroundColor: t.accent }} />
        ) : null}
        <div style={{ position: "relative" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "2.5cqw" }}>
            {t.show.logo && event.logo_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={event.logo_url}
                alt=""
                style={{ width: "7cqw", height: "7cqw", objectFit: "contain", background: "#fff", borderRadius: "1.5cqw", padding: "0.8cqw" }}
              />
            ) : null}
            <span
              style={{
                fontSize: land ? "2.4cqw" : "3cqw",
                fontWeight: 700,
                letterSpacing: "0.24em",
                textTransform: "uppercase",
                color: t.headerSub,
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis",
                ...headingFont,
              }}
            >
              {t.texts.organizer}
            </span>
          </div>
          <p
            style={{
              margin: land ? "2.4cqh 0 0" : "3.5cqw 0 0",
              fontSize: land ? "5.2cqw" : "7.4cqw",
              lineHeight: 0.95,
              fontWeight: 900,
              textTransform: "uppercase",
              letterSpacing: "-0.01em",
              display: "-webkit-box",
              WebkitLineClamp: 2,
              WebkitBoxOrient: "vertical",
              overflow: "hidden",
              ...headingFont,
            }}
          >
            {event.name || "Event"}
          </p>
          {when || where ? (
            <p style={{ margin: "1.8cqw 0 0", fontSize: land ? "2.4cqw" : "3.1cqw", fontWeight: 600, color: t.headerSub, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
              {[when, where].filter(Boolean).join("  ·  ")}
            </p>
          ) : null}
        </div>
      </div>

      {/* Attendee + QR */}
      {(() => {
        const nameBlock = (align: "left" | "center") => (
          <div style={{ minWidth: 0, textAlign: align }}>
            <p
              ref={firstRef}
              style={{ margin: 0, fontSize: firstSize, lineHeight: 1, fontWeight: 900, letterSpacing: "-0.03em", whiteSpace: "nowrap", overflow: "hidden", color: t.bodyInk, ...nameFont }}
            >
              {first}
            </p>
            {rest ? (
              <p
                ref={restRef}
                style={{ margin: "0.5em 0 0", fontSize: restSize, lineHeight: 1.05, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", color: t.bodySub, ...nameFont }}
              >
                {rest}
              </p>
            ) : null}
          </div>
        );
        const details = (align: "left" | "center") =>
          company || jobTitle ? (
            <div style={{ minWidth: 0, textAlign: align }}>
              {company ? (
                <p style={{ margin: 0, fontSize: land ? "3.2cqw" : "4cqw", fontWeight: 700, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", color: t.bodyInk }}>
                  {company}
                </p>
              ) : null}
              {jobTitle ? (
                <p style={{ margin: "0.6cqw 0 0", fontSize: land ? "2.3cqw" : "2.9cqw", fontWeight: 600, letterSpacing: "0.14em", textTransform: "uppercase", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", color: t.bodyMuted }}>
                  {jobTitle}
                </p>
              ) : null}
            </div>
          ) : (
            <div />
          );
        const qr = code ? (
          <div style={{ flex: "0 0 auto", textAlign: "center" }}>
            {/* Always black on white with a quiet zone, so scanners read it. */}
            <div style={{ background: "#ffffff", padding: "1.4cqw", borderRadius: "2cqw", display: "inline-block", lineHeight: 0 }}>
              <QRCodeSVG value={code} size={256} level="M" marginSize={1} fgColor="#000000" bgColor="#ffffff" style={{ width: qrSize, height: qrSize }} />
            </div>
            <p style={{ margin: "1cqw 0 0", fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", fontSize: land ? "2.3cqw" : "2.8cqw", fontWeight: 700, letterSpacing: "0.18em", color: t.bodyInk }}>
              {code}
            </p>
          </div>
        ) : null;

        if (land) {
          return (
            <div style={{ flex: "1 1 auto", minHeight: 0, display: "flex", alignItems: "center", justifyContent: "space-between", gap: "4cqw", padding: "3cqh 5cqw" }}>
              <div style={{ minWidth: 0, flex: "1 1 auto", display: "flex", flexDirection: "column", gap: "2.6cqw" }}>
                {nameBlock("left")}
                {details("left")}
              </div>
              {qr}
            </div>
          );
        }
        if (stacked) {
          return (
            <div style={{ flex: "1 1 auto", minHeight: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "space-evenly", gap: "2cqw", padding: "4cqw 6cqw 3cqw" }}>
              {nameBlock("center")}
              {details("center")}
              {qr}
            </div>
          );
        }
        // Portrait: name across the top, details beside the QR at the bottom.
        return (
          <div style={{ flex: "1 1 auto", minHeight: 0, display: "flex", flexDirection: "column", justifyContent: "space-between", gap: "4cqw", padding: "6cqw 6cqw 5cqw" }}>
            {nameBlock("left")}
            <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: "4cqw" }}>
              {details("left")}
              {qr}
            </div>
          </div>
        );
      })()}

      {/* Role band */}
      <div
        style={{
          flex: "0 0 auto",
          background: role.bg,
          color: role.ink,
          textAlign: "center",
          padding: land ? "2.6cqh 0" : "3.4cqw 0",
          fontSize: land ? "4.4cqw" : "6cqw",
          fontWeight: 900,
          letterSpacing: "0.3em",
          ...headingFont,
        }}
      >
        {role.label}
      </div>
    </div>
  );
}

/** Scaled on-screen preview of a printed badge. */
export function PrintBadgePreview({
  pass,
  sizeId,
  design,
  maxWidth = 300,
}: {
  pass: AttendeePassInfo;
  sizeId: string | null | undefined;
  design?: BadgeDesign | null;
  maxWidth?: number;
}) {
  const size = badgePrintSize(sizeId);
  const scale = Math.min(1, maxWidth / size.widthPx);
  return (
    <div style={{ width: size.widthPx * scale, height: size.heightPx * scale }}>
      <div
        style={{
          transform: `scale(${scale})`,
          transformOrigin: "top left",
          width: size.widthPx,
          height: size.heightPx,
          boxShadow: "0 12px 30px -12px rgba(15,23,42,.35), 0 0 0 1px rgba(15,23,42,.08)",
          borderRadius: 6,
          overflow: "hidden",
        }}
      >
        <PrintBadge pass={pass} size={size} design={design} />
      </div>
    </div>
  );
}

function printCss(size: BadgePrintSize): string {
  return `
@page { size: ${size.width} ${size.height}; margin: 0 }
@media screen { .eb-print-root { position: fixed; left: -100000px; top: 0 } }
@media print {
  html, body { margin: 0 !important; padding: 0 !important; background: #fff !important; height: auto !important; min-height: 0 !important; overflow: visible !important }
  body > *:not(.eb-print-root) { display: none !important }
  .eb-print-root { display: block !important; position: static !important; overflow: visible !important }
}
.eb-print-page { width: ${size.width}; height: ${size.height}; overflow: hidden; break-after: page; page-break-after: always }
.eb-print-page:last-child { break-after: auto; page-break-after: auto }
`;
}

function waitForImages(root: HTMLElement): Promise<void> {
  const imgs = Array.from(root.querySelectorAll("img"));
  return Promise.all(
    imgs.map((img) =>
      img.complete
        ? Promise.resolve()
        : new Promise<void>((resolve) => {
            img.onload = () => resolve();
            img.onerror = () => resolve();
          }),
    ),
  ).then(() => undefined);
}

/**
 * Print badges, one per page at the chosen size. Opens the browser print dialog;
 * pick the badge printer (or "Save as PDF") there.
 */
export async function printBadges(
  passes: AttendeePassInfo[],
  sizeId: string | null | undefined,
  design?: BadgeDesign | null,
): Promise<void> {
  if (typeof window === "undefined" || !passes.length) return;
  const size = badgePrintSize(sizeId);

  document.querySelectorAll(".eb-print-root").forEach((el) => el.remove());
  const host = document.createElement("div");
  host.className = "eb-print-root";
  document.body.appendChild(host);
  const fontsHref = resolveBadgeDesign(passes[0], design).fontsHref;

  const root = createRoot(host);
  root.render(
    <>
      <style>{printCss(size)}</style>
      {fontsHref ? <link rel="stylesheet" href={fontsHref} /> : null}
      {passes.map((pass, i) => (
        <div className="eb-print-page" key={`${pass.badge_slug}-${i}`}>
          <PrintBadge pass={pass} size={size} design={design} />
        </div>
      ))}
    </>,
  );

  // Let React paint, fonts load and names refit before the dialog opens.
  await new Promise((r) => setTimeout(r, 60));
  await (document.fonts?.ready ?? Promise.resolve()).catch(() => {});
  await waitForImages(host);
  await new Promise((r) => setTimeout(r, 120));

  const cleanup = () => {
    window.removeEventListener("afterprint", cleanup);
    setTimeout(() => {
      root.unmount();
      host.remove();
    }, 0);
  };
  window.addEventListener("afterprint", cleanup);
  window.print();
}
