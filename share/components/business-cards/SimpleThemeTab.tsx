import { CardColors } from "./types";

interface SimpleThemeTabProps {
  selectedColors: CardColors;
  onColorsChange: (colors: CardColors) => void;
}

function hexToRgb(hex: string): { r: number; g: number; b: number } | null {
  const h = hex.replace("#", "");
  if (h.length !== 6) return null;
  const n = parseInt(h, 16);
  if (Number.isNaN(n)) return null;
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

function rgbToHex(r: number, g: number, b: number): string {
  const c = (x: number) =>
    Math.max(0, Math.min(255, Math.round(x)))
      .toString(16)
      .padStart(2, "0");
  return `#${c(r)}${c(g)}${c(b)}`;
}

function mixHex(a: string, b: string, t: number): string {
  const A = hexToRgb(a);
  const B = hexToRgb(b);
  if (!A || !B) return a;
  const r = A.r + (B.r - A.r) * t;
  const g = A.g + (B.g - A.g) * t;
  const bl = A.b + (B.b - A.b) * t;
  return rgbToHex(r, g, bl);
}

/** One accent drives primary, secondary, tertiary; background stays white. */
export function accentToCardColors(accent: string): CardColors {
  return {
    background: "#FFFFFF",
    primary: accent,
    secondary: mixHex(accent, "#0f172a", 0.45),
    tertiary: mixHex(accent, "#ffffff", 0.55),
  };
}

export default function SimpleThemeTab({
  selectedColors,
  onColorsChange,
}: SimpleThemeTabProps) {
  const accent = selectedColors.primary || "#1e3a8a";

  return (
    <div className="p-6">
      <h2 className="text-lg font-semibold text-gray-900">Theme</h2>

      <div className="mt-6 flex flex-col gap-4 sm:flex-row sm:items-center">
        <label className="flex cursor-pointer items-center gap-3">
          <input
            type="color"
            value={accent}
            onChange={(e) => onColorsChange(accentToCardColors(e.target.value))}
            className="h-14 w-14 cursor-pointer rounded-lg border border-gray-200 bg-white p-1 shadow-sm"
            title="Accent color"
          />
          <div>
            <span className="text-xs font-medium uppercase text-gray-500">
              Accent
            </span>
            <input
              type="text"
              value={accent}
              onChange={(e) => {
                const v = e.target.value.trim();
                if (/^#[0-9A-Fa-f]{6}$/.test(v)) {
                  onColorsChange(accentToCardColors(v));
                }
              }}
              className="mt-0.5 block w-36 rounded-md border border-gray-200 px-2 py-1 font-mono text-sm"
              placeholder="#1e3a8a"
            />
          </div>
        </label>
      </div>
    </div>
  );
}
