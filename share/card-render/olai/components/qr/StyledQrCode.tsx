// Vendored from olai-frontend/components/qr/StyledQrCode.tsx by scripts/sync-card-render.sh — do not edit here.
// @ts-nocheck
import { useEffect, useMemo, useRef } from "react";
import {
  buildQrStylingOptions,
  normalizeQrDesign,
  type QrDesignConfig,
} from "@/card-render/olai/lib/qr-design-config";
import { cn } from "@/card-render/olai/lib/utils";

type StyledQrCodeProps = {
  value: string;
  design?: Partial<QrDesignConfig> | null;
  size?: number;
  margin?: number;
  imageSize?: number;
  imageMargin?: number;
  className?: string;
};

export default function StyledQrCode({
  value,
  design,
  size = 160,
  margin = 8,
  imageSize,
  imageMargin,
  className,
}: StyledQrCodeProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const normalizedDesign = useMemo(
    () => normalizeQrDesign(design),
    [design],
  );
  const designKey = useMemo(
    () => JSON.stringify(normalizedDesign),
    [normalizedDesign],
  );

  useEffect(() => {
    const node = containerRef.current;
    if (!node || !value) return;

    let cancelled = false;

    void import("qr-code-styling").then(async ({ default: QRCodeStyling }) => {
      if (cancelled || !containerRef.current) return;
      // The library needs one pixel per module. Small list thumbnails are
      // drawn larger, then scaled into the box so the pattern stays visible.
      // Quiet zone is CSS padding in the background colour, so an inverted
      // code does not leave a smaller square inside a white plate.
      const pad = normalizedDesign.backgroundTransparent ? 0 : margin;
      const inner = Math.max(24, size - pad * 2);
      const drawSize = Math.max(inner, 280);
      const qr = new QRCodeStyling(
        buildQrStylingOptions(value, normalizedDesign, drawSize, 0, {
          imageSize,
          imageMargin,
        }) as any,
      );
      const holder = document.createElement("div");
      qr.append(holder);
      const drawingPromise = qr._svgDrawingPromise;
      if (drawingPromise) {
        await drawingPromise.catch(() => {});
      }
      if (cancelled || !containerRef.current) return;
      containerRef.current.replaceChildren(...holder.childNodes);
      const drawn = containerRef.current.querySelector("svg, canvas");
      if (drawn instanceof SVGElement || drawn instanceof HTMLCanvasElement) {
        drawn.style.width = "100%";
        drawn.style.height = "100%";
      }
    });

    return () => {
      cancelled = true;
    };
  }, [value, designKey, size, margin, imageSize, imageMargin]);

  const quiet = normalizedDesign.backgroundTransparent ? 0 : margin;

  return (
    <div
      className={cn("inline-flex shrink-0 overflow-hidden", className)}
      style={{
        width: size,
        height: size,
        boxSizing: "border-box",
        padding: quiet,
        backgroundColor: normalizedDesign.backgroundTransparent
          ? "transparent"
          : normalizedDesign.backgroundColor,
      }}
      aria-hidden
    >
      <div
        ref={containerRef}
        className={cn(
          "h-full w-full overflow-hidden",
          "[&_svg]:block [&_svg]:h-full [&_svg]:w-full",
          "[&_canvas]:block [&_canvas]:h-full [&_canvas]:w-full",
        )}
      />
    </div>
  );
}
