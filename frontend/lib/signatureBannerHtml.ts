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

function arrow(color: string) {
  return `<span style="color:${color};font-family:${FONT};font-size:20px;line-height:20px;">&#8594;</span>`;
}

function routine(copy: SignatureBannerCopy, href: string, paint: SignatureBannerPaint) {
  return `<table role="presentation" width="${WIDTH}" cellpadding="0" cellspacing="0" border="0" style="width:${WIDTH}px;margin-top:12px;border-collapse:collapse;">
    <tr>
      <td bgcolor="${paint.background}" style="background:${paint.background};padding:14px 14px 14px 22px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
          <tr>
            <td style="font-family:${FONT};font-size:18px;line-height:24px;font-weight:500;color:${paint.ink};">
              ${esc(copy.headline)}<br/>${esc(copy.subline)}
            </td>
            <td width="58" align="right" valign="middle">
              <a href="${esc(href)}" style="display:inline-block;width:58px;height:58px;line-height:58px;text-align:center;background:${paint.accent};text-decoration:none;">${arrow(paint.buttonInk)}</a>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>`;
}

function calendar(copy: SignatureBannerCopy, href: string, paint: SignatureBannerPaint) {
  return `<table role="presentation" width="${WIDTH}" cellpadding="0" cellspacing="0" border="0" style="width:${WIDTH}px;margin-top:12px;border-collapse:collapse;background-color:${paint.background};background-image:linear-gradient(${paint.grid} 1px, transparent 1px), linear-gradient(90deg, ${paint.grid} 1px, transparent 1px);background-size:24px 24px;">
    <tr>
      <td bgcolor="${paint.background}" style="padding:16px 16px 16px 22px;font-family:${FONT};font-size:16px;line-height:22px;color:${paint.ink};">
        <a href="${esc(href)}" style="color:${paint.ink};text-decoration:none;">${esc(copy.headline)}</a>
      </td>
      <td width="60" align="right" valign="middle" style="padding-right:16px;">
        <a href="${esc(href)}" style="display:inline-block;background:${paint.accent};border-radius:8px;padding:8px 14px;text-decoration:none;">${arrow(paint.buttonInk)}</a>
      </td>
    </tr>
  </table>`;
}

const MIC = `data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="92" height="72" viewBox="0 0 92 72"><path d="M38 14c8 2 16 10 18 20" fill="none" stroke="#9eb0ff" stroke-width="5" stroke-linecap="round"/><path d="M44 8c14 4 26 18 28 34" fill="none" stroke="#5b74f6" stroke-width="6" stroke-linecap="round"/><path d="M50 2c18 6 34 24 36 44" fill="none" stroke="#3c57e8" stroke-width="7" stroke-linecap="round"/><rect x="8" y="16" width="22" height="34" rx="11" fill="#f4f5fb"/><rect x="14" y="48" width="10" height="8" fill="#f4f5fb"/><path d="M8 58h28" stroke="#f4f5fb" stroke-width="3" stroke-linecap="round"/></svg>`,
)}`;

const INSTAGRAM = `data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="46" height="46" viewBox="0 0 46 46"><defs><linearGradient id="g" x1="0" y1="46" x2="46" y2="0"><stop offset="0" stop-color="#f9ce34"/><stop offset="0.45" stop-color="#ee2a7b"/><stop offset="1" stop-color="#6228d7"/></linearGradient></defs><rect width="46" height="46" rx="12" fill="url(#g)"/><rect x="13" y="13" width="20" height="20" rx="6" fill="none" stroke="#fff" stroke-width="2"/><circle cx="23" cy="23" r="5" fill="none" stroke="#fff" stroke-width="2"/><circle cx="30.2" cy="15.8" r="1.5" fill="#fff"/></svg>`,
)}`;

function podcast(copy: SignatureBannerCopy, href: string, paint: SignatureBannerPaint) {
  return `<table role="presentation" width="${WIDTH}" cellpadding="0" cellspacing="0" border="0" style="width:${WIDTH}px;margin-top:12px;border-collapse:separate;background:${paint.background};border-radius:18px;">
    <tr>
      <td width="92" valign="middle" style="padding:16px 0 16px 18px;"><img src="${MIC}" width="92" height="72" alt="" style="display:block;border:0;" /></td>
      <td valign="middle" style="padding:16px 8px;font-family:${FONT};">
        <div style="font-size:20px;line-height:24px;font-weight:700;color:${paint.ink};">${esc(copy.headline)}</div>
        <div style="margin-top:4px;font-size:14px;line-height:18px;color:${paint.muted};">${esc(copy.subline)}</div>
        <div style="margin-top:2px;font-size:14px;line-height:18px;color:${paint.muted};">${esc(copy.detail)}</div>
      </td>
      <td width="74" align="right" valign="middle" style="padding-right:16px;">
        <a href="${esc(href)}" style="display:inline-block;background:${paint.accent};border-radius:14px;padding:16px 18px;text-decoration:none;">${arrow(paint.buttonInk)}</a>
      </td>
    </tr>
  </table>`;
}

function instagram(copy: SignatureBannerCopy, href: string, paint: SignatureBannerPaint) {
  return `<table role="presentation" width="${WIDTH}" cellpadding="0" cellspacing="0" border="0" style="width:${WIDTH}px;margin-top:12px;border-collapse:collapse;background:${paint.background};background-image:linear-gradient(90deg,${paint.background} 0%,${paint.grid} 52%,${paint.accent} 100%);">
    <tr>
      <td width="68" valign="middle" style="padding:16px 0 16px 22px;"><img src="${INSTAGRAM}" width="46" height="46" alt="" style="display:block;border:0;" /></td>
      <td valign="middle" style="padding:16px 8px;font-family:${FONT};">
        <a href="${esc(href)}" style="text-decoration:none;">
          <div style="font-size:18px;line-height:22px;font-weight:700;color:${paint.ink};">${esc(copy.headline)}</div>
          <div style="margin-top:2px;font-size:16px;line-height:20px;color:${paint.ink};">${esc(copy.subline)}</div>
        </a>
      </td>
      <td width="48" align="right" valign="middle" style="padding-right:22px;">${arrow(paint.ink)}</td>
    </tr>
  </table>`;
}

function upgrade(copy: SignatureBannerCopy, href: string, paint: SignatureBannerPaint) {
  return `<table role="presentation" width="${WIDTH}" cellpadding="0" cellspacing="0" border="0" style="width:${WIDTH}px;margin-top:12px;border-collapse:separate;background:${paint.background};border-radius:22px;">
    <tr>
      <td valign="middle" style="padding:18px 12px 18px 22px;font-family:${FONT};">
        <div style="font-size:18px;line-height:24px;color:${paint.ink};">${esc(copy.headline)}</div>
        <div style="margin-top:4px;font-size:15px;line-height:20px;color:${paint.muted};">${esc(copy.subline)}</div>
      </td>
      <td width="170" align="right" valign="middle" style="padding:18px 22px 18px 0;">
        <a href="${esc(href)}" style="display:inline-block;border:1px solid ${paint.accent};border-radius:999px;padding:12px 22px;font-family:${FONT};font-size:16px;line-height:20px;color:${paint.ink};text-decoration:none;">${esc(copy.cta)}</a>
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
