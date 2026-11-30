import { BannerFramePreview } from "@/components/individual-qr/BannerFrame";
import { BubbleFramePreview } from "@/components/individual-qr/BubbleFrame";
import { CardFramePreview } from "@/components/individual-qr/CardFrame";
import { MugFramePreview } from "@/components/individual-qr/MugFrame";
import { EnvelopeFramePreview } from "@/components/individual-qr/EnvelopeFrame";
import StyledQrCode from "@/components/qr/StyledQrCode";
import { frameColor, toQrDesign, type IndividualQrDesign } from "@/lib/individualQr";
import { frameLayout, frameSpec, frameSvgDocument } from "@/lib/qrFrameArt";
import { cn } from "@/lib/utils";

export function IndividualQrPreview({
  value,
  design,
  className,
  size = 280,
  framed = true,
}: {
  value: string;
  design: IndividualQrDesign;
  className?: string;
  size?: number;
  framed?: boolean;
}) {
  const qrDesign = toQrDesign(design);
  if (framed && design.frame === "envelope") {
    return (
      <div className={className}>
        <EnvelopeFramePreview value={value} design={design} size={size} />
      </div>
    );
  }
  if (framed && design.frame === "banner") {
    return (
      <div className={className}>
        <BannerFramePreview value={value} design={design} size={size} />
      </div>
    );
  }
  if (framed && design.frame === "card") {
    return (
      <div className={className}>
        <CardFramePreview value={value} design={design} size={size} />
      </div>
    );
  }
  if (framed && design.frame === "mug") {
    return (
      <div className={className}>
        <MugFramePreview value={value} design={design} size={size} />
      </div>
    );
  }
  if (framed && design.frame === "bubble") {
    return (
      <div className={className}>
        <BubbleFramePreview value={value} design={design} size={size} />
      </div>
    );
  }
  const art = framed ? frameSpec(design.frame) : null;
  const layout = art ? frameLayout(design.frame, Math.round(size * 1.15)) : null;

  if (art && layout) {
    const svg = frameSvgDocument(
      design.frame,
      design.frameText || "Scan me!",
      design.frameTextColor,
      layout.width,
      layout.height,
    );
    return (
      <div className={cn("relative inline-block", className)} style={{ width: layout.width, height: layout.height }}>
        <div className="absolute inset-0 [&_svg]:h-full [&_svg]:w-full" dangerouslySetInnerHTML={{ __html: svg }} />
        <div className="absolute" style={{ left: layout.qrLeft, top: layout.qrTop, width: layout.qrSize, height: layout.qrSize }}>
          {value ? (
            <StyledQrCode
              value={value}
              design={qrDesign}
              size={Math.round(layout.qrSize)}
              margin={0}
              imageSize={design.logoSize}
              imageMargin={design.logoMargin}
            />
          ) : null}
        </div>
      </div>
    );
  }

  const showFrame = framed && design.frame !== "none";
  const labeled = showFrame && design.frame.startsWith("scan-");
  const solid = labeled && design.frame !== "scan-gray";

  return (
    <div
      className={cn("inline-flex flex-col items-center", framed ? "rounded-2xl p-4" : "p-0", className)}
      style={{
        background: !showFrame ? "transparent" : solid ? frameColor(design.frame) : "#ffffff",
        border: showFrame && (design.frame === "plain" || design.frame === "scan-gray") ? "1px solid #e5e7eb" : undefined,
        padding: framed ? undefined : 0,
      }}
    >
      {value ? (
        <StyledQrCode
          value={value}
          design={qrDesign}
          size={size}
          margin={design.outerMargin}
          imageSize={design.logoSize}
          imageMargin={design.logoMargin}
        />
      ) : (
        <div
          className="grid place-items-center rounded-lg bg-gray-50 text-center text-xs text-gray-400"
          style={{ width: size, height: size }}
        >
          Add the details to preview the code
        </div>
      )}
      {labeled ? (
        <p
          className={cn("mt-2 text-sm font-medium", !design.frameTextColor && (solid ? "text-white" : "text-gray-600"))}
          style={design.frameTextColor ? { color: design.frameTextColor } : undefined}
        >
          {design.frameText || "Scan me!"}
        </p>
      ) : null}
    </div>
  );
}
