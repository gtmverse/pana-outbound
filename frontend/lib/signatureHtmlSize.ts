/** Signature sizes for emails. Layouts are designed at "large". */
export const SIGNATURE_SIZES = [
  { id: "small", label: "Small", scale: 0.7 },
  { id: "medium", label: "Medium", scale: 0.85 },
  { id: "large", label: "Large", scale: 1 },
] as const;

export type SignatureSizeId = (typeof SIGNATURE_SIZES)[number]["id"];
export const DEFAULT_SIGNATURE_SIZE: SignatureSizeId = "small";

export function signatureSize(id?: string | null) {
  return SIGNATURE_SIZES.find((s) => s.id === id) ?? SIGNATURE_SIZES[0];
}

/** Designed width of a signature, read from its outer table. */
export function signatureNaturalWidth(html: string): number | null {
  const match = /<table[^>]*\bwidth="(\d+)"/i.exec(html || "");
  return match ? Number(match[1]) : null;
}

function scalePx(value: string, scale: number) {
  const n = Number(value);
  if (!Number.isFinite(n) || n === 0) return value;
  // Whole pixels (Outlook mishandles fractions); keep hairlines visible.
  const sign = n < 0 ? -1 : 1;
  return String(sign * Math.max(1, Math.round(Math.abs(n) * scale)));
}

/**
 * Shrink a signature for email. Email clients ignore CSS transforms, so every
 * pixel size (widths, heights, fonts, padding) is rewritten instead.
 */
export function scaleSignatureHtml(html: string, scale: number): string {
  if (!html || scale >= 0.999) return html;
  return html
    .replace(/\b(width|height)="(\d+(?:\.\d+)?)"/gi, (_m, attr, n) => `${attr}="${scalePx(n, scale)}"`)
    .replace(/(\d+(?:\.\d+)?)px/g, (_m, n) => `${scalePx(n, scale)}px`);
}
