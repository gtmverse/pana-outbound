import {
  HTML_01_BORDER,
  HTML_01_HEIGHT,
  HTML_01_LAYOUT_ID,
  HTML_01_PAD,
  HTML_01_PHOTO_RATIO,
  HTML_01_TOP_RATIO,
  HTML_01_WIDTH,
  HTML_02_LAYOUT_ID,
  HTML_02_LEFT_W,
  HTML_02_PAD_X,
  HTML_02_PAD_Y,
  HTML_02_PHOTO,
  HTML_02_WIDTH,
  HTML_03_LAYOUT_ID,
  HTML_03_LEFT_W,
  HTML_03_PAD_X,
  HTML_03_PAD_Y,
  HTML_03_WIDTH,
  HTML_04_BADGE_H,
  HTML_04_BADGE_W,
  HTML_04_LAYOUT_ID,
  HTML_04_LEFT_W,
  HTML_04_PAD_X,
  HTML_04_PAD_Y,
  HTML_04_PHOTO,
  HTML_04_PHOTO_RADIUS,
  HTML_04_WIDTH,
  classicSplitColorsFromPalette,
  logoSplitColorsFromPalette,
  portraitBadgeColorsFromPalette,
  resolveBrixLayoutId,
  welingColorsFromPalette,
} from "@/lib/brixSignatureCatalog";
import type { SignatureContent } from "@/lib/emailSignatureLayouts";
import type { SignaturePaletteTokens } from "@/lib/signaturePalettes";
import { buildNewSignatureHtml, isNewSignatureLayout } from "@/lib/newSignatureHtml";

const FONT = "Arial, Helvetica, sans-serif";

export function buildBrixSignatureHtml(
  layoutId: string,
  content: SignatureContent,
  palette: SignaturePaletteTokens,
): string {
  const resolved = resolveBrixLayoutId(layoutId);
  if (resolved === HTML_02_LAYOUT_ID) return buildClassicSplitHtml(content, palette);
  if (resolved === HTML_03_LAYOUT_ID) return buildLogoSplitHtml(content, palette);
  if (resolved === HTML_04_LAYOUT_ID) return buildPortraitBadgeHtml(content, palette);
  if (isNewSignatureLayout(resolved)) return buildNewSignatureHtml(resolved, content, palette);
  return buildWelingHarmonicHtml(content, palette);
}

