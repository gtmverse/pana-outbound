import { CardColors } from "./types";
import { COLOR_PALETTES } from "./color-palettes";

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

function paletteMatches(a: CardColors, b: CardColors): boolean {
  return (
    a.background === b.background &&
    a.primary === b.primary &&
    a.secondary === b.secondary &&
    a.tertiary === b.tertiary
  );
}

export default function SimpleThemeTab({
  selectedColors,
  onColorsChange,
}: SimpleThemeTabProps) {
  const accent = selectedColors.primary || "#1e3a8a";

  return (
    <div className="border-b border-gray-200 px-6 py-5">
      <h2 className="text-sm font-semibold text-gray-900">Theme</h2>
      <p className="mt-1 text-xs text-gray-500">
        Accent color for banners, buttons, and highlights.
      </p>

      <div className="mt-4 flex items-center gap-3">
        <label className="flex cursor-pointer items-center gap-3">
          <input
            type="color"
            value={accent}
            onChange={(e) => onColorsChange(accentToCardColors(e.target.value))}
            className="h-11 w-11 cursor-pointer rounded-lg border border-gray-200 bg-white p-1 shadow-sm"
            title="Accent color"
          />
          <div>
            <span className="text-[10px] font-semibold uppercase tracking-wider text-gray-400">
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
              className="mt-0.5 block w-28 rounded-md border border-gray-200 px-2 py-1 font-mono text-xs text-gray-800"
              placeholder="#1e3a8a"
            />
          </div>
        </label>
      </div>

      <div className="mt-4">
        <p className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-gray-400">
          Presets
        </p>
        <div className="flex flex-wrap gap-2">
          {COLOR_PALETTES.map((palette) => {
            const colors: CardColors = {
              background: palette.background,
              primary: palette.primary,
              secondary: palette.secondary,
              tertiary: palette.tertiary,
            };
            const isActive = paletteMatches(selectedColors, colors);
            return (
              <button
                key={palette.id}
                type="button"
                title={palette.name}
                onClick={() => onColorsChange(colors)}
                className={`flex h-9 w-9 overflow-hidden rounded-lg border-2 transition-all ${
                  isActive
                    ? "border-primary ring-2 ring-primary/20"
                    : "border-gray-200 hover:border-gray-300"
                }`}
              >
                <span
                  className="h-full w-1/2"
                  style={{ backgroundColor: palette.primary }}
                />
                <span
                  className="h-full w-1/2"
                  style={{ backgroundColor: palette.secondary }}
                />
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
