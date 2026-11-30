import { useEffect, useRef, type RefObject } from "react";
import { toQrDesign, type IndividualQrDesign } from "@/lib/individualQr";
import { styledQrToDataUrl } from "@/lib/qr-design-config";

type DrawFrame = (
  ctx: CanvasRenderingContext2D,
  width: number,
  options: { text: string; textColor: string; miniQr: boolean; qrImage?: CanvasImageSource | null },
) => void;

export function useDrawnQrFrame(
  canvasRef: RefObject<HTMLCanvasElement | null>,
  width: number,
  height: number,
  qrSize: number,
  value: string,
  design: IndividualQrDesign,
  draw: DrawFrame,
) {
  const imageRef = useRef<HTMLImageElement | null>(null);
  const latest = useRef({ width, height, qrSize, value, design, draw });
  latest.current = { width, height, qrSize, value, design, draw };

  const paint = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const current = latest.current;
    const ratio = window.devicePixelRatio || 1;
    const nextWidth = Math.round(current.width * ratio);
    const nextHeight = Math.round(current.height * ratio);
    if (canvas.width !== nextWidth || canvas.height !== nextHeight) {
      canvas.width = nextWidth;
      canvas.height = nextHeight;
    }
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    current.draw(ctx, current.width, {
      text: current.design.frameText || "Scan me!",
      textColor: current.design.frameTextColor,
      miniQr: false,
      qrImage: imageRef.current,
    });
  };

  const qr = toQrDesign(design);
  const qrKey = JSON.stringify({
    value,
    width,
    height,
    qrSize,
    logoSize: design.logoSize,
    logoMargin: design.logoMargin,
    dotStyle: qr.dotStyle,
    dotColor: qr.dotColor,
    cornerSquareStyle: qr.cornerSquareStyle,
    cornerDotStyle: qr.cornerDotStyle,
    cornerColor: qr.cornerColor,
    backgroundColor: qr.backgroundColor,
    backgroundTransparent: qr.backgroundTransparent,
    correctionLevel: qr.correctionLevel,
    logoPreset: qr.logoPreset,
    logoDataUrl: qr.logoDataUrl,
  });

  useEffect(() => {
    paint();
  }, [design.frameText, design.frameTextColor, width, height]);

  useEffect(() => {
    let cancelled = false;
    const current = latest.current;
    if (!current.value) {
      imageRef.current = null;
      paint();
      return;
    }
    const ratio = window.devicePixelRatio || 1;
    void styledQrToDataUrl(
      current.value,
      toQrDesign(current.design),
      Math.max(280, Math.round(current.qrSize * ratio)),
      0,
      { imageSize: current.design.logoSize, imageMargin: current.design.logoMargin },
    ).then((url) => {
      if (cancelled) return;
      const image = new Image();
      image.onload = () => {
        if (cancelled) return;
        imageRef.current = image;
        paint();
      };
      image.src = url;
    });
    return () => {
      cancelled = true;
    };
  }, [qrKey]);
}