function buildWelingHarmonicHtml(
  content: SignatureContent,
  palette: SignaturePaletteTokens,
): string {
  const role = content.designation || "CEO & CREATIVE DIRECTOR";
  const name = content.fullName || "Your name";
  const line1 = content.tagline;
  const line2 = content.tagline2;
  const phoneHref = content.phone ? `tel:${content.phone.replace(/[^\d+]/g, "")}` : "";
  const emailHref = content.email ? `mailto:${content.email}` : "";
  const siteHref = content.websiteHref || "#";
  const { mint, green, blue, text, portrait } = welingColorsFromPalette(palette);
  const innerW = HTML_01_WIDTH - HTML_01_PAD * 2;
  const photoW = Math.round(innerW * HTML_01_PHOTO_RATIO);
  const infoW = innerW - photoW;
  const photoH = Math.round((HTML_01_HEIGHT - HTML_01_PAD * 2) * HTML_01_TOP_RATIO);

  const roleHtml = `<p style="margin:0 0 8px 0;padding:0;font-family:${FONT};font-size:12px;line-height:16px;color:${blue};">${esc(role)}</p>`;
  const nameHtml = `<p style="margin:0 0 12px 0;padding:0;font-family:${FONT};font-size:26px;line-height:30px;color:${text};">${esc(name)}</p>`;

  const contactBits = [
    content.phone
      ? `<p style="margin:0 0 6px 0;padding:0;font-family:${FONT};font-size:14px;line-height:18px;color:${text};"><a href="${esc(phoneHref)}" style="color:${text};text-decoration:none;">${esc(content.phone)}</a></p>`
      : "",
    content.email
      ? `<p style="margin:0 0 6px 0;padding:0;font-family:${FONT};font-size:14px;line-height:18px;color:${text};"><a href="${esc(emailHref)}" style="color:${text};text-decoration:none;">${esc(content.email)}</a></p>`
      : "",
    content.websiteLabel
      ? `<p style="margin:0;padding:0;font-family:${FONT};font-size:14px;line-height:18px;color:${text};"><a href="${esc(siteHref)}" style="color:${text};text-decoration:none;" target="_blank">${esc(content.websiteLabel)}</a></p>`
      : "",
  ]
    .filter(Boolean)
    .join("");

  const photo = content.photoUrl
    ? `<img src="${esc(absoluteUrl(content.photoUrl))}" alt="" width="${photoW}" height="${photoH}" border="0" style="display:block;width:${photoW}px;height:${photoH}px;border:0;outline:none;" />`
    : `<p style="margin:0;padding:0;line-height:${photoH}px;">&nbsp;</p>`;

  const logo = content.logoUrl
    ? `<img src="${esc(absoluteUrl(content.logoUrl))}" alt="" width="110" border="0" style="display:block;width:110px;max-width:110px;height:auto;border:0;outline:none;margin:0 auto;" />`
    : `&nbsp;`;

  const taglines = [line1, line2]
    .filter(Boolean)
    .map(
      (row) =>
        `<p style="margin:0;padding:0;font-family:${FONT};font-size:14px;line-height:20px;color:${text};">${esc(row)}</p>`,
    )
    .join("");

  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="${HTML_01_WIDTH}" align="left" bgcolor="${mint}" style="width:${HTML_01_WIDTH}px;max-width:${HTML_01_WIDTH}px;border-collapse:collapse;background-color:${mint};mso-table-lspace:0pt;mso-table-rspace:0pt;">
  <tr>
    <td bgcolor="${mint}" style="padding:${HTML_01_PAD}px;background-color:${mint};">
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="${innerW}" bgcolor="${mint}" style="width:${innerW}px;border-collapse:collapse;background-color:${mint};border:${HTML_01_BORDER}px solid ${green};">
        <tr>
          <td width="${infoW}" valign="top" bgcolor="${mint}" style="width:${infoW}px;padding:0;border-right:${HTML_01_BORDER}px solid ${green};border-bottom:${HTML_01_BORDER}px solid ${green};background-color:${mint};">
            <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="${infoW}" style="width:${infoW}px;border-collapse:collapse;">
              <tr>
                <td bgcolor="${mint}" style="padding:16px 18px 12px 18px;background-color:${mint};">
                  ${roleHtml}
                  ${nameHtml}
                  ${contactBits}
                </td>
              </tr>
            </table>
          </td>
          <td width="${photoW}" valign="top" bgcolor="${portrait}" style="width:${photoW}px;padding:0;border-bottom:${HTML_01_BORDER}px solid ${green};background-color:${portrait};">
            ${photo}
          </td>
        </tr>
        <tr>
          <td width="${infoW}" valign="middle" bgcolor="${mint}" style="width:${infoW}px;padding:0;border-right:${HTML_01_BORDER}px solid ${green};background-color:${mint};">
            <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="${infoW}" style="width:${infoW}px;border-collapse:collapse;">
              <tr>
                <td bgcolor="${mint}" style="padding:12px 18px;background-color:${mint};">
                  ${taglines || "&nbsp;"}
                </td>
              </tr>
            </table>
          </td>
          <td width="${photoW}" valign="middle" align="center" bgcolor="${mint}" style="width:${photoW}px;padding:0;text-align:center;background-color:${mint};">
            <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="${photoW}" style="width:${photoW}px;border-collapse:collapse;">
              <tr>
                <td align="center" bgcolor="${mint}" style="padding:12px;text-align:center;background-color:${mint};">
                  ${logo}
                </td>
              </tr>
            </table>
          </td>
        </tr>
      </table>
    </td>
  </tr>
</table>`;
}

function buildClassicSplitHtml(
  content: SignatureContent,
  palette: SignaturePaletteTokens,
): string {
  const { surface, text, accent } = classicSplitColorsFromPalette(palette);
  const name = content.fullName || "Your name";
  const role = content.designation || "CEO & CREATIVE DIRECTOR";
  const phoneHref = content.phone ? `tel:${content.phone.replace(/[^\d+]/g, "")}` : "";
  const emailHref = content.email ? `mailto:${content.email}` : "";
  const siteHref = content.websiteHref || "#";
  const innerW = HTML_02_WIDTH - HTML_02_PAD_X * 2;
  const rightW = innerW - HTML_02_LEFT_W;
  const photoSrc = content.photoUrl ? absoluteUrl(content.photoUrl) : "";
  const logoSrc = content.logoUrl ? absoluteUrl(content.logoUrl) : "";

  const photo = photoSrc
    ? `<img src="${esc(photoSrc)}" alt="" width="${HTML_02_PHOTO}" height="${HTML_02_PHOTO}" border="0" style="display:block;width:${HTML_02_PHOTO}px;height:${HTML_02_PHOTO}px;border:0;outline:none;border-radius:50%;" />`
    : `<p style="margin:0;padding:0;width:${HTML_02_PHOTO}px;height:${HTML_02_PHOTO}px;line-height:${HTML_02_PHOTO}px;border-radius:50%;background-color:#f3ecee;">&nbsp;</p>`;

  const logo = logoSrc
    ? `<img src="${esc(logoSrc)}" alt="" height="44" border="0" style="display:block;height:44px;max-height:44px;max-width:200px;width:auto;border:0;outline:none;margin:0 0 16px 0;" />`
    : content.companyName
      ? `<p style="margin:0 0 16px 0;padding:0;font-family:${FONT};font-size:22px;line-height:26px;font-weight:700;color:${text};">${esc(content.companyName)}</p>`
      : `<p style="margin:0 0 16px 0;padding:0;line-height:44px;">&nbsp;</p>`;

  const rows = [
    content.phone
      ? contactRow("&#9742;", `<a href="${esc(phoneHref)}" style="color:${text};text-decoration:none;">${esc(content.phone)}</a>`, text)
      : "",
    content.email
      ? contactRow("&#128205;", `<a href="${esc(emailHref)}" style="color:${text};text-decoration:none;">${esc(content.email)}</a>`, text)
      : "",
    content.websiteLabel
      ? contactRow("&#128279;", `<a href="${esc(siteHref)}" style="color:${text};text-decoration:none;" target="_blank">${esc(content.websiteLabel)}</a>`, text)
      : "",
  ]
    .filter(Boolean)
    .join("");

  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="${HTML_02_WIDTH}" align="left" bgcolor="${surface}" style="width:${HTML_02_WIDTH}px;max-width:${HTML_02_WIDTH}px;border-collapse:collapse;background-color:${surface};mso-table-lspace:0pt;mso-table-rspace:0pt;">
  <tr>
    <td bgcolor="${surface}" style="padding:${HTML_02_PAD_Y}px ${HTML_02_PAD_X}px;background-color:${surface};">
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="${innerW}" style="width:${innerW}px;border-collapse:collapse;">
        <tr>
          <td width="${HTML_02_LEFT_W}" valign="middle" bgcolor="${surface}" style="width:${HTML_02_LEFT_W}px;padding:0;background-color:${surface};">
            <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="${HTML_02_LEFT_W}" style="width:${HTML_02_LEFT_W}px;border-collapse:collapse;">
              <tr>
                <td bgcolor="${surface}" style="padding:0 20px 0 0;background-color:${surface};">
                  ${photo}
                  <p style="margin:16px 0 6px 0;padding:0;font-family:${FONT};font-size:22px;line-height:26px;color:${text};">${esc(name)}</p>
                  <p style="margin:0;padding:0;font-family:${FONT};font-size:12px;line-height:16px;color:${accent};">${esc(role)}</p>
                </td>
              </tr>
            </table>
          </td>
          <td width="${rightW}" valign="middle" bgcolor="${surface}" style="width:${rightW}px;padding:0;border-left:1px solid ${accent};background-color:${surface};">
            <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="${rightW}" style="width:${rightW}px;border-collapse:collapse;">
              <tr>
                <td bgcolor="${surface}" style="padding:4px 0 4px 28px;background-color:${surface};">
                  ${logo}
                  <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">
                    ${rows}
                  </table>
                </td>
              </tr>
            </table>
          </td>
        </tr>
      </table>
    </td>
  </tr>
</table>`;
}

