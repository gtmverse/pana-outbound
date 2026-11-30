import { useEffect, useRef } from "react";
import { useDrawnQrFrame } from "@/components/individual-qr/useDrawnQrFrame";
import { drawEnvelopeFrame, envelopeGeometry } from "@/lib/envelopeFrameCanvas";
import type { IndividualQrDesign } from "@/lib/individualQr";

export function EnvelopeFramePreview({
  value,
  design,
  size,
}: {
  value: string;
  design: IndividualQrDesign;
  size: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const geo = envelopeGeometry(Math.round(size * 1.3));
  useDrawnQrFrame(canvasRef, geo.width, geo.height, geo.qr.size, value, design, drawEnvelopeFrame);

  return (
    <div className="relative inline-block" style={{ width: geo.width, height: geo.height }}>
      <canvas ref={canvasRef} style={{ width: geo.width, height: geo.height, display: "block" }} />
    </div>
  );
}

export function EnvelopeFrameThumb() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const geo = envelopeGeometry(160);
    const ratio = 2;
    canvas.width = Math.round(geo.width * ratio);
    canvas.height = Math.round(geo.height * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    drawEnvelopeFrame(ctx, geo.width, { text: "Scan me!", textColor: "", miniQr: true });
  }, []);

  return <canvas ref={canvasRef} className="h-full w-full" />;
}
