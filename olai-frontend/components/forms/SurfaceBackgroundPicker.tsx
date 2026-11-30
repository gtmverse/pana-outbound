// @ts-nocheck
import { useState, useEffect } from "react";
import { HexColorPicker, HexColorInput } from "react-colorful";
import { cn } from "@/lib/utils";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  isCssBackgroundImageValue,
  isSurfaceTransparent,
  normalizeSolidHex,
  TRANSPARENT_SURFACE,
} from "./backgroundStyle";

const GRADIENT_PRESETS: { label: string; css: string }[] = [
  {
    label: "Soft slate",
    css: "linear-gradient(180deg, #f8fafc 0%, #e2e8f0 100%)",
  },
  {
    label: "Warm peach",
    css: "linear-gradient(135deg, #ffe8d9 0%, #ffd6e0 50%, #e8ddff 100%)",
  },
  {
    label: "Cool sky",
    css: "linear-gradient(135deg, #e0f2fe 0%, #ddd6fe 100%)",
  },
  {
    label: "Deep dusk",
    css: "linear-gradient(160deg, #1e1b4b 0%, #312e81 40%, #4c1d95 100%)",
  },
];

const GRADIENT_ANGLES = [90, 120, 135, 160, 180];

interface SurfaceBackgroundPickerProps {
  label: string;
  value: string | undefined;
  onChange: (v: string) => void;
  defaultSolid?: string;
  onReset?: () => void;
}

/** Portaled popover — avoids clipping inside overflow scroll panels */
function HexPickerPopoverTrigger({
  color,
  onColorChange,
  ariaLabel,
}: {
  color: string;
  onColorChange: (c: string) => void;
  ariaLabel: string;
}) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={cn(
            "flex flex-1 min-w-0 items-center gap-2 rounded-lg border border-gray-200 bg-white px-2 py-2",
            "hover:border-gray-300 transition-colors text-left"
          )}
          aria-label={ariaLabel}
        >
          <span
            className="w-7 h-7 rounded-md shrink-0 border border-black/10 shadow-inner"
            style={{ backgroundColor: color }}
          />
          <span className="text-[11px] font-mono text-gray-600 truncate uppercase">
            {color}
          </span>
        </button>
      </PopoverTrigger>
      <PopoverContent
        className="z-[9999] w-[240px] p-3 rounded-xl border border-gray-200 bg-white shadow-xl"
        align="start"
        side="bottom"
        sideOffset={6}
        collisionPadding={16}
        onOpenAutoFocus={(e) => e.preventDefault()}
      >
        <HexColorPicker
          color={color}
          onChange={onColorChange}
          style={{ width: "100%", height: "150px" }}
        />
        <div className="mt-2.5 flex items-center gap-1.5 rounded-lg border border-gray-200 bg-gray-50 px-2.5 py-2">
          <span className="text-[12px] text-gray-400 font-mono">#</span>
          <HexColorInput
            color={color}
            onChange={onColorChange}
            prefixed={false}
            className="flex-1 text-[12px] font-mono bg-transparent focus:outline-none text-gray-700 uppercase min-w-0"
          />
        </div>
      </PopoverContent>
    </Popover>
  );
}

