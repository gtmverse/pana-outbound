import type { ReactNode } from "react";
import { withQrSource } from "@/lib/publicCardTracking";
import { QRCodeCanvas } from "qrcode.react";
import type { SignatureContent } from "@/lib/emailSignatureLayouts";
import {
  BRIX_ART_WIDTH,
  HTML_05_LAYOUT_ID,
  HTML_06_LAYOUT_ID,
  HTML_07_LAYOUT_ID,
  HTML_08_LAYOUT_ID,
  HTML_09_LAYOUT_ID,
  HTML_10_LAYOUT_ID,
  HTML_11_LAYOUT_ID,
  HTML_12_LAYOUT_ID,
  HTML_13_LAYOUT_ID,
  HTML_14_LAYOUT_ID,
  HTML_15_LAYOUT_ID,
  HTML_16_LAYOUT_ID,
  HTML_17_LAYOUT_ID,
  HTML_18_LAYOUT_ID,
  HTML_19_LAYOUT_ID,
  HTML_20_LAYOUT_ID,
  HTML_21_LAYOUT_ID,
  isNewSignatureLayout,
} from "@/lib/brixSignatureCatalog";
import type { SignaturePaletteTokens } from "@/lib/signaturePalettes";
import { signatureLogoMark } from "@/lib/signatureGallerySample";

const FONT = "Inter, Arial, Helvetica, sans-serif";
const ART = BRIX_ART_WIDTH;

type Props = {
  content: SignatureContent;
  palette: SignaturePaletteTokens;
};

export function renderNewSignature(
  id: string,
  content: SignatureContent,
  palette: SignaturePaletteTokens,
): ReactNode | null {
  if (!isNewSignatureLayout(id)) return null;
  if (id === HTML_05_LAYOUT_ID) return <PortraitPanel content={content} palette={palette} />;
  if (id === HTML_06_LAYOUT_ID) return <ContactPills content={content} palette={palette} />;
  if (id === HTML_07_LAYOUT_ID) return <CirclePortrait content={content} palette={palette} />;
  if (id === HTML_08_LAYOUT_ID) return <SocialBar content={content} palette={palette} />;
  if (id === HTML_09_LAYOUT_ID) return <LogoBar content={content} palette={palette} />;
  if (id === HTML_10_LAYOUT_ID) return <PhotoBar content={content} palette={palette} />;
  if (id === HTML_11_LAYOUT_ID) return <BluePortrait content={content} palette={palette} />;
  if (id === HTML_12_LAYOUT_ID) return <ProfileSplit content={content} palette={palette} />;
  if (id === HTML_13_LAYOUT_ID) return <GradientBand content={content} palette={palette} />;
  if (id === HTML_14_LAYOUT_ID) return <SquarePortrait content={content} palette={palette} />;
  if (id === HTML_15_LAYOUT_ID) return <PortraitColumn content={content} palette={palette} />;
  if (id === HTML_16_LAYOUT_ID) return <FollowBand content={content} palette={palette} />;
  if (id === HTML_17_LAYOUT_ID) return <QrCard content={content} palette={palette} />;
  if (id === HTML_18_LAYOUT_ID) return <QrPortrait content={content} palette={palette} />;
  if (id === HTML_19_LAYOUT_ID) return <ContactSheet content={content} palette={palette} />;
  if (id === HTML_20_LAYOUT_ID) return <QuoteCard content={content} palette={palette} />;
  if (id === HTML_21_LAYOUT_ID) return <QuoteSplit content={content} palette={palette} />;
  return null;
}

function OutlineGlyph({ kind, color }: { kind: "phone" | "email" | "link"; color: string }) {
  const common = {
    width: 16,
    height: 16,
    viewBox: "0 0 24 24",
    fill: "none",
    "aria-hidden": true as const,
  };
  if (kind === "phone") {
    return (
      <svg {...common}>
        <path
          d="M8.2 4.6h2.1l1.1 2.6-1.3 1.1a12 12 0 0 0 5.6 5.6l1.1-1.3 2.6 1.1v2.1c0 .7-.6 1.3-1.3 1.3A13.1 13.1 0 0 1 6.9 5.9c0-.7.6-1.3 1.3-1.3Z"
          stroke={color}
          strokeWidth="1.6"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  if (kind === "email") {
    return (
      <svg {...common}>
        <rect x="4" y="6" width="16" height="12" rx="2" stroke={color} strokeWidth="1.6" />
        <path d="m5 7.5 7 5.2 7-5.2" stroke={color} strokeWidth="1.6" strokeLinejoin="round" />
      </svg>
    );
  }
  return (
    <svg {...common}>
      <path
        d="M10 13.5a4 4 0 0 0 5.7.1l2.2-2.2a4 4 0 0 0-5.6-5.7l-1.2 1.2"
        stroke={color}
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      <path
        d="M14 10.5a4 4 0 0 0-5.7-.1l-2.2 2.2a4 4 0 0 0 5.6 5.7l1.2-1.2"
        stroke={color}
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </svg>
  );
}

function QuoteRows({
  content,
  color,
  icon,
}: {
  content: SignatureContent;
  color: string;
  icon: string;
}) {
  const rows = [
    content.phone ? { key: "phone" as const, label: content.phone, href: telHref(content.phone) } : null,
    content.email ? { key: "email" as const, label: content.email, href: `mailto:${content.email}` } : null,
    content.websiteLabel
      ? { key: "link" as const, label: content.websiteLabel, href: content.websiteHref || "#" }
      : null,
  ].filter((row): row is { key: "phone" | "email" | "link"; label: string; href: string } => Boolean(row));
  if (!rows.length) return null;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      {rows.map((row) => (
        <a
          key={row.key}
          href={row.href}
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            minWidth: 0,
            color,
            fontSize: 13,
            fontWeight: 500,
            lineHeight: 1.3,
            textDecoration: "none",
          }}
        >
          <span style={{ display: "flex", flexShrink: 0 }}>
            <OutlineGlyph kind={row.key} color={icon} />
          </span>
          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{row.label}</span>
        </a>
      ))}
    </div>
  );
}

