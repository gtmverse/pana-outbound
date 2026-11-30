import type { SignatureContent } from "@/lib/emailSignatureLayouts";
import {
  BRIX_ART_WIDTH,
  HTML_01_BORDER,
  HTML_01_HEIGHT,
  HTML_01_INNER_RADIUS,
  HTML_01_LAYOUT_ID,
  HTML_01_PAD,
  HTML_01_PHOTO_RATIO,
  HTML_01_RADIUS,
  HTML_01_TOP_RATIO,
  HTML_01_WIDTH,
  HTML_02_HEIGHT,
  HTML_02_LAYOUT_ID,
  HTML_02_LEFT_W,
  HTML_02_PAD_X,
  HTML_02_PAD_Y,
  HTML_02_PHOTO,
  HTML_02_RADIUS,
  HTML_02_WIDTH,
  HTML_03_HEIGHT,
  HTML_03_LAYOUT_ID,
  HTML_03_LEFT_W,
  HTML_03_PAD_X,
  HTML_03_PAD_Y,
  HTML_03_RADIUS,
  HTML_03_WIDTH,
  HTML_04_BADGE_H,
  HTML_04_BADGE_W,
  HTML_04_HEIGHT,
  HTML_04_LAYOUT_ID,
  HTML_04_LEFT_W,
  HTML_04_PAD_X,
  HTML_04_PAD_Y,
  HTML_04_PHOTO,
  HTML_04_PHOTO_RADIUS,
  HTML_04_RADIUS,
  HTML_04_WIDTH,
  classicSplitColorsFromPalette,
  logoSplitColorsFromPalette,
  portraitBadgeColorsFromPalette,
  welingColorsFromPalette,
  type BrixLayoutConfig,
} from "@/lib/brixSignatureCatalog";
import type { SignaturePaletteTokens } from "@/lib/signaturePalettes";
import { renderNewSignature } from "@/components/email-signature/NewSignatureCards";
import { signatureLogoOnDark } from "@/lib/signatureGallerySample";
import type { ReactNode } from "react";
import {
  EditableSignatureText,
  EditableSignatureMedia,
  useSignatureEdit,
} from "@/components/email-signature/SignatureEditContext";

export function BrixSignatureArt({
  config,
  content,
  palette,
}: {
  config: BrixLayoutConfig | null;
  content: SignatureContent;
  palette: SignaturePaletteTokens;
}) {
  if (!config) {
    return (
      <div
        className="flex items-center justify-center rounded-[28px] border border-dashed border-gray-200 bg-white text-center"
        style={{ width: BRIX_ART_WIDTH, minHeight: 180 }}
      >
        <p className="max-w-[280px] text-sm leading-6 text-gray-500">
          No signature templates yet. Paste the HTML and they will show here.
        </p>
      </div>
    );
  }

  if (config.id === HTML_01_LAYOUT_ID) {
    return <WelingHarmonicCard content={content} palette={palette} />;
  }

  if (config.id === HTML_02_LAYOUT_ID) {
    return <ClassicSplitCard content={content} palette={palette} />;
  }

  if (config.id === HTML_03_LAYOUT_ID) {
    return <LogoSplitCard content={content} palette={palette} />;
  }

  if (config.id === HTML_04_LAYOUT_ID) {
    return <PortraitBadgeCard content={content} palette={palette} />;
  }

  const extra = renderNewSignature(config.id, content, palette);
  if (extra) return extra;

  return (
    <div
      className="flex items-center justify-center rounded-[28px] border border-dashed border-gray-200 bg-white text-center"
      style={{ width: BRIX_ART_WIDTH, minHeight: 180 }}
    >
      <p className="text-sm text-gray-500">{config.name}</p>
    </div>
  );
}

