import { useState, type ReactNode } from "react";
import { ChevronDown, CircleOff, Frame, Info, Palette, QrCode, ScanEye, Upload } from "lucide-react";
import { BannerFrameThumb } from "@/components/individual-qr/BannerFrame";
import { BubbleFrameThumb } from "@/components/individual-qr/BubbleFrame";
import { CardFrameThumb } from "@/components/individual-qr/CardFrame";
import { MugFrameThumb } from "@/components/individual-qr/MugFrame";
import { EnvelopeFrameThumb } from "@/components/individual-qr/EnvelopeFrame";
import StyledQrCode from "@/components/qr/StyledQrCode";
import {
  QR_CORNER_DOT_STYLES,
  QR_CORNER_SQUARE_STYLES,
  QR_CORRECTION_LEVELS,
  QR_LOGO_PRESETS,
  type QrCornerStyle,
  type QrCorrectionLevel,
} from "@/lib/qr-design-config";
import {
  QR_FRAMES,
  QR_PATTERNS,
  QR_TEMPLATES,
  applyPattern,
  applyTemplate,
  toQrDesign,
  type IndividualQrDesign,
  type QrFrame,
  type QrPattern,
} from "@/lib/individualQr";
import { frameSpec, frameSvgDocument } from "@/lib/qrFrameArt";
import { cn } from "@/lib/utils";

function DesignCard({
  title,
  hint,
  icon,
  children,
}: {
  title: string;
  hint: string;
  icon: ReactNode;
  children: ReactNode;
}) {
  return (
    <details open className="rounded-xl border border-gray-200 bg-white">
      <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-4">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-blue-50 text-blue-600">{icon}</span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-gray-900">{title}</span>
          <span className="mt-0.5 block text-xs text-gray-500">{hint}</span>
        </span>
        <ChevronDown className="h-4 w-4 text-gray-400" />
      </summary>
      <div className="space-y-4 border-t border-gray-100 px-4 py-4">{children}</div>
    </details>
  );
}

