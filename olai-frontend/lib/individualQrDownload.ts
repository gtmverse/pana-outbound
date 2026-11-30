import { styledQrToDataUrl } from "@/lib/qr-design-config";
import { frameColor, toQrDesign, type IndividualQrDesign } from "@/lib/individualQr";
import { bannerGeometry, drawBannerFrame } from "@/lib/bannerFrameCanvas";
import { bubbleGeometry, drawBubbleFrame } from "@/lib/bubbleFrameCanvas";
import { cardGeometry, drawCardFrame } from "@/lib/cardFrameCanvas";
import { drawMugFrame, mugGeometry } from "@/lib/mugFrameCanvas";
import { drawEnvelopeFrame, envelopeGeometry } from "@/lib/envelopeFrameCanvas";
import { frameLayout, frameSpec, frameSvgDocument } from "@/lib/qrFrameArt";

function loadImage(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Could not draw the QR code"));
    image.src = src;
  });
}

export async function renderIndividualQrPng(value: string, design: IndividualQrDesign) {
  const dataUrl = await styledQrToDataUrl(value, toQrDesign(design), 720, design.outerMargin, {
    imageSize: design.logoSize,
    imageMargin: design.logoMargin,
  });
  const image = await loadImage(dataUrl);
  if (design.frame === "envelope") {
    const geo = envelopeGeometry(840);
    const canvas = document.createElement("canvas");
    canvas.width = geo.width;
    canvas.height = geo.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Could not draw the QR code");
    drawEnvelopeFrame(ctx, geo.width, {
      text: design.frameText || "Scan me!",
      textColor: design.frameTextColor,
      miniQr: false,
      qrImage: image,
    });
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!blob) throw new Error("Could not export the QR code");
    return blob;
  }

  if (design.frame === "banner") {
    const geo = bannerGeometry(840);
    const canvas = document.createElement("canvas");
    canvas.width = geo.width;
    canvas.height = geo.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Could not draw the QR code");
    drawBannerFrame(ctx, geo.width, {
      text: design.frameText || "Scan me!",
      textColor: design.frameTextColor,
      miniQr: false,
      qrImage: image,
    });
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!blob) throw new Error("Could not export the QR code");
    return blob;
  }

  if (design.frame === "card") {
    const geo = cardGeometry(840);
    const canvas = document.createElement("canvas");
    canvas.width = geo.width;
    canvas.height = geo.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Could not draw the QR code");
    drawCardFrame(ctx, geo.width, {
      text: design.frameText || "Scan me!",
      textColor: design.frameTextColor,
      miniQr: false,
      qrImage: image,
    });
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!blob) throw new Error("Could not export the QR code");
    return blob;
  }

  if (design.frame === "mug") {
    const geo = mugGeometry(840);
    const canvas = document.createElement("canvas");
    canvas.width = geo.width;
    canvas.height = geo.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Could not draw the QR code");
    drawMugFrame(ctx, geo.width, {
      text: design.frameText || "Scan me!",
      textColor: design.frameTextColor,
      miniQr: false,
      qrImage: image,
    });
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!blob) throw new Error("Could not export the QR code");
    return blob;
  }

  if (design.frame === "bubble") {
    const geo = bubbleGeometry(840);
    const canvas = document.createElement("canvas");
    canvas.width = geo.width;
    canvas.height = geo.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Could not draw the QR code");
    drawBubbleFrame(ctx, geo.width, {
      text: design.frameText || "Scan me!",
      textColor: design.frameTextColor,
      miniQr: false,
      qrImage: image,
    });
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!blob) throw new Error("Could not export the QR code");
    return blob;
  }

  const art = frameSpec(design.frame);
  const layout = art ? frameLayout(design.frame, 900) : null;
  if (art && layout) {
    const svg = frameSvgDocument(
      design.frame,
      design.frameText || "Scan me!",
      design.frameTextColor,
      layout.width,
      layout.height,
    );
    const frameImage = await loadImage(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`);
    const canvas = document.createElement("canvas");
    canvas.width = layout.width;
    canvas.height = layout.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Could not draw the QR code");
    ctx.drawImage(frameImage, 0, 0, layout.width, layout.height);
    ctx.drawImage(image, layout.qrLeft, layout.qrTop, layout.qrSize, layout.qrSize);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!blob) throw new Error("Could not export the QR code");
    return blob;
  }

  const labeled = design.frame.startsWith("scan-");
  const solid = labeled && design.frame !== "scan-gray";
  const pad = design.frame === "none" ? 0 : 48;
  const caption = labeled ? 56 : 0;
  const canvas = document.createElement("canvas");
  canvas.width = image.width + pad * 2;
  canvas.height = image.height + pad * 2 + caption;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Could not draw the QR code");

  if (design.frame !== "none") {
    ctx.fillStyle = solid ? frameColor(design.frame) : "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  ctx.drawImage(image, pad, pad);
  if (labeled) {
    ctx.fillStyle = design.frameTextColor || (solid ? "#ffffff" : "#4b5563");
    ctx.font = "600 36px Inter, Arial, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(design.frameText || "Scan me!", canvas.width / 2, image.height + pad + 40);
  }

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("Could not export the QR code");
  return blob;
}