function WelingHarmonicCard({
  content,
  palette,
}: {
  content: SignatureContent;
  palette: SignaturePaletteTokens;
}) {
  const { editable } = useSignatureEdit();
  const colors = welingColorsFromPalette(palette);
  const role = content.designation || "CEO & CREATIVE DIRECTOR";
  const name = content.fullName || "Your name";
  const line1 = content.tagline;
  const line2 = content.tagline2;
  const phoneHref = content.phone ? `tel:${content.phone.replace(/[^\d+]/g, "")}` : "";
  const emailHref = content.email ? `mailto:${content.email}` : "";
  const cellLine = `${HTML_01_BORDER}px solid ${colors.green}`;
  const photoCol = `${HTML_01_PHOTO_RATIO * 100}%`;
  const infoCol = `${(1 - HTML_01_PHOTO_RATIO) * 100}%`;
  const topRow = `${HTML_01_TOP_RATIO * 100}%`;
  const bottomRow = `${(1 - HTML_01_TOP_RATIO) * 100}%`;

  return (
    <div
      aria-label="Email signature"
      style={{
        width: HTML_01_WIDTH,
        height: HTML_01_HEIGHT,
        boxSizing: "border-box",
        padding: HTML_01_PAD,
        background: colors.mint,
        borderRadius: HTML_01_RADIUS,
        fontFamily: "Arial, Helvetica, sans-serif",
      }}
    >
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "grid",
          gridTemplateColumns: `${infoCol} ${photoCol}`,
          gridTemplateRows: `${topRow} ${bottomRow}`,
          overflow: "hidden",
          border: cellLine,
          borderRadius: HTML_01_INNER_RADIUS,
          boxSizing: "border-box",
        }}
      >
        <div
          style={{
            padding: "18px 20px 14px",
            borderRight: cellLine,
            borderBottom: cellLine,
            minWidth: 0,
          }}
        >
          <EditableSignatureText
            as="p"
            field="designation"
            value={content.designation}
            fallback="CEO & CREATIVE DIRECTOR"
            style={{
              margin: "0 0 8px",
              color: colors.blue,
              fontSize: 12,
              lineHeight: 1.15,
              fontWeight: 400,
              letterSpacing: 0.3,
            }}
          />
          <EditableSignatureText
            as="h1"
            field="fullName"
            value={content.fullName}
            fallback="Your name"
            style={{
              margin: "0 0 12px",
              color: colors.text,
              fontSize: 28,
              lineHeight: 1.02,
              fontWeight: 400,
            }}
          />
          <div
            style={{
              display: "grid",
              gap: 6,
              fontSize: 14,
              lineHeight: 1.15,
              color: colors.text,
            }}
          >
            {content.phone || editable ? (
              <EditableSignatureText field="phone" value={content.phone} fallback="Phone" style={{ color: "inherit", textDecoration: "none" }} />
            ) : null}
            {content.email || editable ? (
              <EditableSignatureText field="email" value={content.email} fallback="Email" style={{ color: "inherit", textDecoration: "none" }} />
            ) : null}
            {content.websiteLabel || editable ? (
              <EditableSignatureText field="website" value={content.websiteLabel} fallback="Website" style={{ color: "inherit", textDecoration: "none" }} />
            ) : null}
          </div>
        </div>

        <div
          style={{
            borderBottom: cellLine,
            background: colors.portrait,
            overflow: "hidden",
          }}
        >
          {content.photoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={content.photoUrl}
              alt=""
              style={{
                width: "100%",
                height: "100%",
                display: "block",
                objectFit: "cover",
                objectPosition: "center top",
              }}
            />
          ) : null}
        </div>

        <div
          style={{
            display: "flex",
            flexDirection: "column",
            justifyContent: "center",
            padding: "0 20px",
            borderRight: cellLine,
            color: colors.text,
            fontSize: 14,
            lineHeight: 1.45,
            // Long bio lines wrap inside the cell instead of widening it into the logo column.
            minWidth: 0,
            overflowWrap: "anywhere",
          }}
        >
          {line1 || editable ? <EditableSignatureText as="p" field="tagline" value={content.tagline} wrap style={{ margin: 0 }} /> : null}
          {line2 || editable ? <EditableSignatureText as="p" field="tagline2" value={content.tagline2} wrap style={{ margin: 0 }} /> : null}
        </div>

        <EditableSignatureMedia
          field="logoUrl"
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            overflow: "hidden",
            padding: 12,
            minWidth: 0,
          }}
        >
          {content.logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={content.logoUrl}
              alt=""
              style={{
                maxWidth: "78%",
                maxHeight: "70%",
                objectFit: "contain",
                display: "block",
              }}
            />
          ) : null}
        </EditableSignatureMedia>
      </div>
    </div>
  );
}

