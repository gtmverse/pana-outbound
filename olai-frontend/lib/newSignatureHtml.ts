import { create as createQr } from "qrcode";
import type { SignatureContent } from "@/lib/emailSignatureLayouts";
import {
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

const FONT = "Arial, Helvetica, sans-serif";
const WIDTH = 560;

export function buildNewSignatureHtml(
  layoutId: string,
  content: SignatureContent,
  palette: SignaturePaletteTokens,
): string {
  if (layoutId === HTML_05_LAYOUT_ID) return portraitPanel(content, palette);
  if (layoutId === HTML_06_LAYOUT_ID) return contactPills(content, palette);
  if (layoutId === HTML_07_LAYOUT_ID) return circlePortrait(content, palette);
  if (layoutId === HTML_08_LAYOUT_ID) return socialBar(content, palette);
  if (layoutId === HTML_09_LAYOUT_ID) return logoBar(content, palette, false);
  if (layoutId === HTML_10_LAYOUT_ID) return logoBar(content, palette, true);
  if (layoutId === HTML_11_LAYOUT_ID) return bluePortrait(content, palette);
  if (layoutId === HTML_12_LAYOUT_ID) return profileSplit(content, palette);
  if (layoutId === HTML_13_LAYOUT_ID) return gradientBand(content, palette);
  if (layoutId === HTML_14_LAYOUT_ID) return squarePortrait(content, palette);
  if (layoutId === HTML_15_LAYOUT_ID) return portraitColumn(content, palette);
  if (layoutId === HTML_16_LAYOUT_ID) return followBand(content, palette);
  if (layoutId === HTML_17_LAYOUT_ID) return qrCard(content, palette);
  if (layoutId === HTML_18_LAYOUT_ID) return qrPortrait(content, palette);
  if (layoutId === HTML_19_LAYOUT_ID) return contactSheet(content, palette);
  if (layoutId === HTML_20_LAYOUT_ID) return quoteCard(content, palette);
  if (layoutId === HTML_21_LAYOUT_ID) return quoteSplit(content, palette);
  return "";
}

export { isNewSignatureLayout };

function qrBlock(value: string, color: string): string {
  const data = createQr(value || "https://example.com", { errorCorrectionLevel: "M" });
  const count = data.modules.size;
  const cell = 4;
  const rows: string[] = [];
  for (let y = 0; y < count; y += 1) {
    const cells: string[] = [];
    for (let x = 0; x < count; x += 1) {
      const bg = data.modules.get(y, x) ? color : "#ffffff";
      cells.push(
        `<td width="${cell}" height="${cell}" bgcolor="${bg}" style="width:${cell}px;height:${cell}px;background-color:${bg};font-size:0;line-height:0;">&nbsp;</td>`,
      );
    }
    rows.push(`<tr>${cells.join("")}</tr>`);
  }
  const px = cell * count;
  return `<table role="presentation" width="${px}" cellpadding="0" cellspacing="0" border="0" style="width:${px}px;border-collapse:collapse;">${rows.join("")}</table>`;
}

function qrImage(content: SignatureContent, href: string, color: string): string {
  const remote = content.qrUrl.trim();
  if (remote && /^https?:\/\//i.test(remote)) {
    return `<img src="${esc(absoluteUrl(remote))}" width="128" height="128" alt="QR code" border="0" style="display:block;width:128px;height:128px;border:0;" />`;
  }
  return qrBlock(href, color);
}

function quoteRows(content: SignatureContent, color: string): string {
  const row = (label: string, href: string) =>
    `<p style="margin:0 0 6px 0;font-family:${FONT};font-size:13px;line-height:18px;"><a href="${esc(href)}" style="color:${color};text-decoration:none;">${esc(label)}</a></p>`;
  return [
    content.phone ? row(content.phone, telHref(content.phone)) : "",
    content.email ? row(content.email, `mailto:${content.email}`) : "",
    content.websiteLabel ? row(content.websiteLabel, content.websiteHref || "#") : "",
  ]
    .filter(Boolean)
    .join("");
}

function quoteCard(content: SignatureContent, palette: SignaturePaletteTokens): string {
  const quote = [
    content.tagline
      ? `<p style="margin:0;font-family:${FONT};font-size:18px;line-height:24px;font-weight:700;color:${palette.accent};">${esc(content.tagline)}</p>`
      : "",
    content.tagline2
      ? `<p style="margin:8px 0 0 0;font-family:${FONT};font-size:14px;line-height:18px;color:${palette.text};">${esc(content.tagline2)}</p>`
      : "",
  ].join("");
  return shell(
    `<table role="presentation" width="${WIDTH}" cellpadding="0" cellspacing="0" border="0" style="width:${WIDTH}px;border-collapse:separate;background-color:#ffffff;border:1px solid ${palette.border};border-radius:18px;">
      <tr>
        <td width="230" valign="middle" style="padding:20px 12px 20px 24px;">
          <p style="margin:0;font-family:${FONT};font-size:22px;line-height:26px;font-weight:700;color:${palette.text};">${esc(content.fullName || "Your name")}</p>
          ${content.designation ? `<p style="margin:4px 0 0 0;font-family:${FONT};font-size:14px;line-height:18px;color:${palette.accent};">${esc(content.designation)}</p>` : ""}
          <div style="margin-top:14px;">${quoteRows(content, palette.text)}</div>
        </td>
        <td valign="middle" style="padding:20px 24px 20px 12px;">${quote}</td>
      </tr>
    </table>`,
  );
}

function quoteSplit(content: SignatureContent, palette: SignaturePaletteTokens): string {
  const quote = [
    content.tagline
      ? `<p style="margin:0;font-family:${FONT};font-size:16px;line-height:21px;font-weight:700;color:#ffffff;">${esc(content.tagline)}</p>`
      : "",
    content.tagline2
      ? `<p style="margin:8px 0 0 0;font-family:${FONT};font-size:13px;line-height:17px;color:#ffffff;">${esc(content.tagline2)}</p>`
      : "",
  ].join("");
  return shell(
    `<table role="presentation" width="${WIDTH}" cellpadding="0" cellspacing="0" border="0" style="width:${WIDTH}px;border-collapse:separate;border-radius:16px;">
      <tr>
        <td width="230" valign="middle" bgcolor="${palette.accent}" style="background-color:${palette.accent};padding:16px 18px;">${quote}</td>
        <td valign="middle" bgcolor="${palette.text}" style="background-color:${palette.text};padding:20px 22px;">
          <table role="presentation" cellpadding="0" cellspacing="0" border="0">
            <tr>
              <td valign="middle" style="padding-right:12px;">${photoCell(content, 58, 58, 29, palette.accent, "#ffffff")}</td>
              <td valign="middle">
                <p style="margin:0;font-family:${FONT};font-size:18px;line-height:22px;font-weight:700;color:#ffffff;">${esc(content.fullName || "Your name")}</p>
                ${content.designation ? `<p style="margin:3px 0 0 0;font-family:${FONT};font-size:13px;line-height:16px;color:#ffffff;">${esc(content.designation)}</p>` : ""}
              </td>
            </tr>
          </table>
          <div style="margin-top:14px;">${quoteRows(content, "#ffffff")}</div>
        </td>
      </tr>
    </table>`,
  );
}

function contactSheet(content: SignatureContent, palette: SignaturePaletteTokens): string {
  const year = new Date().getFullYear();
  const role = [
    content.designation ? `<span style="color:${palette.muted};">${esc(content.designation)}</span>` : "",
    content.companyName ? `<span style="color:${palette.accent};">${esc(content.companyName)}</span>` : "",
  ]
    .filter(Boolean)
    .join(` <span style="color:${palette.muted};">at</span> `);
  const chip = (label: string, href: string) =>
    `<a href="${esc(href)}" style="display:inline-block;margin:0 0 6px 0;background-color:${palette.surface};color:${palette.muted};text-decoration:none;border:1px solid ${palette.border};border-radius:999px;padding:6px 10px;font-family:${FONT};font-size:12px;line-height:16px;">${esc(label)}</a>`;
  const chips = [
    content.phone ? chip(content.phone, telHref(content.phone)) : "",
    content.email ? chip(content.email, `mailto:${content.email}`) : "",
    content.address ? chip(content.address, "#") : "",
  ]
    .filter(Boolean)
    .join("<br/>");
  const site = content.websiteLabel
    ? `<a href="${esc(content.websiteHref || "#")}" style="color:${palette.muted};text-decoration:none;">${esc(content.websiteLabel)}</a>`
    : "";
  return shell(
    `<table role="presentation" width="${WIDTH}" cellpadding="0" cellspacing="0" border="0" style="width:${WIDTH}px;border-collapse:separate;background-color:${palette.surface};border-radius:29px;">
      <tr>
        <td style="padding:10px 10px 0 10px;">
          <table role="presentation" width="540" cellpadding="0" cellspacing="0" border="0" style="width:540px;background-color:#ffffff;border:1px solid ${palette.border};border-radius:22px;">
            <tr>
              <td valign="middle" style="padding:16px 12px 16px 18px;">
                ${brand(content, palette)}
                <p style="margin:10px 0 0 0;font-family:${FONT};font-size:24px;line-height:28px;font-weight:700;color:${palette.text};">${esc(content.fullName || "Your name")}</p>
                ${role ? `<p style="margin:4px 0 0 0;font-family:${FONT};font-size:12px;line-height:16px;">${role}</p>` : ""}
              </td>
              <td valign="middle" align="right" style="padding:16px 18px 16px 8px;">${chips}</td>
            </tr>
          </table>
        </td>
      </tr>
      <tr>
        <td style="padding:8px 22px 10px 22px;font-family:${FONT};font-size:12px;line-height:16px;color:${palette.muted};">
          <table role="presentation" width="516" cellpadding="0" cellspacing="0" border="0" style="width:516px;border-collapse:collapse;">
            <tr>
              <td>${year}</td>
              <td align="right">${site}</td>
            </tr>
          </table>
        </td>
      </tr>
    </table>`,
  );
}

function qrPortrait(content: SignatureContent, palette: SignaturePaletteTokens): string {
  const href = content.cardUrl || content.websiteHref || "https://example.com";
  const qr = qrImage(content, href, palette.muted);
  const subtitle = [content.designation, content.tagline2].filter(Boolean).join(" • ");
  return shell(
    `<table role="presentation" width="${WIDTH}" cellpadding="0" cellspacing="0" border="0" style="width:${WIDTH}px;border-collapse:separate;background-color:#ffffff;border-radius:29px;">
      <tr>
        <td width="156" valign="middle" align="center" style="padding:12px 4px 12px 16px;">
          <a href="${esc(href)}" style="text-decoration:none;">${qr}</a>
        </td>
        <td valign="middle" style="padding:12px;">
          <table role="presentation" width="380" cellpadding="0" cellspacing="0" border="0" style="width:380px;background-color:${palette.surface};border-radius:22px;">
            <tr>
              <td style="padding:14px 16px 8px;">
                <table role="presentation" width="348" cellpadding="0" cellspacing="0" border="0" style="width:348px;border-collapse:collapse;">
                  <tr>
                    <td width="78" valign="top">${photoCell(content, 68, 68, 34, palette.accent, palette.surface)}</td>
                    <td valign="top" align="right">${brand(content, palette)}</td>
                  </tr>
                </table>
              </td>
            </tr>
            <tr>
              <td style="padding:8px 16px 16px;">
                <p style="margin:0;font-family:${FONT};font-size:22px;line-height:26px;font-weight:700;color:${palette.text};">${esc(content.fullName || "Your name")}</p>
                ${subtitle ? `<p style="margin:4px 0 0 0;font-family:${FONT};font-size:13px;line-height:18px;color:${palette.muted};">${esc(subtitle)}</p>` : ""}
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>`,
  );
}

function qrCard(content: SignatureContent, palette: SignaturePaletteTokens): string {
  const href = content.cardUrl || content.websiteHref || "https://example.com";
  const role = content.designation
    ? `<p style="margin:0 0 12px 0;font-family:${FONT};font-size:13px;line-height:18px;font-weight:500;color:${palette.muted};">${esc(content.designation)}</p>`
    : "";
  const email = content.email
    ? `<p style="margin:6px 0 0 0;font-family:${FONT};font-size:13px;line-height:18px;"><a href="mailto:${esc(content.email)}" style="color:${palette.muted};text-decoration:none;">${esc(content.email)}</a></p>`
    : "";
  const address = content.address
    ? `<p style="margin:14px 0 0 0;font-family:${FONT};font-size:13px;line-height:18px;color:${palette.muted};">${esc(content.address)}</p>`
    : "";
  const qr = qrImage(content, href, palette.muted);
  return shell(
    `<table role="presentation" width="${WIDTH}" cellpadding="0" cellspacing="0" border="0" style="width:${WIDTH}px;border-collapse:separate;background-color:${palette.surface};border-radius:29px;">
      <tr>
        <td valign="middle" style="padding:18px 12px 18px 22px;">
          ${role}
          <p style="margin:0;font-family:${FONT};font-size:24px;line-height:28px;font-weight:700;color:${palette.text};">${esc(content.fullName || "Your name")}</p>
          ${email}
          ${address}
        </td>
        <td width="168" valign="middle" align="center" style="padding:12px;">
          <a href="${esc(href)}" style="text-decoration:none;">${qr}</a>
        </td>
      </tr>
    </table>`,
  );
}

function socialHref(
  content: SignatureContent,
  kind: "instagram" | "x" | "facebook" | "linkedin",
): string {
  const specific = content.socials?.[kind]?.trim();
  if (specific) return specific;
  return content.websiteHref || content.cardUrl || "#";
}

function followBand(content: SignatureContent, palette: SignaturePaletteTokens): string {
  const role = [
    content.designation ? `<span style="color:${palette.muted};">${esc(content.designation)}</span>` : "",
    content.companyName ? `<span style="color:${palette.text};">${esc(content.companyName)}</span>` : "",
  ]
    .filter(Boolean)
    .join(` <span style="color:${palette.muted};">at</span> `);
  const socials = (
    [
      ["ig", "instagram"],
      ["x", "x"],
      ["f", "facebook"],
      ["in", "linkedin"],
    ] as const
  )
    .map(
      ([label, kind]) =>
        `<a href="${esc(socialHref(content, kind))}" style="display:inline-block;width:22px;height:22px;line-height:22px;text-align:center;border:1px solid ${palette.border};border-radius:6px;color:${palette.text};text-decoration:none;font-family:${FONT};font-size:11px;margin-left:4px;">${label}</a>`,
    )
    .join("");
  const phone = content.phone
    ? `<a href="${esc(telHref(content.phone))}" style="color:${palette.muted};text-decoration:none;font-family:${FONT};font-size:13px;margin-right:12px;">${esc(content.phone)}</a>`
    : "";
  const email = content.email
    ? `<a href="mailto:${esc(content.email)}" style="color:${palette.muted};text-decoration:none;font-family:${FONT};font-size:13px;">${esc(content.email)}</a>`
    : "";
  return shell(
    `<table role="presentation" width="${WIDTH}" cellpadding="0" cellspacing="0" border="0" style="width:${WIDTH}px;border-collapse:separate;background-color:${palette.surface};border-radius:29px;">
      <tr>
        <td style="padding:16px 22px 8px;background-color:${palette.surface};">
          <table role="presentation" width="516" cellpadding="0" cellspacing="0" border="0" style="width:516px;border-collapse:collapse;">
            <tr>
              <td valign="bottom" width="96">${photoCell(content, 74, 74, 37, palette.accent, palette.surface)}</td>
              <td valign="bottom" align="right" style="font-family:${FONT};font-size:13px;color:${palette.muted};">Follow me at ${socials}</td>
            </tr>
          </table>
        </td>
      </tr>
      <tr>
        <td style="padding:8px 22px 16px;">
          <table role="presentation" width="516" cellpadding="0" cellspacing="0" border="0" style="width:516px;border-collapse:collapse;">
            <tr>
              <td valign="middle">
                <p style="margin:0;font-family:${FONT};font-size:18px;line-height:22px;font-weight:700;color:${palette.text};">${esc(content.fullName || "Your name")}</p>
                ${role ? `<p style="margin:4px 0 0 0;font-family:${FONT};font-size:12px;line-height:16px;">${role}</p>` : ""}
              </td>
              <td valign="middle" align="right">${phone}${email}</td>
            </tr>
          </table>
        </td>
      </tr>
    </table>`,
  );
}

function portraitColumn(content: SignatureContent, palette: SignaturePaletteTokens): string {
  const role = content.designation
    ? `<p style="margin:6px 0 0 0;font-family:${FONT};font-size:12px;line-height:16px;font-weight:500;color:${palette.accent};text-align:center;">${esc(content.designation)}</p>`
    : "";
  const bio = content.tagline
    ? `<p style="margin:10px 0 0 0;font-family:${FONT};font-size:13px;line-height:18px;color:${palette.muted};">${esc(content.tagline)}</p>`
    : "";
  const phone = content.phone ? pill(content.phone, telHref(content.phone), palette) : "";
  const email = content.email ? pill(content.email, `mailto:${content.email}`, palette) : "";
  return shell(
    `<table role="presentation" width="${WIDTH}" cellpadding="0" cellspacing="0" border="0" style="width:${WIDTH}px;border-collapse:separate;background-color:${palette.surface};border-radius:29px;">
      <tr>
        <td width="188" rowspan="2" valign="middle" style="width:188px;border-right:1px solid ${palette.border};padding:16px 12px;text-align:center;">
          ${photoCell(content, 86, 86, 43, palette.accent, palette.surface)}
          <p style="margin:10px 0 0 0;font-family:${FONT};font-size:17px;line-height:22px;font-weight:700;color:${palette.text};text-align:center;">${esc(content.fullName || "Your name")}</p>
          ${role}
        </td>
        <td valign="middle" style="padding:16px 22px 12px;border-bottom:1px solid ${palette.border};">
          ${brand(content, palette)}
          ${bio}
        </td>
      </tr>
      <tr>
        <td valign="middle" style="padding:12px 22px;">${phone}${email}</td>
      </tr>
    </table>`,
  );
}

function squarePortrait(content: SignatureContent, palette: SignaturePaletteTokens): string {
  const role = [
    content.designation ? `<span style="color:${palette.muted};">${esc(content.designation)}</span>` : "",
    content.tagline2 ? `<span style="color:${palette.accent};">${esc(content.tagline2)}</span>` : "",
  ]
    .filter(Boolean)
    .join(` <span style="color:${palette.muted};">•</span> `);
  const bio = content.tagline
    ? `<p style="margin:8px 0 0 0;font-family:${FONT};font-size:13px;line-height:18px;color:${palette.muted};">${esc(content.tagline)}</p>`
    : "";
  const email = content.email ? pill(content.email, `mailto:${content.email}`, palette) : "";
  return shell(
    `<table role="presentation" width="${WIDTH}" cellpadding="0" cellspacing="0" border="0" style="width:${WIDTH}px;border-collapse:separate;background-color:${palette.surface};border-radius:29px;">
      <tr>
        <td width="206" valign="middle" bgcolor="${palette.accent}" style="width:206px;background-color:${palette.accent};">${photoCell(content, 206, 206, 0, palette.accent, palette.surface)}</td>
        <td valign="middle" style="padding:16px 18px 16px 22px;">
          ${email}
          <p style="margin:10px 0 0 0;font-family:${FONT};font-size:28px;line-height:32px;font-weight:700;color:${palette.text};">${esc(content.fullName || "Your name")}</p>
          ${role ? `<p style="margin:6px 0 0 0;font-family:${FONT};font-size:13px;line-height:18px;">${role}</p>` : ""}
          ${bio}
        </td>
      </tr>
    </table>`,
  );
}

function gradientBand(content: SignatureContent, palette: SignaturePaletteTokens): string {
  const subtitle = [content.designation, content.tagline2].filter(Boolean).join(" • ");
  const pills = [
    content.phone ? pill(content.phone, telHref(content.phone), palette) : "",
    content.email ? pill(content.email, `mailto:${content.email}`, palette) : "",
    content.websiteLabel ? pill(content.websiteLabel, content.websiteHref || "#", palette) : "",
  ]
    .filter(Boolean)
    .join("");
  return shell(
    `<table role="presentation" width="${WIDTH}" cellpadding="0" cellspacing="0" border="0" style="width:${WIDTH}px;border-collapse:separate;background-color:${palette.surface};border-radius:29px;">
      <tr>
        <td style="padding:16px 16px 8px 16px;">
          <table role="presentation" width="528" cellpadding="0" cellspacing="0" border="0" style="width:528px;border-collapse:collapse;">
            <tr>
              <td width="108" valign="middle">${photoCell(content, 96, 96, 48, palette.accent, palette.surface)}</td>
              <td valign="middle" style="padding-left:12px;">
                <p style="margin:0;font-family:${FONT};font-size:22px;line-height:26px;font-weight:700;color:${palette.text};">${esc(content.fullName || "Your name")}</p>
                ${subtitle ? `<p style="margin:4px 0 0 0;font-family:${FONT};font-size:13px;line-height:18px;color:${palette.muted};">${esc(subtitle)}</p>` : ""}
              </td>
              <td valign="middle" align="right" style="font-family:${FONT};font-size:12px;color:${palette.text};">
                <a href="${esc(socialHref(content, "instagram"))}" style="color:${palette.text};text-decoration:none;">ig</a>
                &nbsp;<a href="${esc(socialHref(content, "x"))}" style="color:${palette.text};text-decoration:none;">x</a>
                &nbsp;<a href="${esc(socialHref(content, "facebook"))}" style="color:${palette.text};text-decoration:none;">f</a>
                &nbsp;<a href="${esc(socialHref(content, "linkedin"))}" style="color:${palette.text};text-decoration:none;">in</a>
              </td>
            </tr>
          </table>
        </td>
      </tr>
      <tr>
        <td align="center" style="padding:8px 16px 16px 16px;">${pills}</td>
      </tr>
    </table>`,
  );
}

function profileSplit(content: SignatureContent, palette: SignaturePaletteTokens): string {
  const role = content.designation
    ? `<p style="margin:6px 0 0 0;font-family:${FONT};font-size:12px;line-height:16px;font-weight:500;color:${palette.accent};text-align:center;">${esc(content.designation)}</p>`
    : "";
  const bio = content.tagline
    ? `<p style="margin:10px 0 0 0;font-family:${FONT};font-size:13px;line-height:18px;color:${palette.muted};">${esc(content.tagline)}</p>`
    : "";
  const soft = (label: string, href: string) =>
    `<a href="${esc(href)}" style="display:inline-block;margin:0 8px 6px 0;background-color:${palette.surface};color:${palette.muted};text-decoration:none;border-radius:999px;padding:6px 10px;font-family:${FONT};font-size:12px;line-height:16px;font-weight:500;">${esc(label)}</a>`;
  const pills = [
    content.phone ? soft(content.phone, telHref(content.phone)) : "",
    content.email ? soft(content.email, `mailto:${content.email}`) : "",
  ]
    .filter(Boolean)
    .join("");
  return shell(
    `<table role="presentation" width="${WIDTH}" cellpadding="0" cellspacing="0" border="0" style="width:${WIDTH}px;border-collapse:separate;background-color:#ffffff;border-radius:30px;">
      <tr>
        <td width="176" valign="middle" style="padding:16px 8px 16px 18px;text-align:center;">
          ${photoCell(content, 84, 84, 42, palette.accent, palette.surface)}
          <p style="margin:8px 0 0 0;font-family:${FONT};font-size:18px;line-height:22px;font-weight:700;color:${palette.text};text-align:center;">${esc(content.fullName || "Your name")}</p>
          ${role}
        </td>
        <td width="1" style="width:1px;background-color:${palette.border};font-size:0;line-height:0;">&nbsp;</td>
        <td valign="middle" style="padding:16px 18px 16px 16px;">
          ${brand(content, palette)}
          ${bio}
          <div style="margin-top:10px;">${pills}</div>
        </td>
      </tr>
    </table>`,
  );
}

function portraitPanel(content: SignatureContent, palette: SignaturePaletteTokens): string {
  const photo = photoCell(content, 150, 186, 16, palette.accent, palette.surface);
  const role = content.designation
    ? `<p style="margin:0 0 8px 0;font-family:${FONT};font-size:11px;line-height:16px;font-weight:700;color:${palette.muted};">${esc(content.designation)}</p>`
    : "";
  return shell(
    `<table role="presentation" width="${WIDTH}" cellpadding="0" cellspacing="0" border="0" style="width:${WIDTH}px;border-collapse:separate;background-color:#ffffff;border-radius:28px;">
      <tr>
        <td style="padding:12px;">
          <table role="presentation" width="536" cellpadding="0" cellspacing="0" border="0" style="width:536px;border-collapse:collapse;">
            <tr>
              <td width="150" valign="top">${photo}</td>
              <td valign="middle" style="padding-left:10px;background-color:${palette.surface};border-radius:20px;">
                <div style="padding:14px 16px;font-family:${FONT};">
                  ${role}
                  ${brand(content, palette)}
                  <p style="margin:8px 0 6px 0;font-family:${FONT};font-size:24px;line-height:28px;font-weight:700;color:${palette.text};">${esc(content.fullName || "Your name")}</p>
                  ${lines(content, palette.muted, ["email", "address"])}
                </div>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>`,
  );
}

function contactPills(content: SignatureContent, palette: SignaturePaletteTokens): string {
  const pills = [
    content.phone ? pill(content.phone, telHref(content.phone), palette) : "",
    content.email ? pill(content.email, `mailto:${content.email}`, palette) : "",
    content.websiteLabel
      ? pill(content.websiteLabel, content.websiteHref || "#", palette)
      : "",
  ]
    .filter(Boolean)
    .join("");
  const role = content.designation
    ? `<p style="margin:0 0 8px 0;"><span style="display:inline-block;background-color:${palette.primary};color:#ffffff;border-radius:999px;padding:4px 10px;font-family:${FONT};font-size:11px;font-weight:700;">${esc(content.designation)}</span></p>`
    : "";
  const bio = content.tagline
    ? `<p style="margin:8px 0 0 0;font-family:${FONT};font-size:12px;line-height:18px;color:${palette.muted};">${esc(content.tagline)}</p>`
    : "";
  return shell(
    `<table role="presentation" width="${WIDTH}" cellpadding="0" cellspacing="0" border="0" style="width:${WIDTH}px;border-collapse:separate;background-color:${palette.surface};border-radius:28px;">
      <tr>
        <td width="240" valign="middle" style="padding:16px 8px 16px 16px;">
          ${brand(content, palette)}
          <div style="margin-top:10px;">${pills}</div>
        </td>
        <td valign="middle" style="padding:12px 14px 12px 8px;">
          <table role="presentation" width="298" cellpadding="0" cellspacing="0" border="0" style="width:298px;background-color:#ffffff;border-radius:22px;">
            <tr><td style="padding:16px 18px;">
              ${role}
              <p style="margin:0;font-family:${FONT};font-size:26px;line-height:30px;font-weight:700;color:${palette.text};">${esc(content.fullName || "Your name")}</p>
              ${bio}
            </td></tr>
          </table>
        </td>
      </tr>
    </table>`,
  );
}

function circlePortrait(content: SignatureContent, palette: SignaturePaletteTokens): string {
  const role = content.designation || content.companyName
    ? `<p style="margin:4px 0 8px 0;font-family:${FONT};font-size:13px;line-height:18px;color:${palette.muted};">${esc(content.designation)}${content.designation && content.companyName ? " at " : ""}${content.companyName ? `<span style="color:${palette.accent};font-weight:700;">${esc(content.companyName)}</span>` : ""}</p>`
    : "";
  const pills = [
    content.phone ? pill(content.phone, telHref(content.phone), palette) : "",
    content.email ? pill(content.email, `mailto:${content.email}`, palette) : "",
  ]
    .filter(Boolean)
    .join(" ");
  return shell(
    `<table role="presentation" width="${WIDTH}" cellpadding="0" cellspacing="0" border="0" style="width:${WIDTH}px;border-collapse:separate;background-color:#ffffff;border-radius:28px;">
      <tr>
        <td valign="middle" style="padding:16px 8px 16px 18px;">
          ${content.logoUrl ? brand(content, palette) : ""}
          <p style="margin:8px 0 0 0;font-family:${FONT};font-size:26px;line-height:30px;font-weight:700;color:${palette.text};">${esc(content.fullName || "Your name")}</p>
          ${role}
          <div>${pills}</div>
        </td>
        <td width="164" valign="middle" align="right" style="padding:16px 18px 16px 0;">
          ${photoCell(content, 148, 148, 74, palette.accent, palette.surface)}
        </td>
      </tr>
    </table>`,
  );
}

function socialBar(content: SignatureContent, palette: SignaturePaletteTokens): string {
  const subtitle = [content.designation, content.tagline2].filter(Boolean).join(" • ");
  const pills = [
    content.phone ? pill(content.phone, telHref(content.phone), palette) : "",
    content.email ? pill(content.email, `mailto:${content.email}`, palette) : "",
  ]
    .filter(Boolean)
    .join(" ");
  return shell(
    `<table role="presentation" width="${WIDTH}" cellpadding="0" cellspacing="0" border="0" style="width:${WIDTH}px;border-collapse:separate;background-color:#ffffff;border-radius:28px;">
      <tr>
        <td style="padding:14px 14px 6px 14px;">
          <table role="presentation" width="532" cellpadding="0" cellspacing="0" border="0" style="width:532px;border-collapse:collapse;">
            <tr>
              <td valign="middle">${brand(content, palette)}</td>
              <td valign="middle" align="right">${pills}</td>
            </tr>
          </table>
        </td>
      </tr>
      <tr>
        <td style="padding:6px 14px 14px 14px;">
          <table role="presentation" width="532" cellpadding="0" cellspacing="0" border="0" style="width:532px;background-color:${palette.surface};border-radius:18px;">
            <tr>
              <td width="68" valign="middle" style="padding:10px 0 10px 12px;">${photoCell(content, 52, 52, 26, palette.accent, "#ffffff")}</td>
              <td valign="middle" style="padding:10px 8px;">
                <p style="margin:0;font-family:${FONT};font-size:18px;line-height:22px;font-weight:700;color:${palette.text};">${esc(content.fullName || "Your name")}</p>
                ${subtitle ? `<p style="margin:2px 0 0 0;font-family:${FONT};font-size:12px;line-height:16px;color:${palette.muted};">${esc(subtitle)}</p>` : ""}
              </td>
              <td valign="middle" align="right" style="padding:10px 12px 10px 0;font-family:${FONT};font-size:12px;color:${palette.muted};">
                <a href="${esc(socialHref(content, "linkedin"))}" style="color:${palette.muted};text-decoration:none;">in</a>
                &nbsp;<a href="${esc(socialHref(content, "x"))}" style="color:${palette.muted};text-decoration:none;">x</a>
                &nbsp;<a href="${esc(socialHref(content, "facebook"))}" style="color:${palette.muted};text-decoration:none;">f</a>
                &nbsp;<a href="${esc(socialHref(content, "instagram"))}" style="color:${palette.muted};text-decoration:none;">ig</a>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>`,
  );
}

function logoBar(
  content: SignatureContent,
  palette: SignaturePaletteTokens,
  withPhoto: boolean,
): string {
  const photo = withPhoto
    ? `<td width="84" valign="middle">${photoCell(content, 72, 72, 36, palette.accent, palette.surface)}</td>`
    : "";
  return shell(
    `<table role="presentation" width="${WIDTH}" cellpadding="0" cellspacing="0" border="0" style="width:${WIDTH}px;border-collapse:separate;background-color:${palette.surface};border:1px solid ${palette.border};border-radius:12px;">
      <tr>
        <td style="padding:14px 16px;">
          <table role="presentation" width="528" cellpadding="0" cellspacing="0" border="0" style="width:528px;border-collapse:collapse;">
            <tr>
              ${photo}
              <td valign="middle">
                <p style="margin:0;font-family:${FONT};font-size:15px;line-height:18px;font-weight:700;color:${palette.text};">${esc(content.fullName || "Your name")}</p>
                ${content.designation ? `<p style="margin:2px 0 4px 0;font-family:${FONT};font-size:12px;line-height:16px;color:${palette.muted};">${esc(content.designation)}</p>` : ""}
                ${lines(content, palette.primary, ["email", "website", "phone"])}
              </td>
              <td width="120" valign="middle" align="right">${logo(content, palette.text)}</td>
            </tr>
          </table>
        </td>
      </tr>
    </table>`,
  );
}

function bluePortrait(content: SignatureContent, palette: SignaturePaletteTokens): string {
  return shell(
    `<table role="presentation" width="${WIDTH}" cellpadding="0" cellspacing="0" border="0" style="width:${WIDTH}px;border-collapse:separate;background-color:${palette.surface};border-radius:12px;">
      <tr>
        <td width="94" valign="middle" style="padding:14px 0 14px 16px;">${photoCell(content, 78, 78, 39, palette.secondary, palette.text)}</td>
        <td valign="middle" style="padding:14px 10px;">
          <p style="margin:0;font-family:${FONT};font-size:18px;line-height:22px;font-weight:700;color:${palette.text};">${esc(content.fullName || "Your name")}</p>
          ${content.designation || content.companyName ? `<p style="margin:2px 0 0 0;font-family:${FONT};font-size:13px;line-height:18px;color:${palette.muted};">${esc([content.designation, content.companyName].filter(Boolean).join(" · "))}</p>` : ""}
        </td>
        <td valign="middle" align="right" style="padding:14px 16px 14px 0;">
          ${lines(content, palette.text, ["email", "website", "phone"], "right")}
          <p style="margin:8px 0 0 0;font-family:${FONT};font-size:12px;">
            <a href="${esc(socialHref(content, "facebook"))}" style="color:${palette.text};text-decoration:none;">f</a>
            &nbsp;<a href="${esc(socialHref(content, "x"))}" style="color:${palette.text};text-decoration:none;">x</a>
            &nbsp;<a href="${esc(socialHref(content, "linkedin"))}" style="color:${palette.text};text-decoration:none;">in</a>
          </p>
        </td>
      </tr>
    </table>`,
  );
}

function brand(content: SignatureContent, palette: SignaturePaletteTokens): string {
  if (content.logoUrl) {
    return `<img src="${esc(absoluteUrl(content.logoUrl))}" alt="${esc(content.companyName || "Logo")}" height="28" style="display:block;height:28px;max-width:140px;border:0;" />`;
  }
  const parts = content.companyName.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "";
  const [first, ...rest] = parts;
  return `<p style="margin:0;font-family:${FONT};font-size:14px;line-height:18px;font-weight:700;color:${palette.text};">${esc(first)}${rest.length ? ` <span style="color:${palette.accent};">${esc(rest.join(" "))}</span>` : ""}</p>`;
}

function logo(content: SignatureContent, color: string): string {
  if (content.logoUrl) {
    return `<img src="${esc(absoluteUrl(content.logoUrl))}" alt="${esc(content.companyName || "Logo")}" height="36" style="display:block;height:36px;max-width:110px;border:0;margin-left:auto;" />`;
  }
  if (!content.companyName) return "";
  return `<p style="margin:0;font-family:${FONT};font-size:13px;line-height:16px;font-weight:700;color:${color};text-align:right;">${esc(content.companyName)}</p>`;
}

function photoCell(
  content: SignatureContent,
  width: number,
  height: number,
  radius: number,
  accent: string,
  surface: string,
): string {
  if (content.photoUrl) {
    return `<img src="${esc(absoluteUrl(content.photoUrl))}" alt="${esc(content.fullName || "Portrait")}" width="${width}" height="${height}" style="display:block;width:${width}px;height:${height}px;border-radius:${radius}px;object-fit:cover;border:0;" />`;
  }
  const size = Math.max(14, Math.round(width * 0.28));
  return `<table role="presentation" width="${width}" cellpadding="0" cellspacing="0" border="0" bgcolor="${accent}" style="width:${width}px;border-collapse:collapse;background-color:${accent};border-radius:${radius}px;"><tr><td width="${width}" height="${height}" align="center" valign="middle" bgcolor="${accent}" style="width:${width}px;height:${height}px;background-color:${accent};border-radius:${radius}px;color:${surface};font-family:${FONT};font-size:${size}px;font-weight:700;text-align:center;">${esc(initials(content.fullName))}</td></tr></table>`;
}

type LineKind = "email" | "website" | "phone" | "address";

function lines(
  content: SignatureContent,
  color: string,
  kinds: LineKind[],
  align: "left" | "right" = "left",
): string {
  const rows = kinds
    .map((kind) => {
      if (kind === "email" && content.email) {
        return link(content.email, `mailto:${content.email}`, color, align);
      }
      if (kind === "phone" && content.phone) {
        return link(content.phone, telHref(content.phone), color, align);
      }
      if (kind === "website" && content.websiteLabel) {
        return link(content.websiteLabel, content.websiteHref || "#", color, align);
      }
      if (kind === "address" && content.address) {
        return `<p style="margin:0 0 3px 0;font-family:${FONT};font-size:12px;line-height:16px;color:${color};text-align:${align};">${esc(content.address)}</p>`;
      }
      return "";
    })
    .filter(Boolean);
  return rows.join("");
}

function link(label: string, href: string, color: string, align: "left" | "right"): string {
  return `<p style="margin:0 0 3px 0;font-family:${FONT};font-size:12px;line-height:16px;text-align:${align};"><a href="${esc(href)}" style="color:${color};text-decoration:none;">${esc(label)}</a></p>`;
}

function pill(label: string, href: string, palette: SignaturePaletteTokens): string {
  return `<a href="${esc(href)}" style="display:inline-block;margin:0 6px 6px 0;background-color:#ffffff;color:${palette.muted};text-decoration:none;border-radius:999px;padding:6px 10px;font-family:${FONT};font-size:12px;line-height:16px;">${esc(label)}</a>`;
}

function shell(inner: string): string {
  return inner;
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return `${parts[0]?.[0] || ""}${parts[1]?.[0] || ""}`.toUpperCase() || "?";
}

function telHref(phone: string): string {
  return `tel:${phone.replace(/[^\d+]/g, "")}`;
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
