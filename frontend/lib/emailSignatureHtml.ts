/**
 * HTML email signatures. Table layout with inline styles so Gmail, Outlook,
 * Yahoo, and Spark keep the design when the block is pasted.
 */

import type { SignatureContent } from "@/lib/emailSignatureLayouts";
import { buildBrixSignatureHtml } from "@/lib/brixSignatureHtml";
import { buildSignatureBannerHtml } from "@/lib/signatureBannerHtml";
import { signatureBannerById, type SignatureBannerColors } from "@/lib/signatureBanners";
import { signatureColors, type SignaturePaletteTokens } from "@/lib/signaturePalettes";

function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export interface EmailSignatureOptions {
  cardUrl: string;
  fullName: string;
  designation?: string;
  companyName?: string;
  imageUrl?: string | null;
  logoUrl?: string | null;
}

export function buildEmailSignaturePlainText(o: EmailSignatureOptions): string {
  const lines = [
    o.fullName,
    [o.designation, o.companyName].filter(Boolean).join(" · "),
    "",
    `Card: ${o.cardUrl}`,
  ].filter((l, i) => l !== "" || i < 3);
  return lines.join("\n");
}

export function buildSignatureLayoutHtml(
  layoutId: string,
  content: SignatureContent,
  paletteId?: string,
  colors?: SignaturePaletteTokens | null,
): string {
  const palette = colors || signatureColors(paletteId);
  return buildBrixSignatureHtml(layoutId || "", content, palette);
}

/**
 * Photos are drawn into fixed-size boxes; without object-fit the image is
 * stretched to the box. Crop to fill instead, like the in-app preview.
 */
function fitFixedSizeImages(html: string): string {
  return html.replace(/<img\b[^>]*>/gi, (tag) => {
    const style = /style="([^"]*)"/i.exec(tag)?.[1] || "";
    if (/object-fit/i.test(style)) return tag;
    const fixedW = /(^|;)\s*width:\s*\d/.test(style);
    const fixedH = /(^|;)\s*height:\s*\d/.test(style);
    if (!fixedW || !fixedH) return tag;
    return tag.replace(
      /style="([^"]*)"/i,
      (_m, css) => `style="${css.replace(/;?\s*$/, ";")}object-fit:cover;object-position:center top;"`,
    );
  });
}

export function buildFullSignatureHtml(options: {
  layoutId: string;
  content: SignatureContent;
  paletteId?: string;
  palette?: SignaturePaletteTokens | null;
  bannerId?: string | null;
  bannerHeadline?: string;
  bannerSubline?: string;
  bannerDetail?: string;
  bannerCta?: string;
  bannerLink?: string;
  bannerColors?: SignatureBannerColors | null;
}): string {
  const main = buildSignatureLayoutHtml(
    options.layoutId,
    options.content,
    options.paletteId,
    options.palette || signatureColors(options.paletteId),
  );
  const banner = signatureBannerById(options.bannerId);
  if (!banner) return fitFixedSizeImages(main);
  const href = options.bannerLink?.trim() || options.content.websiteHref || options.content.cardUrl;
  return fitFixedSizeImages(`${main}${buildSignatureBannerHtml(
    banner,
    {
      headline: options.bannerHeadline,
      subline: options.bannerSubline,
      detail: options.bannerDetail,
      cta: options.bannerCta,
    },
    href,
    options.bannerColors,
  )}`);
}

export function buildSignatureLayoutPlainText(content: SignatureContent): string {
  return [
    content.fullName,
    [content.designation, content.companyName].filter(Boolean).join(" · "),
    content.phone,
    content.email,
    content.websiteLabel,
    content.tagline,
    content.tagline2,
    content.cardUrl ? `Card: ${content.cardUrl}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

function wrapClipboardHtml(html: string) {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"></head><body><!--StartFragment-->${html}<!--EndFragment--></body></html>`;
}

function copyHtmlViaExecCommand(html: string, plain: string): boolean {
  const wrapper = wrapClipboardHtml(html);
  const onCopy = (event: ClipboardEvent) => {
    event.preventDefault();
    event.clipboardData?.setData("text/html", wrapper);
    event.clipboardData?.setData("text/plain", plain);
  };
  document.addEventListener("copy", onCopy);
  const ok = document.execCommand("copy");
  document.removeEventListener("copy", onCopy);
  return ok;
}

export async function copySignatureToClipboard(html: string, plain: string) {
  if (typeof document !== "undefined" && copyHtmlViaExecCommand(html, plain)) {
    return "html" as const;
  }
  try {
    const wrapped = wrapClipboardHtml(html);
    await navigator.clipboard.write([
      new ClipboardItem({
        "text/html": new Blob([wrapped], { type: "text/html" }),
        "text/plain": new Blob([plain], { type: "text/plain" }),
      }),
    ]);
    return "html" as const;
  } catch {
    await navigator.clipboard.writeText(plain);
    return "plain" as const;
  }
}

export function buildEmailSignatureHtml(o: EmailSignatureOptions): string {
  const name = esc(o.fullName || "Your name");
  const sub = [o.designation, o.companyName].filter(Boolean).map(esc).join(" · ");
  const url = esc(o.cardUrl);
  const img = o.imageUrl?.trim()
    ? `<tr><td style="padding-bottom:12px;"><a href="${url}" style="text-decoration:none;"><img src="${esc(o.imageUrl!.trim())}" alt="" width="320" style="max-width:100%;height:auto;border-radius:8px;border:1px solid #e5e7eb;" /></a></td></tr>`
    : "";
  const logo = o.logoUrl?.trim()
    ? `<tr><td style="padding-bottom:8px;"><img src="${esc(o.logoUrl!.trim())}" alt="" height="32" style="max-height:32px;width:auto;" /></td></tr>`
    : "";

  return `<table cellpadding="0" cellspacing="0" border="0" style="font-family:system-ui,-apple-system,sans-serif;font-size:14px;color:#111827;max-width:480px;">
<tbody>
${logo}
${img}
<tr><td style="font-weight:600;font-size:16px;">${name}</td></tr>
${sub ? `<tr><td style="color:#6b7280;padding-top:4px;">${sub}</td></tr>` : ""}
<tr><td style="padding-top:12px;"><a href="${url}" style="color:#2563eb;font-weight:600;">View my digital card</a></td></tr>
</tbody>
</table>`;
}
