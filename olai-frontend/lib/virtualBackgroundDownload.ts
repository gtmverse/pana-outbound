import QRCode from "qrcode";

export const VIRTUAL_BG_WIDTH = 1920;
export const VIRTUAL_BG_HEIGHT = 1080;

export type VbQrCorner =
  | "top-left"
  | "top-right"
  | "bottom-left"
  | "bottom-right";

/** Virtual background: full-bleed image or theme gradient + optional center logo + QR. */
export interface VirtualBackgroundOptions {
  cardUrl: string;
  primary: string;
  secondary: string;
  /** Unused for rendering — kept for API compatibility. */
  fullName?: string;
  designation?: string;
  companyName?: string;
  location?: string;
  /** Workspace / brand logo shown in the center when `showCenterLogo` is true. */
  logoUrl?: string | null;
  backgroundImageDataUrl?: string | null;
  qrDark?: string;
  qrLight?: string;
  /** @deprecated Prefer `qrScale`; still honored if `qrScale` omitted. */
  condensed?: boolean;
  showQr?: boolean;
  /** Corner for the QR (default bottom-right). */
  qrPosition?: VbQrCorner;
  /** QR size as a fraction of min(canvas width, height), e.g. 0.08–0.22 (default 0.14). */
  qrScale?: number;
  /** Draw `logoUrl` centered on the background. */
  showCenterLogo?: boolean;
  /** Line shown above the QR inside the white card. */
  qrCaption?: string;
  /** Pre-rendered QR (styled). When set, this image is drawn instead of a plain code. */
  qrImageDataUrl?: string | null;
}

export const VIRTUAL_BG_QR_CAPTION = "Scan to save my contact details";

function fillRoundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
  ctx.fill();
}

function captionCardMetrics(
  ctx: CanvasRenderingContext2D,
  qrSize: number,
  caption: string,
) {
  const pad = Math.round(qrSize * 0.1);
  let fontSize = Math.round(qrSize * 0.115);
  const maxText = qrSize + pad;
  ctx.font = `500 ${fontSize}px ui-sans-serif, system-ui, sans-serif`;
  while (fontSize > 12 && ctx.measureText(caption).width > maxText) {
    fontSize -= 1;
    ctx.font = `500 ${fontSize}px ui-sans-serif, system-ui, sans-serif`;
  }
  const textGap = Math.round(qrSize * 0.07);
  const boxW = qrSize + pad * 2;
  const boxH = pad + fontSize + textGap + qrSize + pad;
  return { pad, fontSize, textGap, boxW, boxH };
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (/^https?:\/\//i.test(url)) {
      img.crossOrigin = "anonymous";
    }
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Image failed to load"));
    img.src = url;
  });
}

function clamp(n: number, min: number, max: number) {
  return Math.min(max, Math.max(min, n));
}

/**
 * Renders a 1920×1080 PNG for Zoom/Teams: background + optional center logo + QR in a corner.
 * Contact info lives on the page the QR opens.
 */
export async function renderVirtualBackgroundPng(
  opts: VirtualBackgroundOptions,
): Promise<Blob> {
  const W = VIRTUAL_BG_WIDTH;
  const H = VIRTUAL_BG_HEIGHT;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas not supported");

  const drawGradientBg = () => {
    const g = ctx.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, opts.primary);
    g.addColorStop(1, opts.secondary);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  };

  if (opts.backgroundImageDataUrl?.trim()) {
    try {
      const photo = await loadImage(opts.backgroundImageDataUrl.trim());
      const scale = Math.max(W / photo.width, H / photo.height);
      const dw = photo.width * scale;
      const dh = photo.height * scale;
      const ox = (W - dw) / 2;
      const oy = (H - dh) / 2;
      ctx.drawImage(photo, ox, oy, dw, dh);
    } catch {
      drawGradientBg();
    }
  } else {
    drawGradientBg();
  }

  if (opts.showCenterLogo && opts.logoUrl?.trim()) {
    try {
      const logo = await loadImage(opts.logoUrl.trim());
      const maxW = W * 0.28;
      const maxH = H * 0.38;
      let lw = logo.width;
      let lh = logo.height;
      const s = Math.min(maxW / lw, maxH / lh, 1);
      lw *= s;
      lh *= s;
      const lx = (W - lw) / 2;
      const ly = (H - lh) / 2;
      ctx.drawImage(logo, lx, ly, lw, lh);
    } catch {
      /* ignore logo load errors */
    }
  }

  const toBlob = () =>
    new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (blob) => {
          if (blob) resolve(blob);
          else reject(new Error("PNG export failed"));
        },
        "image/png",
        0.92,
      );
    });

  if (opts.showQr === false || !opts.cardUrl?.trim()) {
    return toBlob();
  }

  const condensed = opts.condensed === true;
  const pad = Math.round(Math.min(W, H) * 0.04);
  const qrDark = opts.qrDark || "#000000ff";
  const qrLight = opts.qrLight || "#ffffffff";
  const qrScale = clamp(
    opts.qrScale != null ? opts.qrScale : condensed ? 0.11 : 0.14,
    0.06,
    0.28,
  );
  const qrSize = Math.round(Math.min(W, H) * qrScale);
  const qrDataUrl = opts.qrImageDataUrl?.trim()
    ? opts.qrImageDataUrl.trim()
    : await QRCode.toDataURL(opts.cardUrl, {
        width: qrSize,
        margin: 1,
        color: { dark: qrDark, light: qrLight },
      });
  const qrImg = new Image();
  await new Promise<void>((resolve, reject) => {
    qrImg.onload = () => resolve();
    qrImg.onerror = () => reject(new Error("QR decode failed"));
    qrImg.src = qrDataUrl;
  });

  const corner = opts.qrPosition ?? "bottom-right";
  const caption = opts.qrCaption?.trim() || "";
  const card = caption ? captionCardMetrics(ctx, qrSize, caption) : null;
  const boxW = card ? card.boxW : qrSize + 24;
  const boxH = card ? card.boxH : qrSize + 24;
  let boxX: number;
  let boxY: number;
  switch (corner) {
    case "top-left":
      boxX = pad;
      boxY = pad;
      break;
    case "top-right":
      boxX = W - boxW - pad;
      boxY = pad;
      break;
    case "bottom-left":
      boxX = pad;
      boxY = H - boxH - pad;
      break;
    case "bottom-right":
    default:
      boxX = W - boxW - pad;
      boxY = H - boxH - pad;
  }

  if (card) {
    ctx.save();
    ctx.shadowColor = "rgba(0,0,0,0.18)";
    ctx.shadowBlur = 28;
    ctx.shadowOffsetY = 8;
    ctx.fillStyle = "#ffffff";
    fillRoundRect(ctx, boxX, boxY, boxW, boxH, Math.round(qrSize * 0.08));
    ctx.restore();
    ctx.fillStyle = "#6b7280";
    ctx.font = `500 ${card.fontSize}px ui-sans-serif, system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.fillText(caption, boxX + boxW / 2, boxY + card.pad);
    const qrX = boxX + (boxW - qrSize) / 2;
    const qrY = boxY + card.pad + card.fontSize + card.textGap;
    ctx.drawImage(qrImg, qrX, qrY, qrSize, qrSize);
  } else {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(boxX, boxY, boxW, boxH);
    ctx.drawImage(qrImg, boxX + 12, boxY + 12, qrSize, qrSize);
  }

  return toBlob();
}

export function downloadBlob(blob: Blob, filename: string) {
  const objectUrl = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = objectUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(objectUrl);
}