export function SurfaceBackgroundPicker({
  label,
  value,
  onChange,
  defaultSolid = "#e5e7eb",
  onReset,
}: SurfaceBackgroundPickerProps) {
  const trimmed = (value ?? "").trim();
  const transparentMode = isSurfaceTransparent(trimmed);
  const gradientMode = trimmed && !transparentMode
    ? isCssBackgroundImageValue(trimmed)
    : false;
  const solidDisplay = normalizeSolidHex(
    gradientMode ? defaultSolid : trimmed,
    defaultSolid
  );

  const [tab, setTab] = useState<"solid" | "gradient">(
    gradientMode ? "gradient" : "solid"
  );

  useEffect(() => {
    if (trimmed && isCssBackgroundImageValue(trimmed)) setTab("gradient");
    else setTab("solid");
  }, [trimmed]);

  const [gradientDraft, setGradientDraft] = useState(
    gradientMode ? trimmed : GRADIENT_PRESETS[0].css
  );
  useEffect(() => {
    if (gradientMode && trimmed) setGradientDraft(trimmed);
  }, [gradientMode, trimmed]);

  /* Quick gradient builder (two-stop linear) — opens real color wheels via popovers */
  const [gFrom, setGFrom] = useState("#667eea");
  const [gTo, setGTo] = useState("#764ba2");
  const [gAngle, setGAngle] = useState(135);

  const [openSolid, setOpenSolid] = useState(false);

  function applyBuiltGradient() {
    const css = `linear-gradient(${gAngle}deg, ${normalizeSolidHex(gFrom, "#667eea")} 0%, ${normalizeSolidHex(gTo, "#764ba2")} 100%)`;
    setGradientDraft(css);
    onChange(css);
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <label className="text-[12px] font-medium text-gray-600">{label}</label>
        {onReset && trimmed && (
          <button
            type="button"
            onClick={onReset}
            className="text-xs text-gray-500 hover:text-red-500 transition-colors shrink-0"
          >
            Clear
          </button>
        )}
      </div>

      <Tabs
        value={tab}
        onValueChange={(v) => {
          const next = v as "solid" | "gradient";
          setTab(next);
          if (next === "solid") {
            onChange(normalizeSolidHex(trimmed, defaultSolid));
            setOpenSolid(false);
          } else {
            const start =
              trimmed && gradientMode
                ? trimmed
                : GRADIENT_PRESETS[0].css;
            setGradientDraft(start);
            onChange(start);
          }
        }}
        className="w-full"
      >
        <TabsList className="grid w-full grid-cols-2 h-8">
          <TabsTrigger value="solid" className="text-[12px] px-2">
            Solid
          </TabsTrigger>
          <TabsTrigger value="gradient" className="text-[12px] px-2">
            Gradient
          </TabsTrigger>
        </TabsList>

        <TabsContent value="solid" className="mt-3 space-y-2">
          <button
            type="button"
            onClick={() => onChange(TRANSPARENT_SURFACE)}
            className={cn(
              "flex items-center gap-2.5 w-full h-9 px-2.5 rounded-lg border transition-all text-left text-[12px]",
              transparentMode
                ? "border-primary bg-primary/5 text-primary font-medium"
                : "border-gray-200 hover:border-gray-300 text-gray-600"
            )}
          >
            <span
              className="w-5 h-5 rounded-md flex-shrink-0 border border-gray-300"
              style={{
                background:
                  "linear-gradient(45deg, #e5e7eb 25%, transparent 25%), linear-gradient(-45deg, #e5e7eb 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #e5e7eb 75%), linear-gradient(-45deg, transparent 75%, #e5e7eb 75%)",
                backgroundSize: "6px 6px",
                backgroundPosition: "0 0, 0 3px, 3px -3px, -3px 0",
              }}
            />
            Transparent
          </button>
          <Popover open={openSolid} onOpenChange={setOpenSolid}>
            <PopoverTrigger asChild>
              <button
                type="button"
                className="flex items-center gap-2.5 w-full h-9 px-2.5 rounded-lg border border-gray-200 hover:border-gray-300 bg-white transition-all text-left"
              >
                <span
                  className="w-5 h-5 rounded-md flex-shrink-0 border border-black/10 shadow-sm"
                  style={{ backgroundColor: solidDisplay }}
                />
                <span className="text-[12px] font-mono text-gray-700 flex-1 truncate">
                  {solidDisplay.toUpperCase()}
                </span>
                <svg
                  className="w-4 h-4 text-gray-400 shrink-0"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  aria-hidden
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M19 9l-7 7-7-7"
                  />
                </svg>
              </button>
            </PopoverTrigger>
            <PopoverContent
              className="z-[9999] w-[240px] p-3 rounded-xl border border-gray-200 bg-white shadow-xl"
              align="start"
              side="bottom"
              sideOffset={6}
              collisionPadding={16}
              onOpenAutoFocus={(e) => e.preventDefault()}
            >
              <HexColorPicker
                color={solidDisplay}
                onChange={(c) =>
                  onChange(normalizeSolidHex(c, defaultSolid))
                }
                style={{ width: "100%", height: "160px" }}
              />
              <div className="mt-2.5 flex items-center gap-1.5 rounded-lg border border-gray-200 bg-gray-50 px-2.5 py-2">
                <span className="text-[12px] text-gray-400 font-mono">#</span>
                <HexColorInput
                  color={solidDisplay}
                  onChange={(c) =>
                    onChange(normalizeSolidHex(c, defaultSolid))
                  }
                  prefixed={false}
                  className="flex-1 text-[12px] font-mono bg-transparent focus:outline-none text-gray-700 uppercase min-w-0"
                />
              </div>
            </PopoverContent>
          </Popover>
          <button
            type="button"
            className={cn(
              "text-xs text-gray-500 hover:text-gray-800 underline-offset-2 hover:underline"
            )}
            onClick={() => onChange(normalizeSolidHex(defaultSolid, defaultSolid))}
          >
            Reset to default color
          </button>
        </TabsContent>

        <TabsContent value="gradient" className="mt-3 space-y-3">
          <p className="text-[11px] text-gray-500 leading-snug">
            Tap the color rows to open the picker; adjust angle, then Apply. You can still edit the CSS string below if needed.
          </p>

          <div className="rounded-xl border border-gray-100 bg-gray-50/90 p-3 space-y-2">
            <p className="text-[11px] font-medium text-gray-600">Pick colors</p>
            <div className="flex flex-col sm:flex-row gap-2">
              <HexPickerPopoverTrigger
                color={normalizeSolidHex(gFrom, "#667eea")}
                onColorChange={(c) => setGFrom(normalizeSolidHex(c, "#667eea"))}
                ariaLabel="Gradient start color"
              />
              <HexPickerPopoverTrigger
                color={normalizeSolidHex(gTo, "#764ba2")}
                onColorChange={(c) => setGTo(normalizeSolidHex(c, "#764ba2"))}
                ariaLabel="Gradient end color"
              />
            </div>
            <div className="space-y-1">
              <p className="text-[11px] font-medium text-gray-600">Angle</p>
              <div className="flex flex-wrap gap-1.5">
                {GRADIENT_ANGLES.map((a) => (
                  <button
                    key={a}
                    type="button"
                    onClick={() => setGAngle(a)}
                    className={cn(
                      "rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors",
                      gAngle === a
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-gray-200 bg-white text-gray-600 hover:border-gray-300"
                    )}
                  >
                    {a}°
                  </button>
                ))}
              </div>
            </div>
            <button
              type="button"
              onClick={applyBuiltGradient}
              className="w-full rounded-lg bg-gray-900 py-2 text-xs font-medium text-white hover:bg-gray-800 transition-colors"
            >
              Apply gradient
            </button>
            {/* Live preview */}
            <div
              className="h-10 w-full rounded-lg border border-black/10 shadow-inner"
              style={{
                background: `linear-gradient(${gAngle}deg, ${normalizeSolidHex(gFrom, "#667eea")} 0%, ${normalizeSolidHex(gTo, "#764ba2")} 100%)`,
              }}
            />
          </div>

          <Textarea
            value={gradientDraft}
            onChange={(e) => {
              const t = e.target.value;
              setGradientDraft(t);
              onChange(t);
            }}
            rows={4}
            placeholder='e.g. linear-gradient(135deg, #667eea 0%, #764ba2 100%)'
            className="text-[12px] font-mono resize-y min-h-[88px] leading-relaxed"
            spellCheck={false}
          />
          <div className="flex flex-wrap gap-1.5">
            {GRADIENT_PRESETS.map(({ label: pl, css }) => (
              <button
                key={pl}
                type="button"
                onClick={() => {
                  setGradientDraft(css);
                  onChange(css);
                }}
                className="rounded-md border border-gray-200 bg-white px-2.5 py-1 text-xs font-medium text-gray-600 hover:border-primary hover:text-primary transition-colors"
              >
                {pl}
              </button>
            ))}
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
