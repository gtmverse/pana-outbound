import { Minus, Plus } from "lucide-react";
import QrDesignStep from "@/components/qr/QrDesignStep";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { QrDesignConfig } from "@/lib/qr-design-config";
import type { VbQrCorner } from "@/lib/virtualBackgroundDownload";
import { cn } from "@/lib/utils";

const CORNERS: { id: VbQrCorner; label: string }[] = [
  { id: "top-left", label: "Top left" },
  { id: "top-right", label: "Top right" },
  { id: "bottom-left", label: "Bottom left" },
  { id: "bottom-right", label: "Bottom right" },
];

export function VirtualBackgroundQrPanel({
  shareUrl,
  showQr,
  onShowQr,
  position,
  onPosition,
  scale,
  onScale,
  caption,
  onCaption,
  design,
  onDesign,
}: {
  shareUrl: string;
  showQr: boolean;
  onShowQr: (value: boolean) => void;
  position: VbQrCorner;
  onPosition: (value: VbQrCorner) => void;
  scale: number;
  onScale: (value: number) => void;
  caption: string;
  onCaption: (value: string) => void;
  design: QrDesignConfig;
  onDesign: (value: QrDesignConfig) => void;
}) {
  return (
    <div className="space-y-5">
      <label className="flex cursor-pointer items-center gap-2 text-sm text-gray-700">
        <input
          type="checkbox"
          checked={showQr}
          onChange={(event) => onShowQr(event.target.checked)}
          className="rounded border-gray-300"
        />
        Show QR code
      </label>

      <div className="space-y-2">
        <p className="text-sm font-medium text-gray-900">Placement</p>
        <div className="grid grid-cols-2 gap-2">
          {CORNERS.map((corner) => (
            <button
              key={corner.id}
              type="button"
              onClick={() => onPosition(corner.id)}
              className={cn(
                "rounded-lg border px-3 py-2 text-sm",
                position === corner.id
                  ? "border-gray-900 bg-gray-50 font-medium text-gray-900"
                  : "border-gray-200 text-gray-600 hover:bg-gray-50",
              )}
            >
              {corner.label}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <p className="text-sm font-medium text-gray-900">Size</p>
          <span className="text-xs tabular-nums text-gray-500">
            {Math.round(scale * 100)}%
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            aria-label="Decrease QR size"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-gray-200 bg-white text-gray-700 hover:bg-gray-50"
            onClick={() => onScale(Math.max(0.08, Math.round((scale - 0.01) * 100) / 100))}
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
          <input
            type="range"
            min={8}
            max={28}
            step={1}
            value={Math.round(scale * 100)}
            onChange={(event) => onScale(Number(event.target.value) / 100)}
            className="min-w-0 flex-1 accent-gray-900"
          />
          <button
            type="button"
            aria-label="Increase QR size"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-gray-200 bg-white text-gray-700 hover:bg-gray-50"
            onClick={() => onScale(Math.min(0.28, Math.round((scale + 0.01) * 100) / 100))}
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="vb-qr-caption" className="text-sm font-medium text-gray-700">
          Caption
        </Label>
        <Input
          id="vb-qr-caption"
          value={caption}
          onChange={(event) => onCaption(event.target.value)}
          placeholder="Scan to save my contact details"
        />
      </div>

      <QrDesignStep
        previewUrl={shareUrl || "https://example.com"}
        design={design}
        onChange={onDesign}
        layout="stack"
        showPreview={false}
      />
    </div>
  );
}