function QuoteCard({ content, palette }: Props) {
  return (
    <div
      style={{
        width: ART,
        height: 210,
        boxSizing: "border-box",
        display: "flex",
        alignItems: "center",
        gap: 24,
        padding: "20px 24px",
        overflow: "hidden",
        borderRadius: 18,
        background: "#ffffff",
        border: `1px solid ${palette.border}`,
        fontFamily: FONT,
      }}
    >
      <div style={{ width: 230, flexShrink: 0, minWidth: 0, display: "flex", flexDirection: "column", gap: 14 }}>
        <div style={{ minWidth: 0 }}>
          <p
            style={{
              margin: 0,
              color: palette.text,
              fontSize: 22,
              fontWeight: 600,
              lineHeight: 1.2,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            {content.fullName || "Your name"}
          </p>
          {content.designation ? (
            <p
              style={{
                margin: "4px 0 0",
                color: palette.accent,
                fontSize: 14,
                fontWeight: 500,
                lineHeight: 1.3,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {content.designation}
            </p>
          ) : null}
        </div>
        <QuoteRows content={content} color={palette.text} icon={palette.accent} />
      </div>
      {content.tagline || content.tagline2 ? (
        <div style={{ flex: 1, minWidth: 0 }}>
          {content.tagline ? (
            <p
              style={{
                margin: 0,
                color: palette.accent,
                fontSize: 18,
                fontWeight: 600,
                lineHeight: 1.3,
                overflowWrap: "anywhere",
              }}
            >
              {content.tagline}
            </p>
          ) : null}
          {content.tagline2 ? (
            <p
              style={{
                margin: "8px 0 0",
                color: palette.text,
                fontSize: 14,
                fontWeight: 500,
                lineHeight: 1.3,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {content.tagline2}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function QuoteSplit({ content, palette }: Props) {
  return (
    <div
      style={{
        width: ART,
        height: 220,
        boxSizing: "border-box",
        display: "flex",
        overflow: "hidden",
        borderRadius: 16,
        fontFamily: FONT,
      }}
    >
      <div
        style={{
          width: 230,
          flexShrink: 0,
          boxSizing: "border-box",
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          gap: 8,
          padding: "16px 18px",
          background: palette.accent,
          minWidth: 0,
        }}
      >
        {content.tagline ? (
          <p style={{ margin: 0, color: "#ffffff", fontSize: 16, fontWeight: 600, lineHeight: 1.3, overflowWrap: "anywhere" }}>
            {content.tagline}
          </p>
        ) : null}
        {content.tagline2 ? (
          <p
            style={{
              margin: 0,
              color: "rgba(255,255,255,0.78)",
              fontSize: 13,
              fontWeight: 500,
              lineHeight: 1.35,
              overflowWrap: "anywhere",
            }}
          >
            {content.tagline2}
          </p>
        ) : null}
      </div>
      <div
        style={{
          flex: 1,
          minWidth: 0,
          boxSizing: "border-box",
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          gap: 16,
          padding: "20px 22px",
          background: palette.text,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0 }}>
          <Photo
            url={content.photoUrl}
            name={content.fullName}
            width={58}
            height={58}
            radius={29}
            accent={palette.accent}
            surface={palette.text}
            ring="#ffffff"
          />
          <div style={{ minWidth: 0 }}>
            <p
              style={{
                margin: 0,
                color: "#ffffff",
                fontSize: 18,
                fontWeight: 600,
                lineHeight: 1.2,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {content.fullName || "Your name"}
            </p>
            {content.designation ? (
              <p style={{ margin: "3px 0 0", color: "rgba(255,255,255,0.72)", fontSize: 13, fontWeight: 500, lineHeight: 1.3 }}>
                {content.designation}
              </p>
            ) : null}
          </div>
        </div>
        <QuoteRows content={content} color="#ffffff" icon={palette.accent} />
      </div>
    </div>
  );
}

function ContactSheet({ content, palette }: Props) {
  const year = new Date().getFullYear();
  const pills = [
    content.phone
      ? { key: "phone" as const, label: content.phone, href: telHref(content.phone) }
      : null,
    content.email
      ? { key: "email" as const, label: content.email, href: `mailto:${content.email}` }
      : null,
    content.address
      ? { key: "pin" as const, label: content.address, href: "#" }
      : null,
  ].filter((row): row is { key: "phone" | "email" | "pin"; label: string; href: string } => Boolean(row));
  return (
    <div
      style={{
        width: ART,
        height: 206,
        boxSizing: "border-box",
        display: "flex",
        flexDirection: "column",
        padding: "10px 10px 0",
        overflow: "hidden",
        borderRadius: 29,
        background: hexAlpha(palette.accent, 0.08),
        boxShadow: "0 7px 8px rgba(85, 108, 135, 0.07)",
        fontFamily: FONT,
      }}
    >
      <div
        style={{
          flex: 1,
          minHeight: 0,
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 16,
          padding: "14px 18px",
          borderRadius: 22,
          background: "#ffffff",
          border: `1px solid ${palette.border}`,
          boxShadow: "0 1px 2px rgba(85, 108, 135, 0.12)",
        }}
      >
        <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", justifyContent: "center", gap: 10 }}>
          <BrandMark
            company={content.companyName}
            logoUrl={content.logoUrl}
            ink={palette.text}
            accent={palette.accent}
            size={15}
          />
          <div style={{ minWidth: 0 }}>
            <p
              style={{
                margin: 0,
                color: palette.text,
                fontSize: 24,
                fontWeight: 600,
                lineHeight: 1.15,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {content.fullName || "Your name"}
            </p>
            {content.designation || content.companyName ? (
              <p
                style={{
                  margin: "4px 0 0",
                  fontSize: 12,
                  fontWeight: 500,
                  lineHeight: 1.3,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                {content.designation ? <span style={{ color: palette.muted }}>{content.designation}</span> : null}
                {content.designation && content.companyName ? <span style={{ color: palette.muted }}> at </span> : null}
                {content.companyName ? <span style={{ color: palette.accent }}>{content.companyName}</span> : null}
              </p>
            ) : null}
          </div>
        </div>
        {pills.length ? (
          <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 8, flexShrink: 1, minWidth: 0, maxWidth: "48%" }}>
            {pills.map((row) => (
              <a
                key={row.key}
                href={row.href}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                  maxWidth: "100%",
                  minWidth: 0,
                  background: palette.surface,
                  color: palette.muted,
                  border: `1px solid ${palette.border}`,
                  borderRadius: 999,
                  padding: "6px 10px",
                  fontSize: 12,
                  fontWeight: 500,
                  lineHeight: 1.25,
                  textDecoration: "none",
                }}
              >
                {row.key === "pin" ? (
                  <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden style={{ flexShrink: 0 }}>
                    <path
                      fill={palette.accent}
                      d="M12 2.4a6.4 6.4 0 0 0-6.4 6.4c0 4.7 6.4 12.8 6.4 12.8s6.4-8.1 6.4-12.8A6.4 6.4 0 0 0 12 2.4Zm0 8.6a2.2 2.2 0 1 1 0-4.4 2.2 2.2 0 0 1 0 4.4Z"
                    />
                  </svg>
                ) : (
                  <FilledGlyph kind={row.key} color={palette.accent} />
                )}
                <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{row.label}</span>
              </a>
            ))}
          </div>
        ) : null}
      </div>
      <div
        style={{
          height: 36,
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
          padding: "0 12px",
          color: palette.muted,
          fontSize: 12,
        }}
      >
        <span>{year}</span>
        {content.websiteLabel ? (
          <a
            href={content.websiteHref || "#"}
            target="_blank"
            rel="noopener noreferrer"
            style={{
              color: palette.muted,
              textDecoration: "none",
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            {content.websiteLabel}
          </a>
        ) : (
          <span />
        )}
      </div>
    </div>
  );
}

function QrMark({ content, palette, size }: { content: SignatureContent; palette: SignaturePaletteTokens; size: number }) {
  const qrValue = withQrSource(content.cardUrl || content.websiteHref || "https://example.com");
  if (content.qrUrl) {
    return <img src={content.qrUrl} alt="QR code" style={{ width: size, height: size, objectFit: "contain" }} />;
  }
  const badge = Math.round(size * 0.28);
  return (
    <span style={{ position: "relative", width: size, height: size, display: "inline-flex" }}>
      <QRCodeCanvas
        value={qrValue}
        size={size}
        level="H"
        marginSize={0}
        fgColor={palette.muted}
        bgColor="#ffffff"
      />
      <span
        style={{
          position: "absolute",
          left: "50%",
          top: "50%",
          width: badge,
          height: badge,
          marginLeft: -badge / 2,
          marginTop: -badge / 2,
          borderRadius: badge / 2,
          background: palette.accent,
          border: "3px solid #ffffff",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          overflow: "hidden",
        }}
      >
        {content.logoUrl ? (
          <img src={signatureLogoMark(content.logoUrl)} alt="" style={{ width: badge * 0.55, height: badge * 0.55, objectFit: "contain" }} />
        ) : (
          <span style={{ display: "flex", transform: "scale(0.8)" }}>
            <Spark color="#ffffff" />
          </span>
        )}
      </span>
    </span>
  );
}

function QrPortrait({ content, palette }: Props) {
  const subtitle = [content.designation, content.tagline2].filter(Boolean).join("  •  ");
  return (
    <div
      style={{
        width: ART,
        height: 206,
        boxSizing: "border-box",
        display: "flex",
        alignItems: "center",
        gap: 8,
        padding: "11px 11px 11px 16px",
        overflow: "hidden",
        borderRadius: 29,
        background: "#ffffff",
        boxShadow: "0 7px 8px rgba(85, 108, 135, 0.07)",
        fontFamily: FONT,
      }}
    >
      <a
        href={content.cardUrl || content.websiteHref || "#"}
        target="_blank"
        rel="noopener noreferrer"
        aria-label="Open card"
        style={{ width: 150, flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center", textDecoration: "none" }}
      >
        <QrMark content={content} palette={palette} size={132} />
      </a>
      <div
        style={{
          flex: 1,
          minWidth: 0,
          height: "100%",
          borderRadius: 22,
          background: palette.surface,
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "14px 16px 16px",
        }}
      >
        <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 10, minWidth: 0 }}>
          <div
            style={{
              width: 78,
              height: 78,
              borderRadius: 39,
              flexShrink: 0,
              background: "#ffffff",
              boxShadow: "0 4px 4px rgba(85, 108, 135, 0.1)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Photo
              url={content.photoUrl}
              name={content.fullName}
              width={68}
              height={68}
              radius={34}
              accent={palette.accent}
              surface={palette.surface}
            />
          </div>
          <BrandMark
            company={content.companyName}
            logoUrl={content.logoUrl}
            ink={palette.text}
            accent={palette.accent}
            size={15}
          />
        </div>
        <div style={{ minWidth: 0 }}>
          <p
            style={{
              margin: 0,
              color: palette.text,
              fontSize: 22,
              fontWeight: 600,
              lineHeight: 1.2,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            {content.fullName || "Your name"}
          </p>
          {subtitle ? (
            <p
              style={{
                margin: "4px 0 0",
                color: palette.muted,
                fontSize: 13,
                fontWeight: 500,
                lineHeight: 1.3,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {subtitle}
            </p>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function QrCard({ content, palette }: Props) {
  const qrValue = withQrSource(content.cardUrl || content.websiteHref || "https://example.com");
  return (
    <div
      style={{
        width: ART,
        height: 206,
        boxSizing: "border-box",
        display: "flex",
        alignItems: "stretch",
        gap: 16,
        padding: 12,
        overflow: "hidden",
        borderRadius: 29,
        background: palette.surface,
        boxShadow: "0 7px 8px rgba(85, 108, 135, 0.07)",
        fontFamily: FONT,
      }}
    >
      <div
        style={{
          flex: 1,
          minWidth: 0,
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "8px 4px 8px 12px",
        }}
      >
        {content.designation ? (
          <span
            style={{
              alignSelf: "flex-start",
              maxWidth: "100%",
              background: "#ffffff",
              color: palette.muted,
              border: `1px solid ${palette.border}`,
              borderRadius: 999,
              padding: "6px 12px",
              fontSize: 13,
              fontWeight: 500,
              lineHeight: 1.25,
              boxShadow: "0 1px 2px rgba(85, 108, 135, 0.12)",
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            {content.designation}
          </span>
        ) : (
          <span />
        )}
        <div style={{ minWidth: 0 }}>
          <p
            style={{
              margin: 0,
              color: palette.text,
              fontSize: 24,
              fontWeight: 600,
              lineHeight: 1.15,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            {content.fullName || "Your name"}
          </p>
          {content.email ? (
            <a
              href={`mailto:${content.email}`}
              style={{
                display: "block",
                marginTop: 6,
                color: palette.muted,
                fontSize: 13,
                fontWeight: 500,
                lineHeight: 1.25,
                textDecoration: "none",
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {content.email}
            </a>
          ) : null}
        </div>
        {content.address ? (
          <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0, color: palette.muted }}>
            <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden style={{ flexShrink: 0 }}>
              <path
                fill={palette.accent}
                d="M12 2.4a6.4 6.4 0 0 0-6.4 6.4c0 4.7 6.4 12.8 6.4 12.8s6.4-8.1 6.4-12.8A6.4 6.4 0 0 0 12 2.4Zm0 8.6a2.2 2.2 0 1 1 0-4.4 2.2 2.2 0 0 1 0 4.4Z"
              />
            </svg>
            <span
              style={{
                fontSize: 13,
                fontWeight: 500,
                lineHeight: 1.25,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {content.address}
            </span>
          </div>
        ) : (
          <span />
        )}
      </div>
      <a
        href={qrValue}
        target="_blank"
        rel="noopener noreferrer"
        aria-label="Open card"
        style={{
          width: 182,
          flexShrink: 0,
          borderRadius: 22,
          background: "#ffffff",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          position: "relative",
          textDecoration: "none",
          boxShadow: "0 4px 8px rgba(85, 108, 135, 0.06)",
        }}
      >
        {content.qrUrl ? (
          <img
            src={content.qrUrl}
            alt="QR code"
            style={{ width: 148, height: 148, objectFit: "contain" }}
          />
        ) : (
          <>
            <QRCodeCanvas
              value={qrValue}
              size={132}
              level="H"
              marginSize={0}
              fgColor={palette.muted}
              bgColor="#ffffff"
            />
            <span
              style={{
                position: "absolute",
                left: "50%",
                top: "50%",
                width: 36,
                height: 36,
                marginLeft: -18,
                marginTop: -18,
                borderRadius: 18,
                background: palette.accent,
                border: "3px solid #ffffff",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                overflow: "hidden",
              }}
            >
              {content.logoUrl ? (
                <img src={signatureLogoMark(content.logoUrl)} alt="" style={{ width: 18, height: 18, objectFit: "contain" }} />
              ) : (
                <span style={{ display: "flex", transform: "scale(0.85)" }}>
                  <Spark color="#ffffff" />
                </span>
              )}
            </span>
          </>
        )}
      </a>
    </div>
  );
}

function FollowBand({ content, palette }: Props) {
  const socials = ["instagram", "x", "facebook", "linkedin"] as const;
  return (
    <div
      style={{
        width: ART,
        height: 206,
        boxSizing: "border-box",
        position: "relative",
        overflow: "hidden",
        borderRadius: 29,
        background: palette.surface,
        boxShadow: "0 7px 8px rgba(85, 108, 135, 0.07)",
        fontFamily: FONT,
      }}
    >
      <div
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          top: 0,
          height: 78,
          background: `radial-gradient(90% 160% at 82% -30%, ${hexAlpha(palette.accent, 0.5)} 0%, ${hexAlpha(palette.accent, 0.18)} 46%, transparent 72%), ${hexAlpha(palette.accent, 0.08)}`,
        }}
      />
      <div
        style={{
          position: "relative",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "flex-end",
          gap: 12,
          padding: "18px 22px 16px",
        }}
      >
        <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 16, minWidth: 0 }}>
          <div style={{ position: "relative", width: 86, height: 86, flexShrink: 0 }}>
            <div
              style={{
                width: 86,
                height: 86,
                borderRadius: 43,
                background: "#ffffff",
                boxShadow: "0 4px 6px rgba(85, 108, 135, 0.12)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Photo
                url={content.photoUrl}
                name={content.fullName}
                width={74}
                height={74}
                radius={37}
                accent={palette.accent}
                surface={palette.surface}
              />
            </div>
            <div
              style={{
                position: "absolute",
                right: -2,
                bottom: -2,
                width: 24,
                height: 24,
                borderRadius: 12,
                background: palette.accent,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                boxShadow: "0 1px 2px rgba(85, 108, 135, 0.16)",
                overflow: "hidden",
              }}
            >
              {content.logoUrl ? (
                <img
                  src={signatureLogoMark(content.logoUrl)}
                  alt=""
                  style={{ width: 16, height: 16, objectFit: "contain" }}
                />
              ) : (
                <span style={{ display: "flex", transform: "scale(0.7)" }}>
                  <Spark color="#ffffff" />
                </span>
              )}
            </div>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
            <span style={{ color: palette.muted, fontSize: 13, fontWeight: 500, whiteSpace: "nowrap" }}>
              Follow me at
            </span>
            {socials.map((kind) => (
              <a
                key={kind}
                href={socialLink(content, kind)}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={kind}
                style={{
                  width: 28,
                  height: 28,
                  borderRadius: 8,
                  border: `1px solid ${palette.border}`,
                  background: "#ffffff",
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  flexShrink: 0,
                  textDecoration: "none",
                }}
              >
                <SocialIcon kind={kind} color={palette.text} />
              </a>
            ))}
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16, minWidth: 0 }}>
          <div style={{ minWidth: 0, flex: "1 1 auto" }}>
            <p
              style={{
                margin: 0,
                color: palette.text,
                fontSize: 18,
                fontWeight: 600,
                lineHeight: 1.25,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {content.fullName || "Your name"}
            </p>
            {content.designation || content.companyName ? (
              <p
                style={{
                  margin: "3px 0 0",
                  fontSize: 12,
                  fontWeight: 500,
                  lineHeight: 1.3,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                {content.designation ? <span style={{ color: palette.muted }}>{content.designation}</span> : null}
                {content.designation && content.companyName ? (
                  <span style={{ color: palette.muted }}> at </span>
                ) : null}
                {content.companyName ? <span style={{ color: palette.text }}>{content.companyName}</span> : null}
              </p>
            ) : null}
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 14, minWidth: 0, flexShrink: 1 }}>
            {content.phone ? (
              <a
                href={telHref(content.phone)}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                  color: palette.muted,
                  textDecoration: "none",
                  fontSize: 13,
                  fontWeight: 500,
                  minWidth: 0,
                }}
              >
                <FilledGlyph kind="phone" color={palette.accent} />
                <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{content.phone}</span>
              </a>
            ) : null}
            {content.email ? (
              <a
                href={`mailto:${content.email}`}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                  color: palette.muted,
                  textDecoration: "none",
                  fontSize: 13,
                  fontWeight: 500,
                  minWidth: 0,
                }}
              >
                <FilledGlyph kind="email" color={palette.accent} />
                <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{content.email}</span>
              </a>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}

function PortraitColumn({ content, palette }: Props) {
  const pillFill = hexAlpha(palette.muted, 0.12);
  return (
    <div
      style={{
        width: ART,
        height: 206,
        boxSizing: "border-box",
        display: "flex",
        overflow: "hidden",
        borderRadius: 29,
        background: palette.surface,
        boxShadow: "0 7px 8px rgba(85, 108, 135, 0.07)",
        fontFamily: FONT,
      }}
    >
      <div
        style={{
          width: 188,
          flexShrink: 0,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          gap: 8,
          padding: "16px 14px",
          minWidth: 0,
        }}
      >
        <div
          style={{
            width: 86,
            height: 86,
            borderRadius: 43,
            flexShrink: 0,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            overflow: "hidden",
            background: `linear-gradient(165deg, ${hexAlpha(palette.accent, 0.22)} 16%, ${hexAlpha(palette.accent, 0.55)} 85%)`,
            boxShadow: "0 4px 3px rgba(85, 108, 135, 0.12)",
          }}
        >
          <Photo
            url={content.photoUrl}
            name={content.fullName}
            width={86}
            height={86}
            radius={43}
            accent={palette.accent}
            surface={palette.surface}
          />
        </div>
        <p
          style={{
            margin: "6px 0 0",
            maxWidth: "100%",
            color: palette.text,
            fontSize: 17,
            fontWeight: 600,
            lineHeight: 1.25,
            textAlign: "center",
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
          }}
        >
          {content.fullName || "Your name"}
        </p>
        {content.designation ? (
          <p
            style={{
              margin: 0,
              maxWidth: "100%",
              color: palette.accent,
              fontSize: 12,
              fontWeight: 500,
              lineHeight: 1.25,
              textAlign: "center",
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            {content.designation}
          </p>
        ) : null}
      </div>
      <div style={{ width: 1, alignSelf: "stretch", background: palette.border, flexShrink: 0 }} />
      <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column" }}>
        <div
          style={{
            flex: 1,
            minHeight: 0,
            display: "flex",
            flexDirection: "column",
            justifyContent: "center",
            gap: 12,
            padding: "16px 22px 12px",
          }}
        >
          <BrandMark
            company={content.companyName}
            logoUrl={content.logoUrl}
            ink={palette.text}
            accent={palette.accent}
            size={16}
          />
          {content.tagline ? (
            <p style={{ margin: 0, color: palette.muted, fontSize: 13, lineHeight: 1.45 }}>
              {content.tagline}
            </p>
          ) : null}
        </div>
        <div style={{ height: 1, background: palette.border, flexShrink: 0 }} />
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 10,
            flexWrap: "wrap",
            padding: "12px 22px",
          }}
        >
          {content.phone ? (
            <InfoPill
              kind="phone"
              label={content.phone}
              href={telHref(content.phone)}
              color={palette.muted}
              accent={palette.accent}
              surface={pillFill}
            />
          ) : null}
          {content.email ? (
            <InfoPill
              kind="email"
              label={content.email}
              href={`mailto:${content.email}`}
              color={palette.muted}
              accent={palette.accent}
              surface={pillFill}
            />
          ) : null}
        </div>
      </div>
    </div>
  );
}

function SquarePortrait({ content, palette }: Props) {
  return (
    <div
      style={{
        width: ART,
        height: 206,
        boxSizing: "border-box",
        display: "flex",
        overflow: "hidden",
        borderRadius: 29,
        background: palette.surface,
        boxShadow: "0 7px 8px rgba(85, 108, 135, 0.07)",
        fontFamily: FONT,
      }}
    >
      <div
        style={{
          width: 206,
          height: 206,
          flexShrink: 0,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          overflow: "hidden",
          background: `linear-gradient(165deg, ${hexAlpha(palette.accent, 0.28)} 20%, ${hexAlpha(palette.accent, 0.55)} 100%)`,
        }}
      >
        {content.photoUrl ? (
          <img
            src={content.photoUrl}
            alt={content.fullName || "Portrait"}
            style={{ width: "100%", height: "100%", objectFit: "cover", objectPosition: "center top" }}
          />
        ) : (
          <span style={{ color: "#ffffff", fontSize: 48, fontWeight: 700, letterSpacing: "0.04em" }}>
            {initials(content.fullName)}
          </span>
        )}
      </div>
      <div
        style={{
          flex: 1,
          minWidth: 0,
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          gap: 10,
          padding: "16px 20px 16px 22px",
        }}
      >
        {content.email ? (
          <SoftPill
            icon="email"
            label={content.email}
            href={`mailto:${content.email}`}
            color={palette.muted}
            accent={palette.accent}
          />
        ) : null}
        <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
          <p
            style={{
              margin: 0,
              minWidth: 0,
              color: palette.text,
              fontSize: 30,
              fontWeight: 600,
              lineHeight: 1.15,
              letterSpacing: "-0.03em",
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            {content.fullName || "Your name"}
          </p>
          <CheckBadge color={palette.accent} />
        </div>
        {content.designation || content.tagline2 ? (
          <p
            style={{
              margin: 0,
              fontSize: 13,
              fontWeight: 500,
              lineHeight: 1.3,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            {content.designation ? <span style={{ color: palette.muted }}>{content.designation}</span> : null}
            {content.designation && content.tagline2 ? (
              <span style={{ color: palette.muted }}>{"  •  "}</span>
            ) : null}
            {content.tagline2 ? <span style={{ color: palette.accent }}>{content.tagline2}</span> : null}
          </p>
        ) : null}
        {content.tagline ? (
          <p style={{ margin: 0, color: palette.muted, fontSize: 13, lineHeight: 1.45 }}>
            {content.tagline}
          </p>
        ) : null}
      </div>
    </div>
  );
}

function GradientBand({ content, palette }: Props) {
  const subtitle = [content.designation, content.tagline2].filter(Boolean).join("  •  ");
  return (
    <div
      style={{
        width: ART,
        height: 206,
        position: "relative",
        overflow: "hidden",
        boxSizing: "border-box",
        borderRadius: 29,
        background: palette.surface,
        boxShadow: "0 7px 8px rgba(85, 108, 135, 0.07)",
        fontFamily: FONT,
      }}
    >
      <div
        aria-hidden
        style={{
          position: "absolute",
          inset: 0,
          background: [
            `radial-gradient(280px 140px at 72% 18%, ${hexAlpha(palette.accent, 0.42)}, transparent 70%)`,
            `radial-gradient(220px 120px at 92% 42%, ${hexAlpha(palette.accent, 0.22)}, transparent 72%)`,
            `radial-gradient(240px 110px at 18% 0%, ${hexAlpha(palette.accent, 0.14)}, transparent 70%)`,
          ].join(", "),
        }}
      />
      <div
        aria-hidden
        style={{
          position: "absolute",
          left: 10,
          right: 10,
          top: 58,
          bottom: 10,
          background: "#ffffff",
          border: `1px solid ${palette.border}`,
          borderRadius: "14px 14px 22px 22px",
          boxShadow: "0 1px 3px rgba(85, 108, 135, 0.12)",
        }}
      />
      <div
        style={{
          position: "absolute",
          left: 24,
          top: 20,
          width: 108,
          height: 108,
          boxSizing: "border-box",
          borderRadius: 54,
          border: "3px solid #ffffff",
          boxShadow: "0 4px 4px rgba(85, 108, 135, 0.1)",
          overflow: "hidden",
          background: `linear-gradient(165deg, ${hexAlpha(palette.accent, 0.16)}, ${hexAlpha(palette.accent, 0.42)})`,
        }}
      >
        <Photo
          url={content.photoUrl}
          name={content.fullName}
          width={102}
          height={102}
          radius={51}
          accent={palette.accent}
          surface="#ffffff"
        />
      </div>
      <div
        style={{
          position: "absolute",
          left: 148,
          right: 22,
          top: 74,
          display: "flex",
          alignItems: "center",
          gap: 12,
          minWidth: 0,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0, flex: "1 1 auto" }}>
          <p
            style={{
              margin: 0,
              minWidth: 0,
              color: palette.text,
              fontSize: 22,
              fontWeight: 600,
              lineHeight: 1.15,
              letterSpacing: "-0.02em",
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            {content.fullName || "Your name"}
          </p>
          <CheckBadge color={palette.accent} />
        </div>
        <span style={{ flexShrink: 0 }}>
          <SocialRow content={content} color={palette.text} />
        </span>
      </div>
      {subtitle ? (
        <p
          style={{
            position: "absolute",
            left: 148,
            right: 28,
            top: 104,
            margin: 0,
            color: palette.muted,
            fontSize: 13,
            fontWeight: 500,
            lineHeight: 1.3,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
          }}
        >
          {subtitle}
        </p>
      ) : null}
      <div
        style={{
          position: "absolute",
          left: 24,
          right: 24,
          bottom: 22,
          display: "flex",
          justifyContent: "center",
          flexWrap: "wrap",
          gap: 10,
        }}
      >
        {content.phone ? (
          <SoftPill
            icon="phone"
            label={content.phone}
            href={telHref(content.phone)}
            color={palette.muted}
            accent={palette.accent}
          />
        ) : null}
        {content.email ? (
          <SoftPill
            icon="email"
            label={content.email}
            href={`mailto:${content.email}`}
            color={palette.muted}
            accent={palette.accent}
          />
        ) : null}
        {content.websiteLabel ? (
          <SoftPill
            icon="website"
            label={content.websiteLabel}
            href={content.websiteHref || "#"}
            color={palette.muted}
            accent={palette.accent}
            external
          />
        ) : null}
      </div>
    </div>
  );
}

function ProfileSplit({ content, palette }: Props) {
  return (
    <div
      style={{
        width: ART,
        height: 200,
        boxSizing: "border-box",
        display: "flex",
        alignItems: "center",
        gap: 16,
        padding: "16px 20px",
        background: "#ffffff",
        borderRadius: 30,
        boxShadow: "0 7px 8px rgba(85, 108, 135, 0.07)",
        fontFamily: FONT,
        overflow: "hidden",
      }}
    >
      <div
        style={{
          width: 168,
          flexShrink: 0,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: 8,
          minWidth: 0,
        }}
      >
        <HaloPhoto
          url={content.photoUrl}
          name={content.fullName}
          accent={palette.accent}
          surface={palette.surface}
        />
        <Name text={content.fullName} color={palette.text} size={18} align="center" />
        {content.designation ? (
          <p
            style={{
              margin: 0,
              width: "100%",
              color: palette.accent,
              fontSize: 12,
              fontWeight: 500,
              lineHeight: 1.25,
              textAlign: "center",
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            {content.designation}
          </p>
        ) : null}
      </div>
      <div
        style={{
          width: 1,
          alignSelf: "stretch",
          margin: "12px 0",
          background: palette.border,
          flexShrink: 0,
        }}
      />
      <div
        style={{
          flex: 1,
          minWidth: 0,
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          gap: 12,
        }}
      >
        <BrandMark
          company={content.companyName}
          logoUrl={content.logoUrl}
          ink={palette.text}
          accent={palette.accent}
        />
        {content.tagline ? (
          <p style={{ margin: 0, color: palette.muted, fontSize: 13, lineHeight: 1.45 }}>
            {content.tagline}
          </p>
        ) : null}
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, minWidth: 0 }}>
          {content.phone ? (
            <InfoPill
              kind="phone"
              label={content.phone}
              href={telHref(content.phone)}
              color={palette.muted}
              accent={palette.accent}
              surface={palette.surface}
            />
          ) : null}
          {content.email ? (
            <InfoPill
              kind="email"
              label={content.email}
              href={`mailto:${content.email}`}
              color={palette.muted}
              accent={palette.accent}
              surface={palette.surface}
            />
          ) : null}
        </div>
      </div>
    </div>
  );
}

function PortraitPanel({ content, palette }: Props) {
  return (
    <div
      style={{
        width: ART,
        height: 210,
        boxSizing: "border-box",
        display: "flex",
        gap: 10,
        padding: 12,
        background: "#ffffff",
        borderRadius: 28,
        boxShadow: "0 6px 10px rgba(85, 108, 135, 0.08)",
        fontFamily: FONT,
        overflow: "hidden",
      }}
    >
      <Photo
        url={content.photoUrl}
        name={content.fullName}
        width={150}
        height={186}
        radius={16}
        accent={palette.accent}
        surface={palette.surface}
      />
      <div
        style={{
          flex: 1,
          minWidth: 0,
          background: palette.surface,
          borderRadius: 20,
          padding: "14px 16px",
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          gap: 8,
        }}
      >
        {content.designation ? <RolePill label={content.designation} color={palette.muted} /> : null}
        <BrandMark
          company={content.companyName}
          logoUrl={content.logoUrl}
          ink={palette.text}
          accent={palette.accent}
        />
        <Name text={content.fullName} color={palette.text} size={24} />
        <ContactStack
          content={content}
          color={palette.muted}
          kinds={["email", "address"]}
        />
      </div>
    </div>
  );
}

function ContactPills({ content, palette }: Props) {
  return (
    <div
      style={{
        width: ART,
        height: 210,
        boxSizing: "border-box",
        display: "flex",
        gap: 12,
        padding: 14,
        background: palette.surface,
        borderRadius: 28,
        fontFamily: FONT,
        overflow: "hidden",
      }}
    >
      <div
        style={{
          width: 228,
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          gap: 12,
          minWidth: 0,
        }}
      >
        <BrandMark
          company={content.companyName}
          logoUrl={content.logoUrl}
          ink={palette.text}
          accent={palette.accent}
          size={15}
        />
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {content.phone ? (
            <SoftPill icon="phone" label={content.phone} href={telHref(content.phone)} color={palette.muted} accent={palette.accent} />
          ) : null}
          {content.email ? (
            <SoftPill icon="email" label={content.email} href={`mailto:${content.email}`} color={palette.muted} accent={palette.accent} />
          ) : null}
          {content.websiteLabel ? (
            <SoftPill
              icon="website"
              label={content.websiteLabel}
              href={content.websiteHref || "#"}
              color={palette.muted}
              accent={palette.accent}
              external
            />
          ) : null}
        </div>
      </div>
      <div
        style={{
          flex: 1,
          minWidth: 0,
          background: "#ffffff",
          borderRadius: 22,
          padding: "16px 18px",
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          gap: 8,
        }}
      >
        {content.designation ? (
          <span
            style={{
              alignSelf: "flex-start",
              maxWidth: "100%",
              background: palette.primary,
              color: "#ffffff",
              borderRadius: 999,
              padding: "4px 10px",
              fontSize: 11,
              fontWeight: 600,
              lineHeight: 1.3,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            {content.designation}
          </span>
        ) : null}
        <Name text={content.fullName} color={palette.text} size={28} />
        {content.tagline ? (
          <p style={{ margin: 0, color: palette.muted, fontSize: 12, lineHeight: 1.45 }}>
            {content.tagline}
          </p>
        ) : null}
      </div>
    </div>
  );
}

function CirclePortrait({ content, palette }: Props) {
  const role = [content.designation, content.companyName].filter(Boolean);
  return (
    <div
      style={{
        width: ART,
        height: 206,
        boxSizing: "border-box",
        display: "flex",
        alignItems: "center",
        gap: 16,
        padding: "16px 18px",
        background: "#ffffff",
        borderRadius: 28,
        boxShadow: "0 6px 10px rgba(85, 108, 135, 0.08)",
        fontFamily: FONT,
        overflow: "hidden",
      }}
    >
      <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 8 }}>
        {content.logoUrl ? (
          <BrandMark
            company={content.companyName}
            logoUrl={content.logoUrl}
            ink={palette.text}
            accent={palette.accent}
          />
        ) : null}
        <Name text={content.fullName} color={palette.text} size={28} />
        {role.length ? (
          <p style={{ margin: 0, fontSize: 13, lineHeight: 1.35, color: palette.muted }}>
            {content.designation}
            {content.designation && content.companyName ? " at " : ""}
            {content.companyName ? (
              <span style={{ color: palette.accent, fontWeight: 600 }}>{content.companyName}</span>
            ) : null}
          </p>
        ) : null}
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 4 }}>
          {content.phone ? (
            <SoftPill icon="phone" label={content.phone} href={telHref(content.phone)} color={palette.muted} accent={palette.accent} />
          ) : null}
          {content.email ? (
            <SoftPill icon="email" label={content.email} href={`mailto:${content.email}`} color={palette.muted} accent={palette.accent} />
          ) : null}
        </div>
      </div>
      <DottedPortrait
        url={content.photoUrl}
        name={content.fullName}
        accent={palette.accent}
        surface={palette.surface}
      />
    </div>
  );
}

function SocialBar({ content, palette }: Props) {
  const subtitle = [content.designation, content.tagline2].filter(Boolean).join("  •  ");
  return (
    <div
      style={{
        width: ART,
        height: 188,
        boxSizing: "border-box",
        display: "flex",
        flexDirection: "column",
        gap: 12,
        padding: 14,
        background: "#ffffff",
        borderRadius: 28,
        boxShadow: "0 6px 10px rgba(85, 108, 135, 0.08)",
        fontFamily: FONT,
        overflow: "hidden",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0 }}>
        <BrandMark
          company={content.companyName}
          logoUrl={content.logoUrl}
          ink={palette.text}
          accent={palette.accent}
        />
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, minWidth: 0, flex: "1 1 auto", overflow: "hidden" }}>
          {content.phone ? (
            <SoftPill icon="phone" label={content.phone} href={telHref(content.phone)} color={palette.muted} accent={palette.accent} />
          ) : null}
          {content.email ? (
            <SoftPill icon="email" label={content.email} href={`mailto:${content.email}`} color={palette.muted} accent={palette.accent} />
          ) : null}
        </div>
      </div>
      <div
        style={{
          flex: 1,
          minHeight: 0,
          background: palette.surface,
          borderRadius: 18,
          padding: "10px 12px",
          display: "flex",
          alignItems: "center",
          gap: 12,
        }}
      >
        <Photo
          url={content.photoUrl}
          name={content.fullName}
          width={52}
          height={52}
          radius={26}
          accent={palette.accent}
          surface="#ffffff"
        />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <Name text={content.fullName} color={palette.text} size={18} />
            <CheckBadge color={palette.accent} />
          </div>
          {subtitle ? (
            <p
              style={{
                margin: "2px 0 0",
                color: palette.muted,
                fontSize: 12,
                lineHeight: 1.3,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {subtitle}
            </p>
          ) : null}
        </div>
        <SocialRow content={content} color={palette.muted} />
      </div>
    </div>
  );
}

function LogoBar({ content, palette }: Props) {
  return (
    <BarShell palette={palette} height={124}>
      <BarCopy content={content} palette={palette} />
      <LogoSlot
        logoUrl={content.logoUrl}
        company={content.companyName}
        color={palette.text}
      />
    </BarShell>
  );
}

function PhotoBar({ content, palette }: Props) {
  return (
    <BarShell palette={palette} height={136}>
      <Photo
        url={content.photoUrl}
        name={content.fullName}
        width={72}
        height={72}
        radius={36}
        accent={palette.accent}
        surface={palette.surface}
        ring={palette.border}
      />
      <BarCopy content={content} palette={palette} />
      <LogoSlot
        logoUrl={content.logoUrl}
        company={content.companyName}
        color={palette.text}
      />
    </BarShell>
  );
}

function BluePortrait({ content, palette }: Props) {
  const role = [content.designation, content.companyName].filter(Boolean).join(" · ");
  return (
    <div
      style={{
        width: ART,
        height: 152,
        boxSizing: "border-box",
        display: "flex",
        alignItems: "center",
        gap: 14,
        padding: "14px 16px",
        background: palette.surface,
        borderRadius: 12,
        fontFamily: FONT,
        color: palette.text,
        overflow: "hidden",
      }}
    >
      <Photo
        url={content.photoUrl}
        name={content.fullName}
        width={78}
        height={78}
        radius={39}
        accent={palette.text}
        surface={palette.secondary}
        ring={palette.text}
      />
      <div style={{ flex: 1, minWidth: 0 }}>
        <Name text={content.fullName} color={palette.text} size={18} />
        {role ? (
          <p
            style={{
              margin: "2px 0 0",
              color: palette.muted,
              fontSize: 13,
              lineHeight: 1.3,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            {role}
          </p>
        ) : null}
      </div>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 8, minWidth: 0, maxWidth: 230, flexShrink: 0 }}>
        <ContactStack content={content} color={palette.text} kinds={["email", "website", "phone"]} align="end" />
        <SocialRow content={content} color={palette.text} />
      </div>
    </div>
  );
}

function BarShell({
  palette,
  height,
  children,
}: {
  palette: SignaturePaletteTokens;
  height: number;
  children: ReactNode;
}) {
  return (
    <div
      style={{
        width: ART,
        height,
        boxSizing: "border-box",
        display: "flex",
        alignItems: "center",
        gap: 14,
        padding: "14px 16px",
        background: palette.surface,
        border: `1px solid ${palette.border}`,
        borderRadius: 12,
        fontFamily: FONT,
        overflow: "hidden",
      }}
    >
      {children}
    </div>
  );
}

function BarCopy({ content, palette }: Props) {
  return (
    <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 4 }}>
      <Name text={content.fullName} color={palette.text} size={15} />
      {content.designation ? (
        <p
          style={{
            margin: 0,
            color: palette.muted,
            fontSize: 12,
            lineHeight: 1.3,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
          }}
        >
          {content.designation}
        </p>
      ) : null}
      <ContactStack content={content} color={palette.primary} kinds={["email", "website", "phone"]} />
    </div>
  );
}

function Name({
  text,
  color,
  size,
  align = "left",
}: {
  text: string;
  color: string;
  size: number;
  align?: "left" | "center";
}) {
  return (
    <p
      style={{
        margin: 0,
        width: "100%",
        color,
        fontSize: size,
        fontWeight: 600,
        lineHeight: 1.15,
        letterSpacing: "-0.02em",
        textAlign: align,
        overflow: "hidden",
        textOverflow: "ellipsis",
        whiteSpace: "nowrap",
      }}
    >
      {text || "Your name"}
    </p>
  );
}

function RolePill({ label, color }: { label: string; color: string }) {
  return (
    <span
      style={{
        alignSelf: "flex-start",
        maxWidth: "100%",
        color,
        background: "rgba(255,255,255,0.72)",
        borderRadius: 999,
        padding: "3px 9px",
        fontSize: 11,
        fontWeight: 600,
        lineHeight: 1.3,
        overflow: "hidden",
        textOverflow: "ellipsis",
        whiteSpace: "nowrap",
      }}
    >
      {label}
    </span>
  );
}

function BrandMark({
  company,
  logoUrl,
  ink,
  accent,
  size = 14,
}: {
  company: string;
  logoUrl: string;
  ink: string;
  accent: string;
  size?: number;
}) {
  if (logoUrl) {
    return (
      <img
        src={logoUrl}
        alt={company || "Logo"}
        style={{ height: 28, maxWidth: 168, objectFit: "contain", objectPosition: "left center" }}
      />
    );
  }
  const parts = company.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return null;
  const [first, ...rest] = parts;
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 7, minWidth: 0, maxWidth: "100%" }}>
      <Spark color={accent} />
      <span
        style={{
          fontSize: size,
          fontWeight: 700,
          letterSpacing: "-0.03em",
          color: ink,
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
        }}
      >
        {first}
        {rest.length ? " " : ""}
        {rest.length ? <span style={{ color: accent }}>{rest.join(" ")}</span> : null}
      </span>
    </span>
  );
}

function LogoSlot({
  logoUrl,
  company,
  color,
}: {
  logoUrl: string;
  company: string;
  color: string;
}) {
  if (logoUrl) {
    return (
      <img
        src={logoUrl}
        alt={company || "Logo"}
        style={{ height: 32, maxWidth: 168, objectFit: "contain" }}
      />
    );
  }
  if (!company) return null;
  return (
    <span
      style={{
        maxWidth: 168,
        color,
        fontSize: 13,
        fontWeight: 700,
        lineHeight: 1.2,
        textAlign: "right",
      }}
    >
      {company}
    </span>
  );
}

function DottedPortrait({
  url,
  name,
  accent,
  surface,
}: {
  url: string;
  name: string;
  accent: string;
  surface: string;
}) {
  return (
    <div style={{ position: "relative", width: 164, height: 164, flexShrink: 0 }}>
      <svg width="164" height="164" viewBox="0 0 164 164" aria-hidden style={{ position: "absolute", inset: 0 }}>
        <circle cx="82" cy="82" r="78" fill="none" stroke={accent} strokeWidth="1.4" strokeDasharray="1.5 4.5" opacity="0.85" />
      </svg>
      <div style={{ position: "absolute", left: 22, top: 22 }}>
        <Photo
          url={url}
          name={name}
          width={120}
          height={120}
          radius={60}
          accent={accent}
          surface={surface}
        />
      </div>
    </div>
  );
}

function HaloPhoto({
  url,
  name,
  accent,
  surface,
}: {
  url: string;
  name: string;
  accent: string;
  surface: string;
}) {
  return (
    <div
      style={{
        width: 96,
        height: 96,
        borderRadius: 48,
        flexShrink: 0,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: `radial-gradient(circle at 50% 42%, #ffffff 0%, ${hexAlpha(accent, 0.16)} 46%, ${hexAlpha(accent, 0.42)} 100%)`,
        boxShadow: "0 4px 4px rgba(85, 108, 135, 0.09)",
      }}
    >
      <Photo url={url} name={name} width={84} height={84} radius={42} accent={accent} surface={surface} />
    </div>
  );
}

function InfoPill({
  kind,
  label,
  href,
  color,
  accent,
  surface,
}: {
  kind: "phone" | "email";
  label: string;
  href: string;
  color: string;
  accent: string;
  surface: string;
}) {
  return (
    <a
      href={href}
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 8,
        maxWidth: "100%",
        minWidth: 0,
        background: surface,
        color,
        textDecoration: "none",
        borderRadius: 999,
        padding: "4px 10px 4px 4px",
        fontSize: 12,
        fontWeight: 500,
        lineHeight: 1.25,
      }}
    >
      <span
        style={{
          width: 26,
          height: 26,
          borderRadius: 13,
          background: "#ffffff",
          boxShadow: "0 1px 2px rgba(85, 108, 135, 0.16)",
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          flexShrink: 0,
        }}
      >
        <FilledGlyph kind={kind} color={accent} />
      </span>
      <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{label}</span>
    </a>
  );
}

function FilledGlyph({ kind, color }: { kind: "phone" | "email"; color: string }) {
  if (kind === "phone") {
    return (
      <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden>
        <path
          fill={color}
          d="M7.2 3.6c.5-.5 1.3-.6 1.9-.2l1.8 1.1c.5.3.8.9.7 1.5l-.3 1.8c-.1.5.1 1 .5 1.3l2.2 2.2c.3.3.8.5 1.3.4l1.8-.3c.6-.1 1.2.2 1.5.7l1.1 1.8c.4.6.3 1.4-.2 1.9l-1.1 1.1c-.6.6-1.4.8-2.2.6-2.2-.4-5.4-2-8.2-4.8S4.4 8.4 4 6.2c-.2-.8 0-1.6.6-2.2l1.1-1.1Z"
        />
      </svg>
    );
  }
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden>
      <path
        fill={color}
        d="M4.8 6.2A2.2 2.2 0 0 1 7 4h10a2.2 2.2 0 0 1 2.2 2.2v.3L12 12.1 4.8 6.5v-.3Zm0 2.6 6.6 5.1c.4.3.9.3 1.2 0l6.6-5.1V17A2.2 2.2 0 0 1 17 19.2H7A2.2 2.2 0 0 1 4.8 17V8.8Z"
      />
    </svg>
  );
}

function Photo({
  url,
  name,
  width,
  height,
  radius,
  accent,
  surface,
  ring,
}: {
  url: string;
  name: string;
  width: number;
  height: number;
  radius: number;
  accent: string;
  surface: string;
  ring?: string;
}) {
  const style = {
    width,
    height,
    borderRadius: radius,
    flexShrink: 0,
    objectFit: "cover" as const,
    background: `linear-gradient(160deg, ${accent}, ${surface})`,
    boxShadow: ring ? `0 0 0 2px ${ring}` : undefined,
  };
  if (url) {
    return <img src={url} alt={name || "Portrait"} style={style} />;
  }
  return (
    <div
      style={{
        ...style,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        color: "#ffffff",
        fontWeight: 700,
        fontSize: Math.max(14, Math.round(width * 0.28)),
        letterSpacing: "0.04em",
      }}
    >
      {initials(name)}
    </div>
  );
}

type ContactKind = "email" | "website" | "phone" | "address";

function ContactStack({
  content,
  color,
  kinds,
  align = "start",
}: {
  content: SignatureContent;
  color: string;
  kinds: ContactKind[];
  align?: "start" | "end";
}) {
  const rows = kinds
    .map((kind) => contactItem(content, kind))
    .filter((row): row is ContactItem => Boolean(row));
  if (!rows.length) return null;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 3, minWidth: 0 }}>
      {rows.map((row) => (
        <a
          key={row.kind}
          href={row.href}
          target={row.external ? "_blank" : undefined}
          rel={row.external ? "noopener noreferrer" : undefined}
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: align === "end" ? "flex-end" : "flex-start",
            gap: 6,
            color,
            textDecoration: "none",
            fontSize: 12,
            lineHeight: 1.3,
            minWidth: 0,
          }}
        >
          <MiniIcon kind={row.kind} color={color} />
          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {row.label}
          </span>
        </a>
      ))}
    </div>
  );
}

function SoftPill({
  icon,
  label,
  href,
  color,
  accent,
  external,
}: {
  icon: ContactKind;
  label: string;
  href: string;
  color: string;
  accent: string;
  external?: boolean;
}) {
  return (
    <a
      href={href}
      target={external ? "_blank" : undefined}
      rel={external ? "noopener noreferrer" : undefined}
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 8,
        maxWidth: "100%",
        minWidth: 0,
        flex: "0 1 auto",
        background: "#ffffff",
        color,
        textDecoration: "none",
        borderRadius: 999,
        padding: "5px 10px 5px 5px",
        fontSize: 12,
        lineHeight: 1.2,
        boxShadow: "0 1px 2px rgba(33, 31, 84, 0.06)",
      }}
    >
      <span
        style={{
          width: 22,
          height: 22,
          borderRadius: 11,
          background: hexAlpha(accent, 0.14),
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          flexShrink: 0,
        }}
      >
        <MiniIcon kind={icon} color={accent} />
      </span>
      <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{label}</span>
    </a>
  );
}

type ContactItem = { kind: ContactKind; label: string; href: string; external?: boolean };

function contactItem(content: SignatureContent, kind: ContactKind): ContactItem | null {
  if (kind === "email" && content.email) {
    return { kind, label: content.email, href: `mailto:${content.email}` };
  }
  if (kind === "phone" && content.phone) {
    return { kind, label: content.phone, href: telHref(content.phone) };
  }
  if (kind === "website" && content.websiteLabel) {
    return { kind, label: content.websiteLabel, href: content.websiteHref || "#", external: true };
  }
  if (kind === "address" && content.address) {
    return { kind, label: content.address, href: "#", external: false };
  }
  return null;
}

function socialLink(
  content: SignatureContent,
  kind: "instagram" | "x" | "facebook" | "linkedin",
): string {
  const specific = content.socials?.[kind]?.trim();
  if (specific) return specific;
  return content.websiteHref || content.cardUrl || "#";
}

function SocialRow({ content, color }: { content: SignatureContent; color: string }) {
  const kinds = ["instagram", "x", "facebook", "linkedin"] as const;
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
      {kinds.map((kind) => (
        <a key={kind} href={socialLink(content, kind)} target="_blank" rel="noopener noreferrer" aria-label={kind} style={{ color, display: "inline-flex" }}>
          <SocialIcon kind={kind} color={color} />
        </a>
      ))}
    </span>
  );
}

function CheckBadge({ color }: { color: string }) {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden style={{ flexShrink: 0 }}>
      <circle cx="7" cy="7" r="7" fill={color} />
      <path d="M4 7.1 6.1 9.2 10 4.8" fill="none" stroke="#fff" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function Spark({ color }: { color: string }) {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden style={{ flexShrink: 0 }}>
      <circle cx="4" cy="5" r="1.7" fill={color} />
      <circle cx="8.4" cy="3.1" r="1.15" fill={color} opacity="0.5" />
      <circle cx="12" cy="6" r="1.45" fill={color} />
      <circle cx="6" cy="9.2" r="1.25" fill={color} opacity="0.7" />
      <circle cx="10.6" cy="11" r="1.7" fill={color} />
    </svg>
  );
}

function MiniIcon({ kind, color }: { kind: ContactKind; color: string }) {
  const common = {
    width: 12,
    height: 12,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: color,
    strokeWidth: 1.8,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
  };
  if (kind === "phone") {
    return (
      <svg {...common}>
        <path d="M6.5 3.8c.4-.4 1.1-.5 1.6-.2l2.2 1.2c.5.3.8.8.7 1.4l-.4 2.1c-.1.4.1.8.4 1.1l2.6 2.6c.3.3.7.5 1.1.4l2.1-.4c.6-.1 1.1.2 1.4.7l1.2 2.2c.3.5.2 1.2-.2 1.6l-1.3 1.3c-.5.5-1.2.7-1.9.6-2.1-.3-5.1-1.8-7.8-4.5-2.7-2.7-4.2-5.7-4.5-7.8-.1-.7.1-1.4.6-1.9Z" />
      </svg>
    );
  }
  if (kind === "email") {
    return (
      <svg {...common}>
        <rect x="3.5" y="6" width="17" height="12" rx="2" />
        <path d="m4.2 7.4 7.8 5.4 7.8-5.4" />
      </svg>
    );
  }
  if (kind === "address") {
    return (
      <svg {...common}>
        <path d="M12 21s6.5-5.2 6.5-10.2A6.5 6.5 0 0 0 5.5 10.8C5.5 15.8 12 21 12 21Z" />
        <circle cx="12" cy="10.6" r="2.1" />
      </svg>
    );
  }
  if (kind === "website") {
    return (
      <svg {...common}>
        <circle cx="12" cy="12" r="8.2" />
        <path d="M4 12h16" />
        <path d="M12 3.8c2.2 2.2 3.4 5 3.4 8.2s-1.2 6-3.4 8.2c-2.2-2.2-3.4-5-3.4-8.2s1.2-6 3.4-8.2Z" />
      </svg>
    );
  }
  return (
    <svg {...common}>
      <path d="M10 13a5 5 0 0 0 7.1.4l1.5-1.5a5 5 0 0 0-7.1-7.1L10.2 6" />
      <path d="M14 11a5 5 0 0 0-7.1-.4L5.4 12a5 5 0 0 0 7.1 7.1l1.3-1.2" />
    </svg>
  );
}

function SocialIcon({
  kind,
  color,
}: {
  kind: "instagram" | "x" | "facebook" | "linkedin";
  color: string;
}) {
  const common = { width: 14, height: 14, viewBox: "0 0 24 24", fill: color, "aria-hidden": true };
  if (kind === "instagram") {
    return (
      <svg {...common}>
        <path d="M8 3h8a5 5 0 0 1 5 5v8a5 5 0 0 1-5 5H8a5 5 0 0 1-5-5V8a5 5 0 0 1 5-5Zm8.2 2.2h.01M12 8.2A3.8 3.8 0 1 0 12 15.8 3.8 3.8 0 0 0 12 8.2Z" fill="none" stroke={color} strokeWidth="1.7" />
        <circle cx="17.2" cy="6.8" r="0.9" />
      </svg>
    );
  }
  if (kind === "x") {
    return (
      <svg {...common}>
        <path d="M5 4.5h3.2l3.3 4.4L15.6 4.5H19l-5.2 6.6L19.4 19.5h-3.2l-3.6-4.8-4.4 4.8H4.8l5.6-7.1L5 4.5Z" />
      </svg>
    );
  }
  if (kind === "facebook") {
    return (
      <svg {...common}>
        <path d="M14.2 20v-6.2h2.1l.3-2.4h-2.4V9.8c0-.7.2-1.2 1.2-1.2H16.7V6.4c-.3 0-1.1-.1-2.1-.1-2.1 0-3.5 1.3-3.5 3.6v1.5H8.8v2.4h2.3V20h3.1Z" />
      </svg>
    );
  }
  return (
    <svg {...common}>
      <path d="M6.2 9.2H8.6V19H6.2V9.2ZM7.4 5.1a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3ZM10.4 9.2h2.3v1.3h.1c.3-.6 1.1-1.4 2.4-1.4 2.5 0 3 1.6 3 3.7V19h-2.4v-5.3c0-1.3 0-2.9-1.8-2.9s-2 1.4-2 2.8V19h-2.4V9.2h.8Z" />
    </svg>
  );
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const letters = `${parts[0]?.[0] || ""}${parts[1]?.[0] || ""}`.toUpperCase();
  return letters || "?";
}

function telHref(phone: string): string {
  return `tel:${phone.replace(/[^\d+]/g, "")}`;
}

function hexAlpha(hex: string, alpha: number): string {
  const raw = hex.replace("#", "").trim();
  const full = raw.length === 3 ? raw.split("").map((c) => c + c).join("") : raw;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return hex;
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}