function ClassicSplitCard({
  content,
  palette,
}: {
  content: SignatureContent;
  palette: SignaturePaletteTokens;
}) {
  const colors = classicSplitColorsFromPalette(palette);
  const name = content.fullName || "Your name";
  const role = content.designation || "CEO & CREATIVE DIRECTOR";
  const phoneHref = content.phone ? `tel:${content.phone.replace(/[^\d+]/g, "")}` : "";
  const emailHref = content.email ? `mailto:${content.email}` : "";

  return (
    <div
      aria-label="Email signature"
      style={{
        width: HTML_02_WIDTH,
        minHeight: HTML_02_HEIGHT,
        boxSizing: "border-box",
        padding: `${HTML_02_PAD_Y}px ${HTML_02_PAD_X}px`,
        background: colors.surface,
        borderRadius: HTML_02_RADIUS,
        fontFamily: "Arial, Helvetica, sans-serif",
        boxShadow: "0 8px 28px rgba(40, 20, 30, 0.06)",
      }}
    >
      <div
        style={{
          display: "grid",
          gridTemplateColumns: `${HTML_02_LEFT_W}px 1px 1fr`,
          columnGap: 0,
          alignItems: "center",
          minHeight: HTML_02_HEIGHT - HTML_02_PAD_Y * 2,
        }}
      >
        <div style={{ paddingRight: 20, minWidth: 0 }}>
          <EditableSignatureMedia
            field="photoUrl"
            style={{
              width: HTML_02_PHOTO,
              height: HTML_02_PHOTO,
              borderRadius: "50%",
              overflow: "hidden",
              background: `linear-gradient(160deg, ${colors.accent}, #fff7f3)`,
              marginBottom: 16,
            }}
          >
            {content.photoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={content.photoUrl}
                alt=""
                style={{
                  width: "100%",
                  height: "100%",
                  display: "block",
                  objectFit: "cover",
                  objectPosition: "center top",
                }}
              />
            ) : null}
          </EditableSignatureMedia>
          <EditableSignatureText
            as="p"
            field="fullName"
            value={content.fullName}
            fallback="Your name"
            style={{
              margin: "0 0 6px",
              color: colors.text,
              fontSize: 22,
              lineHeight: 1.15,
              fontWeight: 400,
              letterSpacing: -0.2,
            }}
          />
          <EditableSignatureText
            as="p"
            field="designation"
            value={content.designation}
            fallback="CEO & CREATIVE DIRECTOR"
            style={{
              margin: 0,
              color: colors.accent,
              fontSize: 12,
              lineHeight: 1.3,
              fontWeight: 400,
              letterSpacing: 0.2,
            }}
          />
        </div>

        <div style={{ width: 1, alignSelf: "stretch", background: colors.accent }} />

        <div style={{ paddingLeft: 28, minWidth: 0 }}>
          {content.logoUrl ? (
            <EditableSignatureMedia
              field="logoUrl"
              style={{
                display: "inline-block",
                marginBottom: 18,
              }}
            >
              <img
                src={content.logoUrl}
                alt=""
                style={{
                  display: "block",
                  maxWidth: 200,
                  maxHeight: 48,
                  objectFit: "contain",
                }}
              />
            </EditableSignatureMedia>
          ) : content.companyName ? (
            <EditableSignatureText
              as="p"
              field="companyName"
              value={content.companyName}
              style={{
                margin: "0 0 18px",
                color: colors.text,
                fontSize: 22,
                lineHeight: 1.15,
                fontWeight: 700,
              }}
            />
          ) : (
            <div style={{ height: 48, marginBottom: 18 }} />
          )}

          <div style={{ display: "grid", gap: 10 }}>
            {content.phone ? (
              <ContactLine color={colors.text} icon="phone">
                <EditableSignatureText field="phone" value={content.phone} />
              </ContactLine>
            ) : null}
            {content.email ? (
              <ContactLine color={colors.text} icon="pin">
                <EditableSignatureText field="email" value={content.email} />
              </ContactLine>
            ) : null}
            {content.websiteLabel ? (
              <ContactLine color={colors.text} icon="link">
                <EditableSignatureText field="website" value={content.websiteLabel} />
              </ContactLine>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}

function LogoSplitCard({
  content,
  palette,
}: {
  content: SignatureContent;
  palette: SignaturePaletteTokens;
}) {
  const colors = logoSplitColorsFromPalette(palette);

  return (
    <div
      aria-label="Email signature"
      style={{
        width: HTML_03_WIDTH,
        minHeight: HTML_03_HEIGHT,
        boxSizing: "border-box",
        padding: `${HTML_03_PAD_Y}px ${HTML_03_PAD_X}px`,
        background: colors.surface,
        borderRadius: HTML_03_RADIUS,
        border: `1px solid ${colors.line}`,
        fontFamily: "Arial, Helvetica, sans-serif",
      }}
    >
      <div
        style={{
          display: "grid",
          gridTemplateColumns: `${HTML_03_LEFT_W}px 1px 1fr`,
          alignItems: "center",
          minHeight: HTML_03_HEIGHT - HTML_03_PAD_Y * 2,
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            paddingRight: 16,
            minWidth: 0,
          }}
        >
          {content.logoUrl ? (
            <EditableSignatureMedia
              field="logoUrl"
              style={{
                display: "block",
                maxWidth: 150,
                maxHeight: 72,
              }}
            >
              <img
                src={content.logoUrl}
                alt=""
                style={{
                  display: "block",
                  maxWidth: 150,
                  maxHeight: 72,
                  objectFit: "contain",
                }}
              />
            </EditableSignatureMedia>
          ) : content.companyName ? (
            <EditableSignatureText
              as="p"
              field="companyName"
              value={content.companyName}
              style={{
                margin: 0,
                color: colors.text,
                fontSize: 22,
                lineHeight: 1.15,
                fontWeight: 700,
              }}
            />
          ) : (
            <div style={{ width: 72, height: 72, background: colors.line, borderRadius: 16 }} />
          )}
        </div>

        <div style={{ width: 1, alignSelf: "stretch", background: colors.line }} />

        <div style={{ paddingLeft: 28, minWidth: 0 }}>
          <EditableSignatureText
            as="p"
            field="fullName"
            value={content.fullName}
            fallback="Your name"
            style={{
              margin: "0 0 4px",
              color: colors.text,
              fontSize: 18,
              lineHeight: 1.2,
              fontWeight: 600,
            }}
          />
          <EditableSignatureText
            as="p"
            field="designation"
            value={content.designation}
            fallback="CEO & CREATIVE DIRECTOR"
            style={{
              margin: "0 0 14px",
              color: colors.accent,
              fontSize: 12,
              lineHeight: 1.3,
              letterSpacing: 0.3,
            }}
          />
          <div style={{ display: "grid", gap: 8 }}>
            {content.phone ? (
              <ContactLine color={colors.text} icon="phone">
                <EditableSignatureText field="phone" value={content.phone} />
              </ContactLine>
            ) : null}
            {content.email ? (
              <ContactLine color={colors.text} icon="send">
                <EditableSignatureText field="email" value={content.email} />
              </ContactLine>
            ) : null}
            {content.websiteLabel ? (
              <ContactLine color={colors.text} icon="globe">
                <EditableSignatureText field="website" value={content.websiteLabel} />
              </ContactLine>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}

function PortraitBadgeCard({
  content,
  palette,
}: {
  content: SignatureContent;
  palette: SignaturePaletteTokens;
}) {
  const colors = portraitBadgeColorsFromPalette(palette);

  return (
    <div
      aria-label="Email signature"
      style={{
        width: HTML_04_WIDTH,
        minHeight: HTML_04_HEIGHT,
        boxSizing: "border-box",
        padding: `${HTML_04_PAD_Y}px ${HTML_04_PAD_X}px`,
        background: colors.surface,
        borderRadius: HTML_04_RADIUS,
        fontFamily: "Arial, Helvetica, sans-serif",
      }}
    >
      <div
        style={{
          display: "grid",
          gridTemplateColumns: `${HTML_04_LEFT_W}px 1fr`,
          columnGap: 12,
          alignItems: "center",
          minHeight: HTML_04_HEIGHT - HTML_04_PAD_Y * 2,
        }}
      >
        <div style={{ position: "relative", width: HTML_04_PHOTO, height: HTML_04_PHOTO }}>
          <EditableSignatureMedia
            field="photoUrl"
            style={{
              width: HTML_04_PHOTO,
              height: HTML_04_PHOTO,
              borderRadius: HTML_04_PHOTO_RADIUS,
              overflow: "hidden",
              background: `linear-gradient(160deg, ${colors.accent}, #fff7f3)`,
            }}
          >
            {content.photoUrl ? (
              <img
                src={content.photoUrl}
                alt=""
                style={{
                  width: "100%",
                  height: "100%",
                  display: "block",
                  objectFit: "cover",
                  objectPosition: "center top",
                }}
              />
            ) : null}
          </EditableSignatureMedia>
          <EditableSignatureMedia
            field="logoUrl"
            style={{
              position: "absolute",
              left: 0,
              bottom: 0,
              width: HTML_04_BADGE_W,
              height: HTML_04_BADGE_H,
              background: colors.ink,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              overflow: "hidden",
              padding: 8,
              boxSizing: "border-box",
            }}
          >
            {content.logoUrl ? (
              <img
                src={signatureLogoOnDark(content.logoUrl)}
                alt=""
                style={{
                  maxWidth: "100%",
                  maxHeight: "100%",
                  objectFit: "contain",
                  display: "block",
                }}
              />
            ) : (
              <EditableSignatureText
                as="p"
                field="companyName"
                value={content.companyName}
                fallback="Logo"
                style={{
                  margin: 0,
                  color: "#ffffff",
                  fontSize: 11,
                  lineHeight: 1.2,
                  fontWeight: 700,
                }}
              />
            )}
          </EditableSignatureMedia>
        </div>

        <div
          style={{
            minWidth: 0,
            paddingLeft: 12,
            borderLeft: `2px solid ${colors.accent}`,
          }}
        >
          <EditableSignatureText
            as="p"
            field="fullName"
            value={content.fullName}
            fallback="Your name"
            style={{
              margin: "0 0 2px",
              color: colors.text,
              fontSize: 26,
              lineHeight: 1.15,
              fontWeight: 600,
            }}
          />
          <EditableSignatureText
            as="p"
            field="designation"
            value={content.designation}
            fallback="CEO & Creative Director"
            style={{
              margin: "0 0 10px",
              color: colors.accent,
              fontSize: 14,
              lineHeight: 1.3,
            }}
          />
          <div style={{ display: "grid", gap: 7 }}>
            {content.phone ? (
              <ContactLine color={colors.text} icon="phone">
                <EditableSignatureText field="phone" value={content.phone} />
              </ContactLine>
            ) : null}
            {content.email ? (
              <ContactLine color={colors.text} icon="mail">
                <EditableSignatureText field="email" value={content.email} />
              </ContactLine>
            ) : null}
            {content.websiteLabel ? (
              <ContactLine color={colors.text} icon="link">
                <EditableSignatureText field="website" value={content.websiteLabel} />
              </ContactLine>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}

type ContactIconKind = "phone" | "pin" | "link" | "send" | "globe" | "mail";

function ContactLine({
  color,
  icon,
  children,
}: {
  href?: string;
  color: string;
  icon: ContactIconKind;
  external?: boolean;
  children: ReactNode;
}) {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: 10,
        color,
        textDecoration: "none",
        fontSize: 14,
        lineHeight: 1.2,
      }}
    >
      <ContactIcon kind={icon} color={color} />
      <span>{children}</span>
    </div>
  );
}

function ContactIcon({
  kind,
  color,
}: {
  kind: ContactIconKind;
  color: string;
}) {
  const common = {
    width: 16,
    height: 16,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: color,
    strokeWidth: 1.7,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
  };
  if (kind === "phone") {
    return (
      <svg {...common} aria-hidden>
        <path d="M6.5 3.8c.4-.4 1.1-.5 1.6-.2l2.2 1.2c.5.3.8.8.7 1.4l-.4 2.1c-.1.4.1.8.4 1.1l2.6 2.6c.3.3.7.5 1.1.4l2.1-.4c.6-.1 1.1.2 1.4.7l1.2 2.2c.3.5.2 1.2-.2 1.6l-1.3 1.3c-.5.5-1.2.7-1.9.6-2.1-.3-5.1-1.8-7.8-4.5-2.7-2.7-4.2-5.7-4.5-7.8-.1-.7.1-1.4.6-1.9Z" />
      </svg>
    );
  }
  if (kind === "pin") {
    return (
      <svg {...common} aria-hidden>
        <path d="M12 21s6.5-5.2 6.5-10.2A6.5 6.5 0 0 0 5.5 10.8C5.5 15.8 12 21 12 21Z" />
        <circle cx="12" cy="10.6" r="2.1" />
      </svg>
    );
  }
  if (kind === "mail") {
    return (
      <svg {...common} aria-hidden>
        <rect x="3.5" y="6" width="17" height="12" rx="2" />
        <path d="m4.2 7.4 7.8 5.4 7.8-5.4" />
      </svg>
    );
  }
  if (kind === "send") {
    return (
      <svg {...common} aria-hidden>
        <circle cx="12" cy="12" r="8.2" />
        <path d="M10.2 8.8 15.4 12l-5.2 3.2V8.8Z" fill={color} stroke="none" />
      </svg>
    );
  }
  if (kind === "globe") {
    return (
      <svg {...common} aria-hidden>
        <circle cx="12" cy="12" r="8.2" />
        <path d="M4 12h16" />
        <path d="M12 3.8c2.2 2.2 3.4 5 3.4 8.2s-1.2 6-3.4 8.2c-2.2-2.2-3.4-5-3.4-8.2s1.2-6 3.4-8.2Z" />
      </svg>
    );
  }
  return (
    <svg {...common} aria-hidden>
      <path d="M10 13a5 5 0 0 0 7.1.4l1.5-1.5a5 5 0 0 0-7.1-7.1L10.2 6" />
      <path d="M14 11a5 5 0 0 0-7.1-.4L5.4 12a5 5 0 0 0 7.1 7.1l1.3-1.2" />
    </svg>
  );
}
