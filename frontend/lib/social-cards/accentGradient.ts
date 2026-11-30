/** Build white → accent gradient washes from any accent hex (not hardcoded purple). */

function parseHex(hex: string): [number, number, number] | null {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!match) return null;
  const n = parseInt(match[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function mixWithWhite(hex: string, whiteWeight: number): string {
  const rgb = parseHex(hex);
  if (!rgb) return hex;
  const [r, g, b] = rgb;
  const w = Math.min(1, Math.max(0, whiteWeight));
  const mix = (c: number) => Math.round(c + (255 - c) * w);
  return `rgb(${mix(r)}, ${mix(g)}, ${mix(b)})`;
}

export function accentGradientWash(accent: string, bold = false): string {
  if (bold) {
    return [
      "linear-gradient(155deg,",
      "#ffffff 0%,",
      `${mixWithWhite(accent, 0.88)} 18%,`,
      `${mixWithWhite(accent, 0.55)} 48%,`,
      `${accent}cc 78%,`,
      `${accent} 100%)`,
    ].join(" ");
  }
  return `linear-gradient(145deg, #ffffff 0%, #f8fafc 40%, ${accent}18 100%)`;
}
