import type { SignatureBanner, SignatureBannerColors, SignatureBannerCopy, SignatureBannerPaint } from "@/lib/signatureBanners";
import { signatureBannerCopy, signatureBannerPaint } from "@/lib/signatureBanners";

const FONT = "Arial, Helvetica, sans-serif";
const WIDTH = 560;

function esc(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function arrowButton(href: string, fill: string, ink: string, width: number, height: number, radius: number) {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="right" style="border-collapse:collapse;">
    <tr>
      <td width="${width}" height="${height}" align="center" valign="middle" bgcolor="${fill}" style="width:${width}px;height:${height}px;background-color:${fill};border-radius:${radius}px;text-align:center;">
        <a href="${esc(href)}" style="display:block;color:${ink};font-family:${FONT};font-size:20px;line-height:${height}px;text-decoration:none;">&#8594;</a>
      </td>
    </tr>
  </table>`;
}

function routine(copy: SignatureBannerCopy, href: string, paint: SignatureBannerPaint) {
  const inner = WIDTH - 36;
  return `<table role="presentation" width="${WIDTH}" cellpadding="0" cellspacing="0" border="0" bgcolor="${paint.background}" style="width:${WIDTH}px;border-collapse:collapse;background-color:${paint.background};">
    <tr>
      <td bgcolor="${paint.background}" style="background-color:${paint.background};padding:14px 14px 14px 22px;">
        <table role="presentation" width="${inner}" cellpadding="0" cellspacing="0" border="0" style="width:${inner}px;border-collapse:collapse;">
          <tr>
            <td style="font-family:${FONT};font-size:18px;line-height:24px;font-weight:500;color:${paint.ink};">
              ${esc(copy.headline)}<br/>${esc(copy.subline)}
            </td>
            <td width="58" align="right" valign="middle">${arrowButton(href, paint.accent, paint.buttonInk, 58, 58, 0)}</td>
          </tr>
        </table>
      </td>
    </tr>
  </table>`;
}

function calendar(copy: SignatureBannerCopy, href: string, paint: SignatureBannerPaint) {
  return `<table role="presentation" width="${WIDTH}" cellpadding="0" cellspacing="0" border="0" bgcolor="${paint.background}" style="width:${WIDTH}px;border-collapse:collapse;background-color:${paint.background};background-image:linear-gradient(${paint.grid} 1px, transparent 1px), linear-gradient(90deg, ${paint.grid} 1px, transparent 1px);background-size:24px 24px;">
    <tr>
      <td bgcolor="${paint.background}" style="background-color:${paint.background};padding:16px 16px 16px 22px;font-family:${FONT};font-size:16px;line-height:22px;color:${paint.ink};">
        <a href="${esc(href)}" style="color:${paint.ink};text-decoration:none;">${esc(copy.headline)}</a>
      </td>
      <td width="88" align="right" valign="middle" bgcolor="${paint.background}" style="background-color:${paint.background};padding-right:16px;">
        ${arrowButton(href, paint.accent, paint.buttonInk, 52, 36, 8)}
      </td>
    </tr>
  </table>`;
}

function podcast(copy: SignatureBannerCopy, href: string, paint: SignatureBannerPaint) {
  return `<table role="presentation" width="${WIDTH}" cellpadding="0" cellspacing="0" border="0" bgcolor="${paint.background}" style="width:${WIDTH}px;border-collapse:collapse;background-color:${paint.background};border-radius:18px;">
    <tr>
      <td width="72" valign="middle" style="padding:16px 0 16px 18px;">
        <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">
          <tr>
            <td width="56" height="56" align="center" valign="middle" bgcolor="${paint.accent}" style="width:56px;height:56px;background-color:${paint.accent};border-radius:28px;color:${paint.buttonInk};font-family:${FONT};font-size:22px;line-height:56px;text-align:center;">&#127908;</td>
          </tr>
        </table>
      </td>
      <td valign="middle" style="padding:16px 8px;font-family:${FONT};">
        <p style="margin:0;font-size:20px;line-height:24px;font-weight:700;color:${paint.ink};">${esc(copy.headline)}</p>
        <p style="margin:4px 0 0 0;font-size:14px;line-height:18px;color:${paint.muted};">${esc(copy.subline)}</p>
        <p style="margin:2px 0 0 0;font-size:14px;line-height:18px;color:${paint.muted};">${esc(copy.detail)}</p>
      </td>
      <td width="74" align="right" valign="middle" style="padding-right:16px;">
        ${arrowButton(href, paint.accent, paint.buttonInk, 52, 48, 14)}
      </td>
    </tr>
  </table>`;
}

function instagram(copy: SignatureBannerCopy, href: string, paint: SignatureBannerPaint) {
  return `<table role="presentation" width="${WIDTH}" cellpadding="0" cellspacing="0" border="0" bgcolor="${paint.background}" style="width:${WIDTH}px;border-collapse:collapse;background-color:${paint.background};background-image:linear-gradient(90deg,${paint.background} 0%,${paint.grid} 52%,${paint.accent} 100%);">
    <tr>
      <td width="68" valign="middle" bgcolor="${paint.background}" style="background-color:${paint.background};padding:16px 0 16px 22px;">
        <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">
          <tr>
            <td width="46" height="46" align="center" valign="middle" bgcolor="${paint.accent}" style="width:46px;height:46px;background-color:${paint.accent};border-radius:12px;color:${paint.ink};font-family:${FONT};font-size:18px;line-height:46px;text-align:center;">&#128247;</td>
          </tr>
        </table>
      </td>
      <td valign="middle" style="padding:16px 8px;font-family:${FONT};">
        <a href="${esc(href)}" style="text-decoration:none;">
          <p style="margin:0;font-size:18px;line-height:22px;font-weight:700;color:${paint.ink};">${esc(copy.headline)}</p>
          <p style="margin:2px 0 0 0;font-size:16px;line-height:20px;color:${paint.ink};">${esc(copy.subline)}</p>
        </a>
      </td>
      <td width="48" align="right" valign="middle" style="padding-right:22px;font-family:${FONT};font-size:20px;line-height:20px;color:${paint.ink};">&#8594;</td>
    </tr>
  </table>`;
}

function upgrade(copy: SignatureBannerCopy, href: string, paint: SignatureBannerPaint) {
  return `<table role="presentation" width="${WIDTH}" cellpadding="0" cellspacing="0" border="0" bgcolor="${paint.background}" style="width:${WIDTH}px;border-collapse:collapse;background-color:${paint.background};border-radius:22px;">
    <tr>
      <td valign="middle" style="padding:18px 12px 18px 22px;font-family:${FONT};">
        <p style="margin:0;font-size:18px;line-height:24px;color:${paint.ink};">${esc(copy.headline)}</p>
        <p style="margin:4px 0 0 0;font-size:15px;line-height:20px;color:${paint.muted};">${esc(copy.subline)}</p>
      </td>
      <td width="190" align="right" valign="middle" style="padding:18px 22px 18px 0;">
        <table role="presentation" cellpadding="0" cellspacing="0" border="0" align="right" style="border-collapse:collapse;">
          <tr>
            <td align="center" valign="middle" bgcolor="${paint.background}" style="background-color:${paint.background};border:1px solid ${paint.accent};border-radius:999px;padding:12px 22px;">
              <a href="${esc(href)}" style="font-family:${FONT};font-size:16px;line-height:20px;color:${paint.ink};text-decoration:none;">${esc(copy.cta)}</a>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>`;
}

export function buildSignatureBannerHtml(
  banner: SignatureBanner,
  overrides: Partial<SignatureBannerCopy> | null | undefined,
  href: string,
  colors?: Partial<SignatureBannerColors> | null,
) {
  const copy = signatureBannerCopy(banner, overrides);
  const paint = signatureBannerPaint(banner, colors);
  const link = href.trim() || "#";
  if (banner.id === "banner-routine") return routine(copy, link, paint);
  if (banner.id === "banner-calendar") return calendar(copy, link, paint);
  if (banner.id === "banner-podcast") return podcast(copy, link, paint);
  if (banner.id === "banner-instagram") return instagram(copy, link, paint);
  return upgrade(copy, link, paint);
}