function buildLogoSplitHtml(
  content: SignatureContent,
  palette: SignaturePaletteTokens,
): string {
  const { surface, text, accent, line } = logoSplitColorsFromPalette(palette);
  const name = content.fullName || "Your name";
  const role = content.designation || "CEO & CREATIVE DIRECTOR";
  const phoneHref = content.phone ? `tel:${content.phone.replace(/[^\d+]/g, "")}` : "";
  const emailHref = content.email ? `mailto:${content.email}` : "";
  const siteHref = content.websiteHref || "#";
  const innerW = HTML_03_WIDTH - HTML_03_PAD_X * 2;
  const rightW = innerW - HTML_03_LEFT_W;
  const logoSrc = content.logoUrl ? absoluteUrl(content.logoUrl) : "";

  const logo = logoSrc
    ? `<img src="${esc(logoSrc)}" alt="" height="56" border="0" style="display:block;height:56px;max-height:56px;max-width:150px;width:auto;border:0;outline:none;margin:0 auto;" />`
    : content.companyName
      ? `<p style="margin:0;padding:0;text-align:center;font-family:${FONT};font-size:20px;line-height:24px;font-weight:700;color:${text};">${esc(content.companyName)}</p>`
      : `&nbsp;`;

  const rows = [
    content.phone
      ? contactRow("&#9742;", `<a href="${esc(phoneHref)}" style="color:${text};text-decoration:none;">${esc(content.phone)}</a>`, text)
      : "",
    content.email
      ? contactRow("&#9654;", `<a href="${esc(emailHref)}" style="color:${text};text-decoration:none;">${esc(content.email)}</a>`, text)
      : "",
    content.websiteLabel
      ? contactRow("&#127760;", `<a href="${esc(siteHref)}" style="color:${text};text-decoration:none;" target="_blank">${esc(content.websiteLabel)}</a>`, text)
      : "",
  ]
    .filter(Boolean)
    .join("");

  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="${HTML_03_WIDTH}" align="left" bgcolor="${surface}" style="width:${HTML_03_WIDTH}px;max-width:${HTML_03_WIDTH}px;border-collapse:collapse;background-color:${surface};border:1px solid ${line};mso-table-lspace:0pt;mso-table-rspace:0pt;">
  <tr>
    <td bgcolor="${surface}" style="padding:${HTML_03_PAD_Y}px ${HTML_03_PAD_X}px;background-color:${surface};">
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="${innerW}" style="width:${innerW}px;border-collapse:collapse;">
        <tr>
          <td width="${HTML_03_LEFT_W}" valign="middle" align="center" bgcolor="${surface}" style="width:${HTML_03_LEFT_W}px;padding:0;text-align:center;background-color:${surface};">
            <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="${HTML_03_LEFT_W}" style="width:${HTML_03_LEFT_W}px;border-collapse:collapse;">
              <tr>
                <td align="center" bgcolor="${surface}" style="padding:0 16px 0 0;text-align:center;background-color:${surface};">
                  ${logo}
                </td>
              </tr>
            </table>
          </td>
          <td width="${rightW}" valign="middle" bgcolor="${surface}" style="width:${rightW}px;padding:0;border-left:1px solid ${line};background-color:${surface};">
            <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="${rightW}" style="width:${rightW}px;border-collapse:collapse;">
              <tr>
                <td bgcolor="${surface}" style="padding:2px 0 2px 28px;background-color:${surface};">
                  <p style="margin:0 0 4px 0;padding:0;font-family:${FONT};font-size:18px;line-height:22px;font-weight:700;color:${text};">${esc(name)}</p>
                  <p style="margin:0 0 12px 0;padding:0;font-family:${FONT};font-size:12px;line-height:16px;color:${accent};">${esc(role)}</p>
                  <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">
                    ${rows}
                  </table>
                </td>
              </tr>
            </table>
          </td>
        </tr>
      </table>
    </td>
  </tr>
</table>`;
}

function buildPortraitBadgeHtml(
  content: SignatureContent,
  palette: SignaturePaletteTokens,
): string {
  const { surface, text, accent, ink } = portraitBadgeColorsFromPalette(palette);
  const name = content.fullName || "Your name";
  const role = content.designation || "CEO & Creative Director";
  const phoneHref = content.phone ? `tel:${content.phone.replace(/[^\d+]/g, "")}` : "";
  const emailHref = content.email ? `mailto:${content.email}` : "";
  const siteHref = content.websiteHref || "#";
  const innerW = HTML_04_WIDTH - HTML_04_PAD_X * 2;
  const rightW = innerW - HTML_04_LEFT_W;
  const photoSrc = content.photoUrl ? absoluteUrl(content.photoUrl) : "";
  const logoSrc = content.logoUrl ? absoluteUrl(content.logoUrl) : "";

  const photo = photoSrc
    ? `<img src="${esc(photoSrc)}" alt="" width="${HTML_04_PHOTO}" height="${HTML_04_PHOTO}" border="0" style="display:block;width:${HTML_04_PHOTO}px;height:${HTML_04_PHOTO}px;border:0;outline:none;border-radius:${HTML_04_PHOTO_RADIUS}px;" />`
    : `<p style="margin:0;padding:0;width:${HTML_04_PHOTO}px;height:${HTML_04_PHOTO}px;line-height:${HTML_04_PHOTO}px;border-radius:${HTML_04_PHOTO_RADIUS}px;background-color:#dbe3ee;">&nbsp;</p>`;

  const badgeInner = logoSrc
    ? `<img src="${esc(logoSrc)}" alt="" height="32" border="0" style="display:block;height:32px;max-height:32px;max-width:100px;width:auto;border:0;outline:none;" />`
    : `<p style="margin:0;padding:0;font-family:${FONT};font-size:11px;line-height:14px;font-weight:700;color:#ffffff;">${esc(content.companyName || "Logo")}</p>`;

  const rows = [
    content.phone
      ? contactRow("&#9742;", `<a href="${esc(phoneHref)}" style="color:${text};text-decoration:none;">${esc(content.phone)}</a>`, text)
      : "",
    content.email
      ? contactRow("&#9993;", `<a href="${esc(emailHref)}" style="color:${text};text-decoration:none;">${esc(content.email)}</a>`, text)
      : "",
    content.websiteLabel
      ? contactRow("&#128279;", `<a href="${esc(siteHref)}" style="color:${text};text-decoration:none;" target="_blank">${esc(content.websiteLabel)}</a>`, text)
      : "",
  ]
    .filter(Boolean)
    .join("");

  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="${HTML_04_WIDTH}" align="left" bgcolor="${surface}" style="width:${HTML_04_WIDTH}px;max-width:${HTML_04_WIDTH}px;border-collapse:collapse;background-color:${surface};mso-table-lspace:0pt;mso-table-rspace:0pt;">
  <tr>
    <td bgcolor="${surface}" style="padding:${HTML_04_PAD_Y}px ${HTML_04_PAD_X}px;background-color:${surface};">
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="${innerW}" style="width:${innerW}px;border-collapse:collapse;">
        <tr>
          <td width="${HTML_04_LEFT_W}" valign="middle" bgcolor="${surface}" style="width:${HTML_04_LEFT_W}px;padding:0;background-color:${surface};">
            ${photo}
            <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="${HTML_04_BADGE_W}" bgcolor="${ink}" style="width:${HTML_04_BADGE_W}px;border-collapse:collapse;background-color:${ink};">
              <tr>
                <td height="${HTML_04_BADGE_H}" valign="middle" bgcolor="${ink}" style="height:${HTML_04_BADGE_H}px;padding:8px 10px;background-color:${ink};">
                  ${badgeInner}
                </td>
              </tr>
            </table>
          </td>
          <td width="${rightW}" valign="middle" bgcolor="${surface}" style="width:${rightW}px;padding:0;border-left:2px solid ${accent};background-color:${surface};">
            <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="${rightW}" style="width:${rightW}px;border-collapse:collapse;">
              <tr>
                <td bgcolor="${surface}" style="padding:2px 0 2px 12px;background-color:${surface};">
                  <p style="margin:0 0 2px 0;padding:0;font-family:${FONT};font-size:24px;line-height:28px;font-weight:700;color:${text};">${esc(name)}</p>
                  <p style="margin:0 0 10px 0;padding:0;font-family:${FONT};font-size:14px;line-height:18px;color:${accent};">${esc(role)}</p>
                  <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">
                    ${rows}
                  </table>
                </td>
              </tr>
            </table>
          </td>
        </tr>
      </table>
    </td>
  </tr>
</table>`;
}

function contactRow(icon: string, inner: string, color: string): string {
  return `<tr>
  <td valign="middle" style="padding:0 8px 8px 0;font-family:${FONT};font-size:13px;line-height:18px;color:${color};">${icon}</td>
  <td valign="middle" style="padding:0 0 8px 0;font-family:${FONT};font-size:14px;line-height:18px;color:${color};">${inner}</td>
</tr>`;
}

function absoluteUrl(url: string): string {
  const trimmed = url.trim();
  if (!trimmed) return "";
  if (/^https?:\/\//i.test(trimmed) || trimmed.startsWith("data:")) return trimmed;
  if (typeof window !== "undefined" && trimmed.startsWith("/")) {
    return `${window.location.origin}${trimmed}`;
  }
  return trimmed;
}

function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
