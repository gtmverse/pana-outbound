import { RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SignatureBannerArt } from "@/components/email-signature/SignatureBannerArt";
import {
  SIGNATURE_BANNERS,
  signatureBannerById,
  signatureBannerPaint,
  type SignatureBannerColors,
  type SignatureBannerCopy,
  type SignatureBannerField,
} from "@/lib/signatureBanners";
import { cn } from "@/lib/utils";

interface SignatureBannersPanelProps {
  bannerId: string | null;
  colors: SignatureBannerColors | null;
  onSelect: (id: string | null) => void;
  onColors: (colors: SignatureBannerColors) => void;
}

function pickerHex(value: string) {
  return /^#[0-9a-fA-F]{6}$/.test(value) ? value : "#111111";
}

export function SignatureBannersPanel({
  bannerId,
  colors,
  onSelect,
  onColors,
}: SignatureBannersPanelProps) {
  const banner = signatureBannerById(bannerId);
  const paint = banner ? signatureBannerPaint(banner, colors) : null;
  const custom = Boolean(
    banner &&
      paint &&
      (paint.background.toLowerCase() !== banner.background.toLowerCase() ||
        paint.accent.toLowerCase() !== banner.accent.toLowerCase()),
  );

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-base font-semibold tracking-tight text-gray-900">Banners</h2>
        {custom && banner ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-8 gap-1.5 px-2 text-xs text-gray-600"
            onClick={() => onColors({ background: banner.background, accent: banner.accent })}
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset
          </Button>
        ) : null}
      </div>

      {paint ? (
        <div className="grid grid-cols-1 gap-2">
          {(
            [
              { key: "background" as const, label: "Background" },
              { key: "accent" as const, label: "Color" },
            ] as const
          ).map((field) => (
            <label
              key={field.key}
              className="flex cursor-pointer items-center gap-3 rounded-xl border border-gray-200 bg-white px-3 py-2.5 hover:border-gray-300"
            >
              <span
                className="relative h-9 w-9 shrink-0 overflow-hidden rounded-lg border border-black/10"
                style={{ backgroundColor: paint[field.key] }}
              >
                <input
                  type="color"
                  aria-label={field.label}
                  value={pickerHex(paint[field.key])}
                  onChange={(event) =>
                    onColors({
                      background: paint.background,
                      accent: paint.accent,
                      [field.key]: event.target.value,
                    })
                  }
                  className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium text-gray-900">{field.label}</span>
                <span className="block font-mono text-[11px] lowercase text-gray-500">
                  {paint[field.key]}
                </span>
              </span>
            </label>
          ))}
        </div>
      ) : null}

      <div className="space-y-3">
        <button
          type="button"
          onClick={() => onSelect(null)}
          className={cn(
            "w-full rounded-xl border bg-white px-3 py-3 text-left text-sm text-gray-600",
            bannerId == null
              ? "border-gray-900 ring-1 ring-gray-900/10"
              : "border-gray-200 hover:border-gray-300",
          )}
        >
          No banner
        </button>
        {SIGNATURE_BANNERS.map((row) => {
          const selected = bannerId === row.id;
          const scale = 0.58;
          return (
            <button
              key={row.id}
              type="button"
              onClick={() => onSelect(row.id)}
              className={cn(
                "w-full overflow-hidden rounded-xl border bg-white p-3 text-left",
                selected
                  ? "border-gray-900 ring-1 ring-gray-900/10"
                  : "border-gray-200 hover:border-gray-300",
              )}
            >
              <div className="overflow-hidden" style={{ height: row.height * scale }}>
                <div
                  style={{
                    width: 560,
                    transform: `scale(${scale})`,
                    transformOrigin: "top left",
                  }}
                >
                  <SignatureBannerArt banner={row} interactive={false} />
                </div>
              </div>
              <p className="mt-2 text-xs font-medium text-gray-700">{row.name}</p>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function SignatureBannerFields({
  bannerId,
  copy,
  link,
  onCopy,
  onLink,
}: {
  bannerId: string | null;
  copy: SignatureBannerCopy;
  link: string;
  onCopy: (key: SignatureBannerField, value: string) => void;
  onLink: (value: string) => void;
}) {
  const banner = signatureBannerById(bannerId);
  if (!banner) {
    return <p className="text-sm text-gray-500">Pick a banner to edit its text and link.</p>;
  }
  return (
    <div className="space-y-3">
      {banner.fields.map((key) => (
        <div key={key} className="space-y-1.5">
          <Label className="text-sm font-medium text-gray-700">{banner.labels[key]}</Label>
          <Input
            value={copy[key]}
            onChange={(event) => onCopy(key, event.target.value)}
            className="h-10"
          />
        </div>
      ))}
      <div className="space-y-1.5">
        <Label className="text-sm font-medium text-gray-700">Link</Label>
        <Input value={link} onChange={(event) => onLink(event.target.value)} className="h-10" />
      </div>
    </div>
  );
}
