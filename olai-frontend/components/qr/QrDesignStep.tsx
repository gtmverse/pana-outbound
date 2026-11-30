// @ts-nocheck
import { useCallback, useRef, useState } from "react";
import {
  ChevronDown,
  ImagePlus,
  Palette,
  QrCode,
  ScanLine,
  Shapes,
} from "lucide-react";
import { HexColorPicker } from "react-colorful";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import StyledQrCode from "@/components/qr/StyledQrCode";
import {
  DEFAULT_QR_DESIGN,
  QR_CORNER_DOT_STYLES,
  QR_CORNER_SQUARE_STYLES,
  QR_CORRECTION_LEVELS,
  QR_DOT_STYLES,
  QR_LOGO_PRESETS,
  type QrDesignConfig,
} from "@/lib/qr-design-config";
import { cn } from "@/lib/utils";

const MAX_LOGO_BYTES = 2 * 1024 * 1024;

type QrDesignStepProps = {
  previewUrl: string;
  design: QrDesignConfig;
  onChange: (design: QrDesignConfig) => void;
  /** split = modal editor; stack = narrow card-editor sidebar */
  layout?: "split" | "stack";
  /** Stacked layout draws a small preview above the controls. */
  showPreview?: boolean;
};

function StyleGrid<T extends string>({
  options,
  value,
  onChange,
  compact,
}: {
  options: { id: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  compact?: boolean;
}) {
  return (
    <div
      className={cn(
        "grid gap-2.5",
        compact ? "grid-cols-3" : "grid-cols-5 sm:grid-cols-6 gap-2",
      )}
    >
      {options.map((opt) => (
        <button
          key={opt.id}
          type="button"
          title={opt.label}
          onClick={() => onChange(opt.id)}
          className={cn(
            "flex h-11 min-w-0 items-center justify-center rounded-lg border bg-white text-[10px] font-medium text-gray-600 transition-colors",
            value === opt.id
              ? "border-gray-900 ring-2 ring-gray-900/10"
              : "border-gray-200 hover:border-gray-300",
          )}
        >
          <span className="font-mono uppercase">{opt.id.slice(0, 3)}</span>
        </button>
      ))}
    </div>
  );
}

function ColorField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <Label className="text-xs text-gray-600">{label}</Label>
      <div className="mt-1 flex items-center gap-2">
        <button
          type="button"
          className="h-9 w-9 shrink-0 rounded-md border border-gray-200"
          style={{ background: value }}
          onClick={() => setOpen((v) => !v)}
          aria-label={`Pick ${label}`}
        />
        <Input
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="h-9 font-mono text-xs"
        />
      </div>
      {open ? (
        <div className="mt-2 rounded-lg border border-gray-200 p-2">
          <HexColorPicker color={value} onChange={onChange} />
        </div>
      ) : null}
    </div>
  );
}

