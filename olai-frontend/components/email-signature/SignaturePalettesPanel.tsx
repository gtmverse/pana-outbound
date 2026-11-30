import { RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  SIGNATURE_COLOR_FIELDS,
  SIGNATURE_PALETTES,
  withSignatureColor,
  type SignatureColorKey,
  type SignaturePaletteTokens,
} from "@/lib/signaturePalettes";
import { cn } from "@/lib/utils";

interface SignaturePalettesPanelProps {
  paletteId: string;
  colors: SignaturePaletteTokens;
  custom: boolean;
  onSelect: (id: string) => void;
  onColorsChange: (colors: SignaturePaletteTokens) => void;
}

function pickerHex(value: string) {
  return /^#[0-9a-fA-F]{6}$/.test(value) ? value : "#111111";
}

export function SignaturePalettesPanel({
  paletteId,
  colors,
  custom,
  onSelect,
  onColorsChange,
}: SignaturePalettesPanelProps) {
  function changeColor(key: SignatureColorKey, value: string) {
    onColorsChange(withSignatureColor(colors, key, value));
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-base font-semibold tracking-tight text-gray-900">Colors</h2>
        {custom ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-8 gap-1.5 px-2 text-xs text-gray-600"
            onClick={() => onSelect(paletteId)}
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset
          </Button>
        ) : null}
      </div>

      <div className="grid grid-cols-1 gap-2">
        {SIGNATURE_COLOR_FIELDS.map((field) => (
          <label
            key={field.key}
            className="flex cursor-pointer items-center gap-3 rounded-xl border border-gray-200 bg-white px-3 py-2.5 hover:border-gray-300"
          >
            <span
              className="relative h-9 w-9 shrink-0 overflow-hidden rounded-lg border border-black/10"
              style={{ backgroundColor: colors[field.key] }}
            >
              <input
                type="color"
                aria-label={field.label}
                value={pickerHex(colors[field.key])}
                onChange={(event) => changeColor(field.key, event.target.value)}
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
              />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium text-gray-900">{field.label}</span>
              <span className="block font-mono text-[11px] lowercase text-gray-500">
                {colors[field.key]}
              </span>
            </span>
          </label>
        ))}
      </div>

      <div className="space-y-3">
        <p className="text-xs font-medium text-gray-500">Palettes</p>
        <div className="grid grid-cols-2 gap-2 pb-2">
          {SIGNATURE_PALETTES.map((row) => {
            const selected = !custom && paletteId === row.id;
            return (
              <button
                key={row.id}
                type="button"
                onClick={() => onSelect(row.id)}
                className={cn(
                  "rounded-xl border bg-white p-2.5 text-left transition-colors",
                  selected
                    ? "border-gray-900 ring-1 ring-gray-900/10"
                    : "border-gray-200 hover:border-gray-300",
                )}
              >
                <p className="mb-2 truncate text-xs font-semibold text-gray-900">{row.name}</p>
                <div className="flex h-8 overflow-hidden rounded-md border border-black/5">
                  {row.swatches.map((color, index) => (
                    <span
                      key={`${row.id}-${index}`}
                      className="min-w-0 flex-1"
                      style={{ backgroundColor: color }}
                    />
                  ))}
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
