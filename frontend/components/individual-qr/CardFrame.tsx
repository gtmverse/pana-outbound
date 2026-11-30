import { useEffect, useRef } from "react";
import { useDrawnQrFrame } from "@/components/individual-qr/useDrawnQrFrame";
import { cardGeometry, drawCardFrame } from "@/lib/cardFrameCanvas";
import type { IndividualQrDesign } from "@/lib/individualQr";

export function CardFramePreview({
  value,
  design,
  size,
}: {
  value: string;
  design: IndividualQrDesign;
  size: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const geo = cardGeometry(Math.round(size * 1.7));
  useDrawnQrFrame(canvasRef, geo.width, geo.height, geo.qr.size, value, design, drawCardFrame);

  return (
    <div className="relative inline-block" style={{ width: geo.width, height: geo.height }}>
      <canvas ref={canvasRef} style={{ width: geo.width, height: geo.height, display: "block" }} />
    </div>
  );
}

export function CardFrameThumb() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const geo = cardGeometry(160);
    const ratio = 2;
    canvas.width = Math.round(geo.width * ratio);
    canvas.height = Math.round(geo.height * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    drawCardFrame(ctx, geo.width, { text: "Scan me!", textColor: "", miniQr: true });
  }, []);

  return <canvas ref={canvasRef} className="h-full w-full" />;
}