function DesignSection({
  title,
  description,
  icon: Icon,
  defaultOpen = true,
  children,
}: {
  title: string;
  description: string;
  icon: typeof QrCode;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  return (
    <Collapsible defaultOpen={defaultOpen} className="overflow-visible rounded-xl border border-gray-200 bg-white">
      <CollapsibleTrigger className="flex w-full items-center gap-3 px-4 py-3 text-left">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
          <Icon className="h-4 w-4" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-gray-900">{title}</p>
          <p className="text-xs leading-4 text-gray-500">{description}</p>
        </div>
        <ChevronDown className="h-4 w-4 shrink-0 text-gray-400 transition-transform [[data-state=open]_&]:rotate-180" />
      </CollapsibleTrigger>
      <CollapsibleContent className="overflow-visible border-t border-gray-100 px-4 py-4">
        {children}
      </CollapsibleContent>
    </Collapsible>
  );
}

export default function QrDesignStep({
  previewUrl,
  design,
  onChange,
  layout = "split",
  showPreview = true,
}: QrDesignStepProps) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [logoError, setLogoError] = useState("");

  const patch = useCallback(
    (partial: Partial<QrDesignConfig>) => {
      onChange({ ...design, ...partial });
    },
    [design, onChange],
  );

  const onLogoUpload = (file: File | null) => {
    setLogoError("");
    if (!file) return;
    if (!/\.(jpe?g|png)$/i.test(file.name)) {
      setLogoError("Use JPG or PNG.");
      return;
    }
    if (file.size > MAX_LOGO_BYTES) {
      setLogoError("Logo must be 2MB or less.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      patch({ logoDataUrl: String(reader.result), logoPreset: "custom" });
    };
    reader.readAsDataURL(file);
  };

  const invertColors = () => {
    patch({
      dotColor: design.backgroundColor,
      cornerColor: design.backgroundColor,
      backgroundColor: design.dotColor,
      backgroundTransparent: false,
    });
  };

  const stacked = layout === "stack";

  return (
    <div
      className={cn(
        stacked
          ? "flex flex-col gap-4"
          : "grid gap-5 lg:grid-cols-[minmax(0,1fr)_220px]",
      )}
    >
      {stacked && showPreview ? (
        <LivePreview value={previewUrl} design={design} size={168} />
      ) : null}
      <div
        className={cn(
          stacked ? "space-y-4" : "max-h-[58vh] space-y-3 overflow-y-auto pr-1",
        )}
      >
        <DesignSection
          title="QR code style"
          description="Choose the dot pattern for your QR code."
          icon={QrCode}
        >
          <StyleGrid
            compact={stacked}
            options={QR_DOT_STYLES}
            value={design.dotStyle}
            onChange={(dotStyle) => patch({ dotStyle })}
          />
          <div className={cn("mt-4 grid gap-3", !stacked && "sm:grid-cols-2")}>
            <ColorField
              label="Pattern colour"
              value={design.dotColor}
              onChange={(dotColor) => patch({ dotColor })}
            />
            <ColorField
              label="Background colour"
              value={design.backgroundColor}
              onChange={(backgroundColor) => patch({ backgroundColor, backgroundTransparent: false })}
            />
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-sm text-gray-700">
              <Checkbox
                checked={design.backgroundTransparent}
                onCheckedChange={(checked) =>
                  patch({ backgroundTransparent: Boolean(checked) })
                }
              />
              Transparent background
            </label>
            <Button type="button" variant="outline" size="sm" onClick={invertColors}>
              Invert colours
            </Button>
          </div>
          <p className="mt-3 rounded-lg bg-gray-50 px-3 py-2 text-xs text-gray-500">
            Use high contrast colours for reliable scanning.
          </p>
        </DesignSection>

        <DesignSection
          title="Corners"
          description="Shape and colour of the corner markers."
          icon={Shapes}
        >
          <div className="space-y-4">
            <div>
              <Label className="text-xs text-gray-600">Border style</Label>
              <div className="mt-2">
                <StyleGrid
                  compact={stacked}
                  options={QR_CORNER_SQUARE_STYLES}
                  value={design.cornerSquareStyle}
                  onChange={(cornerSquareStyle) => patch({ cornerSquareStyle })}
                />
              </div>
            </div>
            <div>
              <Label className="text-xs text-gray-600">Center style</Label>
              <div className="mt-2">
                <StyleGrid
                  compact={stacked}
                  options={QR_CORNER_DOT_STYLES}
                  value={design.cornerDotStyle}
                  onChange={(cornerDotStyle) => patch({ cornerDotStyle })}
                />
              </div>
            </div>
            <ColorField
              label="Corner colour"
              value={design.cornerColor}
              onChange={(cornerColor) => patch({ cornerColor })}
            />
          </div>
        </DesignSection>

        <DesignSection
          title="Correction level"
          description="Higher levels improve readability with logos or damage."
          icon={ScanLine}
        >
          <div
            className={cn(
              "grid gap-2.5",
              stacked ? "grid-cols-2" : "grid-cols-2 sm:grid-cols-4 gap-2",
            )}
          >
            {QR_CORRECTION_LEVELS.map((level) => (
              <button
                key={level.id}
                type="button"
                onClick={() => patch({ correctionLevel: level.id })}
                className={cn(
                  "min-w-0 rounded-xl border px-3 py-3 text-left transition-colors",
                  design.correctionLevel === level.id
                    ? "border-indigo-500 bg-indigo-50"
                    : "border-gray-200 bg-white hover:border-gray-300",
                )}
              >
                <p className="text-sm font-semibold leading-5 text-gray-900">
                  {level.label}
                </p>
                <p className="mt-0.5 text-xs text-gray-500">{level.percent}</p>
                <p className="mt-1 text-[11px] leading-4 text-gray-400">
                  {level.description}
                </p>
              </button>
            ))}
          </div>
        </DesignSection>

        <DesignSection
          title="Add logo"
          description="Place a logo in the centre of your QR code."
          icon={ImagePlus}
        >
          <div
            className={cn(
              "grid gap-2.5",
              stacked ? "grid-cols-3" : "grid-cols-4 sm:grid-cols-6 gap-2",
            )}
          >
            {QR_LOGO_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                title={preset.label}
                onClick={() =>
                  patch({
                    logoPreset: preset.id,
                    logoDataUrl: null,
                  })
                }
                className={cn(
                  "flex min-w-0 flex-col items-center gap-1.5 rounded-lg border px-1.5 py-2.5 text-[10px] font-medium text-gray-600",
                  design.logoPreset === preset.id && !design.logoDataUrl
                    ? "border-gray-900 ring-2 ring-gray-900/10"
                    : "border-gray-200 hover:border-gray-300",
                )}
              >
                {preset.image ? (
                  <img src={preset.image} alt="" className="h-8 w-8 rounded-full object-cover" />
                ) : (
                  <div className="flex h-8 w-8 items-center justify-center rounded-full bg-gray-100 text-gray-400">
                    —
                  </div>
                )}
                <span className="w-full truncate text-center">{preset.label}</span>
              </button>
            ))}
          </div>

          <input
            ref={fileRef}
            type="file"
            accept="image/jpeg,image/png,image/jpg"
            className="hidden"
            onChange={(e) => onLogoUpload(e.target.files?.[0] ?? null)}
          />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="mt-4 flex w-full flex-col items-center justify-center rounded-xl border border-dashed border-gray-300 bg-gray-50 px-4 py-6 text-center transition-colors hover:border-gray-400 hover:bg-gray-100"
          >
            <Palette className="mb-2 h-5 w-5 text-gray-400" />
            <p className="text-sm font-medium text-gray-700">Upload your logo</p>
            <p className="mt-1 text-xs text-gray-500">JPG or PNG · 2MB max</p>
          </button>
          {design.logoDataUrl ? (
            <div className="mt-3 flex items-center gap-3 rounded-lg border border-gray-200 p-3">
              <img src={design.logoDataUrl} alt="" className="h-10 w-10 rounded-md object-cover" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-gray-900">Custom logo</p>
                <button
                  type="button"
                  className="text-xs text-red-600 hover:underline"
                  onClick={() => patch({ logoDataUrl: null, logoPreset: "none" })}
                >
                  Remove
                </button>
              </div>
            </div>
          ) : null}
          {logoError ? <p className="mt-2 text-xs text-red-600">{logoError}</p> : null}
        </DesignSection>
      </div>

      {stacked ? null : (
        <div className="lg:sticky lg:top-0 lg:self-start">
          <LivePreview value={previewUrl} design={design} size={180} />
        </div>
      )}
    </div>
  );
}

function LivePreview({
  value,
  design,
  size,
}: {
  value: string;
  design: QrDesignConfig;
  size: number;
}) {
  return (
    <div className="rounded-xl border border-gray-200 bg-gray-50 p-4">
      <p className="mb-3 text-center text-xs font-medium uppercase tracking-wide text-gray-500">
        Live preview
      </p>
      <div className="flex justify-center">
        <StyledQrCode value={value} design={design} size={size} />
      </div>
    </div>
  );
}