function ColorRow({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="rounded-xl bg-gray-50 p-3">
      <p className="text-sm font-medium text-gray-800">{label}</p>
      <div className="mt-3 flex h-10 items-center gap-2 rounded-lg border border-gray-200 bg-white px-3">
        <input
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className="w-full bg-transparent font-mono text-sm outline-none"
        />
        <input
          type="color"
          value={/^#[0-9a-fA-F]{6}$/.test(value) ? value : "#000000"}
          onChange={(event) => onChange(event.target.value)}
          className="h-6 w-8 cursor-pointer border-0 bg-transparent p-0"
          aria-label={label}
        />
      </div>
    </div>
  );
}

function PatternMark({ id }: { id: QrPattern }) {
  const rounded = id === "circles" || id === "smooth" || id === "rounded";
  return (
    <span className="grid grid-cols-5 gap-[2px]">
      {Array.from({ length: 25 }).map((_, index) => (
        <span
          key={index}
          className={cn("h-1.5 w-1.5 bg-gray-700", rounded ? "rounded-full" : "rounded-[1px]", id === "thin" && index % 2 ? "opacity-40" : "")}
        />
      ))}
    </span>
  );
}

function CornerMark({ id, filled }: { id: string; filled?: boolean }) {
  const round = id === "dot" || id === "dots" ? "999px" : id.includes("rounded") ? "6px" : "2px";
  return (
    <span
      className="block h-5 w-5 border-2 border-gray-700"
      style={{ borderRadius: round, background: filled ? "#374151" : "transparent" }}
    />
  );
}

export function IndividualQrDesignPanel({
  design,
  previewValue,
  onChange,
}: {
  design: IndividualQrDesign;
  previewValue: string;
  onChange: (design: IndividualQrDesign) => void;
}) {
  const [mode, setMode] = useState<"design" | "templates">("design");

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={() => setMode("design")}
          className={cn("rounded-lg px-3 py-1.5 text-sm font-medium", mode === "design" ? "bg-blue-50 text-blue-700" : "text-gray-500")}
        >
          Personalized design
        </button>
        <button
          type="button"
          onClick={() => setMode("templates")}
          className={cn("rounded-lg px-3 py-1.5 text-sm font-medium", mode === "templates" ? "bg-blue-50 text-blue-700" : "text-gray-500")}
        >
          Templates
        </button>
      </div>

      {mode === "templates" ? (
        <div className="grid grid-cols-3 gap-3">
          {QR_TEMPLATES.map((template) => (
            <button
              key={template.id}
              type="button"
              onClick={() => onChange(applyTemplate(design, template.id))}
              className={cn(
                "flex flex-col items-center gap-2 rounded-xl border bg-white p-3",
                design.templateId === template.id ? "border-blue-500" : "border-gray-200",
              )}
            >
              <span className="grid grid-cols-3 gap-0.5 rounded-md p-2" style={{ background: template.backgroundColor }}>
                {Array.from({ length: 9 }).map((_, index) => (
                  <span key={index} className="h-2 w-2 rounded-[1px]" style={{ background: template.dotColor }} />
                ))}
              </span>
              <span className="text-xs text-gray-600">{template.label}</span>
            </button>
          ))}
        </div>
      ) : (
        <>
          <DesignCard title="Frame" hint="Define the QR code outline by choosing from preset frames." icon={<Frame className="h-4 w-4" />}>
            <div className="grid grid-cols-4 gap-2 sm:grid-cols-5">
              {QR_FRAMES.map((frame) => {
                const selected = design.frame === frame.id;
                return (
                  <button
                    key={frame.id}
                    type="button"
                    title={frame.label}
                    onClick={() => onChange({ ...design, frame: frame.id })}
                    className={cn(
                      "flex h-[88px] items-center justify-center overflow-hidden rounded-lg border bg-gray-50 p-1",
                      selected ? "border-blue-500 bg-blue-50 ring-2 ring-blue-100" : "border-gray-200",
                    )}
                  >
                    <FrameThumb id={frame.id} />
                  </button>
                );
              })}
            </div>
            {design.frame !== "none" ? (
              <div className="grid gap-3 rounded-xl bg-gray-50 p-3 sm:grid-cols-2">
                <label className="space-y-1 text-xs text-gray-500">
                  Text
                  <input
                    value={design.frameText}
                    onChange={(event) => onChange({ ...design, frameText: event.target.value })}
                    className="h-9 w-full rounded-lg border border-gray-200 bg-white px-3 text-sm text-gray-900"
                  />
                </label>
                <label className="space-y-1 text-xs text-gray-500">
                  Text color
                  <span className="flex h-9 items-center gap-2 rounded-lg border border-gray-200 bg-white px-3">
                    <input
                      value={design.frameTextColor}
                      placeholder="Auto"
                      onChange={(event) => onChange({ ...design, frameTextColor: event.target.value })}
                      className="w-full bg-transparent font-mono text-sm text-gray-900 outline-none"
                    />
                    <input
                      type="color"
                      value={/^#[0-9a-fA-F]{6}$/.test(design.frameTextColor) ? design.frameTextColor : "#111827"}
                      onChange={(event) => onChange({ ...design, frameTextColor: event.target.value })}
                      className="h-6 w-8 cursor-pointer border-0 bg-transparent p-0"
                      aria-label="Text color"
                    />
                  </span>
                </label>
              </div>
            ) : null}
          </DesignCard>

          <DesignCard
            title="QR code style"
            hint="Customize the pattern, border, and background."
            icon={<QrCode className="h-4 w-4" />}
          >
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
              {QR_PATTERNS.map((pattern) => (
                <button
                  key={pattern.id}
                  type="button"
                  title={pattern.label}
                  onClick={() => onChange(applyPattern(design, pattern.id))}
                  className={cn(
                    "flex h-16 items-center justify-center rounded-lg border bg-white",
                    design.pattern === pattern.id ? "border-blue-500 bg-blue-50" : "border-gray-200",
                  )}
                >
                  <PatternMark id={pattern.id} />
                </button>
              ))}
            </div>
            <p className="flex gap-2 rounded-lg border border-gray-200 px-3 py-2 text-xs text-gray-500">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              Use a light background and a dark pattern so the code stays easy to scan.
            </p>
            <ColorRow label="Border colour" value={design.cornerColor} onChange={(cornerColor) => onChange({ ...design, cornerColor })} />
            <ColorRow
              label="Background colour"
              value={design.backgroundColor}
              onChange={(backgroundColor) => onChange({ ...design, backgroundColor, backgroundTransparent: false })}
            />
            <label className="flex items-center gap-2 text-sm text-gray-700">
              <input
                type="checkbox"
                checked={design.backgroundTransparent}
                onChange={(event) => onChange({ ...design, backgroundTransparent: event.target.checked })}
              />
              Transparent background
            </label>
            <ColorRow label="Pattern colour" value={design.dotColor} onChange={(dotColor) => onChange({ ...design, dotColor })} />
            <button
              type="button"
              className="inline-flex items-center gap-1.5 text-sm font-medium text-blue-600"
              onClick={() =>
                onChange({
                  ...design,
                  dotColor: design.backgroundTransparent ? "#ffffff" : design.backgroundColor,
                  cornerColor: design.backgroundTransparent ? "#ffffff" : design.backgroundColor,
                  backgroundColor: design.dotColor,
                  backgroundTransparent: false,
                })
              }
            >
              Invert
            </button>
          </DesignCard>

          <DesignCard title="Corners" hint="Change the shape of the three corner markers." icon={<Palette className="h-4 w-4" />}>
            <div>
              <p className="mb-2 text-sm text-gray-700">Border style</p>
              <div className="flex flex-wrap gap-2">
                {QR_CORNER_SQUARE_STYLES.map((style) => (
                  <button
                    key={style.id}
                    type="button"
                    title={style.label}
                    onClick={() => onChange({ ...design, cornerSquareStyle: style.id as QrCornerStyle })}
                    className={cn(
                      "grid h-10 w-10 place-items-center rounded-lg border bg-white",
                      design.cornerSquareStyle === style.id ? "border-blue-500 bg-blue-50" : "border-gray-200",
                    )}
                  >
                    <CornerMark id={style.id} />
                  </button>
                ))}
              </div>
            </div>
            <div>
              <p className="mb-2 text-sm text-gray-700">Center style</p>
              <div className="flex flex-wrap gap-2">
                {QR_CORNER_DOT_STYLES.map((style) => (
                  <button
                    key={style.id}
                    type="button"
                    title={style.label}
                    onClick={() => onChange({ ...design, cornerDotStyle: style.id as QrCornerStyle })}
                    className={cn(
                      "grid h-10 w-10 place-items-center rounded-lg border bg-white",
                      design.cornerDotStyle === style.id ? "border-blue-500 bg-blue-50" : "border-gray-200",
                    )}
                  >
                    <CornerMark id={style.id} filled />
                  </button>
                ))}
              </div>
            </div>
          </DesignCard>

          <DesignCard
            title="Correction level"
            hint="A higher level stays readable if the code is damaged."
            icon={<ScanEye className="h-4 w-4" />}
          >
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {QR_CORRECTION_LEVELS.map((level) => (
                <button
                  key={level.id}
                  type="button"
                  onClick={() => onChange({ ...design, correctionLevel: level.id as QrCorrectionLevel })}
                  className={cn(
                    "rounded-xl border bg-white p-2 text-left",
                    design.correctionLevel === level.id ? "border-blue-500" : "border-gray-200",
                  )}
                >
                  <StyledQrCode
                    value={previewValue}
                    design={toQrDesign({ ...design, correctionLevel: level.id })}
                    size={88}
                    margin={2}
                  />
                  <span className="mt-2 flex items-center justify-between text-[11px]">
                    <span className="font-medium text-blue-600">{level.label}</span>
                    <span className="rounded bg-blue-50 px-1.5 py-0.5 text-blue-700">{level.percent}</span>
                  </span>
                </button>
              ))}
            </div>
          </DesignCard>

          <DesignCard title="Add logo" hint="Place a logo in the center of the code." icon={<Upload className="h-4 w-4" />}>
            <div className="flex flex-wrap gap-2">
              <label className="grid h-12 w-12 cursor-pointer place-items-center rounded-lg border border-dashed border-gray-300 text-[10px] text-gray-500">
                Upload
                <input
                  type="file"
                  accept="image/png,image/jpeg"
                  className="hidden"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (!file) return;
                    const reader = new FileReader();
                    reader.onload = () => onChange({ ...design, logoDataUrl: String(reader.result), logoPreset: "custom" });
                    reader.readAsDataURL(file);
                    event.target.value = "";
                  }}
                />
              </label>
              {QR_LOGO_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  title={preset.label}
                  onClick={() => onChange({ ...design, logoPreset: preset.id, logoDataUrl: null })}
                  className={cn(
                    "grid h-12 w-12 place-items-center rounded-lg border bg-white",
                    design.logoPreset === preset.id && !design.logoDataUrl ? "border-blue-500" : "border-gray-200",
                  )}
                >
                  {preset.image ? <img src={preset.image} alt="" className="h-8 w-8 rounded-md object-cover" /> : <span className="text-[10px] text-gray-400">None</span>}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-4">
              <label className="space-y-1 text-[11px] text-gray-500">
                Logo size
                <input
                  type="range"
                  min={16}
                  max={40}
                  value={Math.round(design.logoSize * 100)}
                  onChange={(event) => onChange({ ...design, logoSize: Number(event.target.value) / 100 })}
                  className="w-full accent-gray-900"
                />
              </label>
              <label className="space-y-1 text-[11px] text-gray-500">
                Logo margin
                <input
                  type="range"
                  min={0}
                  max={20}
                  value={design.logoMargin}
                  onChange={(event) => onChange({ ...design, logoMargin: Number(event.target.value) })}
                  className="w-full accent-gray-900"
                />
              </label>
            </div>
          </DesignCard>

          <DesignCard title="Advanced" hint="Scan location and the quiet zone around the code." icon={<Info className="h-4 w-4" />}>
            <div className="flex items-center justify-between text-sm text-gray-700">
              Track GPS location
              <button
                type="button"
                role="switch"
                aria-checked={design.trackGps}
                onClick={() => onChange({ ...design, trackGps: !design.trackGps })}
                className={cn("relative h-5 w-9 rounded-full", design.trackGps ? "bg-gray-900" : "bg-gray-200")}
              >
                <span className={cn("absolute top-0.5 h-4 w-4 rounded-full bg-white", design.trackGps ? "left-4" : "left-0.5")} />
              </button>
            </div>
            <label className="block space-y-1 text-[11px] text-gray-500">
              Outer margin
              <input
                type="range"
                min={0}
                max={32}
                value={design.outerMargin}
                onChange={(event) => onChange({ ...design, outerMargin: Number(event.target.value) })}
                className="w-full accent-gray-900"
              />
            </label>
          </DesignCard>
        </>
      )}
    </div>
  );
}

function FrameThumb({ id }: { id: QrFrame }) {
  if (id === "envelope") return <EnvelopeFrameThumb />;
  if (id === "banner") return <BannerFrameThumb />;
  if (id === "card") return <CardFrameThumb />;
  if (id === "mug") return <MugFrameThumb />;
  if (id === "bubble") return <BubbleFrameThumb />;
  if (id === "none") {
    return (
      <span className="grid h-full w-full place-items-center text-gray-300">
        <CircleOff className="h-6 w-6" />
      </span>
    );
  }
  const spec = frameSpec(id);
  if (!spec) return null;
  const svg = frameSvgDocument(id, "Scan me!", "", spec.w, spec.h);
  return <span className="block h-full w-full [&_svg]:h-full [&_svg]:w-full" dangerouslySetInnerHTML={{ __html: svg }} />;
}
