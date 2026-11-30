"use client";

import { useCallback, useState } from "react";
import Cropper from "react-easy-crop";
import type { Area } from "react-easy-crop";
import { RotateCcw, RotateCw } from "lucide-react";

type Props = {
  open: boolean;
  imageSrc: string;
  onCancel: () => void;
  onApply: (file: File) => Promise<void> | void;
  title?: string;
  description?: string;
  aspect?: number;
  cropShape?: "round" | "rect";
  outputType?: "image/jpeg" | "image/png";
  filePrefix?: string;
};

const createImage = (url: string): Promise<HTMLImageElement> =>
  new Promise((resolve, reject) => {
    const image = new Image();
    image.addEventListener("load", () => resolve(image));
    image.addEventListener("error", (error) => reject(error));
    image.setAttribute("crossOrigin", "anonymous");
    image.src = url;
  });

const getRadianAngle = (degreeValue: number) => (degreeValue * Math.PI) / 180;

const rotateSize = (width: number, height: number, rotation: number) => {
  const rotRad = getRadianAngle(rotation);
  return {
    width:
      Math.abs(Math.cos(rotRad) * width) + Math.abs(Math.sin(rotRad) * height),
    height:
      Math.abs(Math.sin(rotRad) * width) + Math.abs(Math.cos(rotRad) * height),
  };
};

async function getCroppedImage(
  imageSrc: string,
  pixelCrop: Area,
  rotation = 0,
  outputType: "image/jpeg" | "image/png" = "image/jpeg",
): Promise<Blob> {
  const image = await createImage(imageSrc);
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Could not create canvas context");

  const rotRad = getRadianAngle(rotation);
  const { width: bBoxWidth, height: bBoxHeight } = rotateSize(
    image.width,
    image.height,
    rotation,
  );

  canvas.width = bBoxWidth;
  canvas.height = bBoxHeight;

  ctx.translate(bBoxWidth / 2, bBoxHeight / 2);
  ctx.rotate(rotRad);
  ctx.translate(-image.width / 2, -image.height / 2);
  ctx.drawImage(image, 0, 0);

  const croppedCanvas = document.createElement("canvas");
  const croppedCtx = croppedCanvas.getContext("2d");
  if (!croppedCtx) throw new Error("Could not create cropped canvas context");

  croppedCanvas.width = pixelCrop.width;
  croppedCanvas.height = pixelCrop.height;

  croppedCtx.drawImage(
    canvas,
    pixelCrop.x,
    pixelCrop.y,
    pixelCrop.width,
    pixelCrop.height,
    0,
    0,
    pixelCrop.width,
    pixelCrop.height,
  );

  return await new Promise((resolve, reject) => {
    croppedCanvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error("Canvas is empty"));
          return;
        }
        resolve(blob);
      },
      outputType,
      outputType === "image/png" ? undefined : 0.92,
    );
  });
}

export function ProfilePictureEditor(props: Props) {
  if (!props.open || !props.imageSrc) return null;
  return (
    <ProfilePictureEditorDialog
      key={`${props.imageSrc}-${props.aspect ?? 1}-${props.cropShape ?? "round"}`}
      {...props}
    />
  );
}

function ProfilePictureEditorDialog({
  imageSrc,
  onCancel,
  onApply,
  title = "Edit Profile Picture",
  description = "Crop and rotate before saving",
  aspect = 1,
  cropShape = "round",
  outputType = "image/jpeg",
  filePrefix = "profile",
}: Props) {
  // Logos (PNG) may zoom out so a square mark fits a wide frame with transparent padding.
  const allowZoomOut = outputType === "image/png";
  const minZoom = allowZoomOut ? 0.2 : 1;
  const [crop, setCrop] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [croppedAreaPixels, setCroppedAreaPixels] = useState<Area | null>(null);
  const [applying, setApplying] = useState(false);

  const onCropComplete = useCallback((_: Area, croppedPixels: Area) => {
    setCroppedAreaPixels(croppedPixels);
  }, []);

  const handleApply = useCallback(async () => {
    if (!croppedAreaPixels || !imageSrc) return;
    setApplying(true);
    try {
      const blob = await getCroppedImage(
        imageSrc,
        croppedAreaPixels,
        rotation,
        outputType,
      );
      const extension = outputType === "image/png" ? "png" : "jpg";
      const file = new File([blob], `${filePrefix}-${Date.now()}.${extension}`, {
        type: outputType,
      });
      await onApply(file);
    } finally {
      setApplying(false);
    }
  }, [croppedAreaPixels, filePrefix, imageSrc, onApply, outputType, rotation]);

  return (
    <div
      className="fixed inset-0 z-[100] pointer-events-auto bg-black/60 p-4"
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      onPointerUp={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
    >
      <div className="mx-auto flex h-full w-full max-w-3xl flex-col overflow-hidden rounded-xl bg-white shadow-xl">
        <div className="border-b px-5 py-3">
          <h3 className="text-base font-semibold text-gray-900">
            {title}
          </h3>
          <p className="text-xs text-gray-500">
            {description}
          </p>
        </div>

        <div className="relative min-h-0 flex-1 bg-gray-950">
          <Cropper
            key={`${imageSrc}-${aspect}-${cropShape}`}
            image={imageSrc}
            crop={crop}
            zoom={zoom}
            rotation={rotation}
            aspect={aspect}
            cropShape={cropShape}
            minZoom={minZoom}
            restrictPosition={!allowZoomOut}
            showGrid={cropShape === "rect"}
            onCropChange={setCrop}
            onZoomChange={setZoom}
            onRotationChange={setRotation}
            onCropComplete={onCropComplete}
          />
        </div>

        <div className="space-y-3 border-t px-5 py-4" onClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()}>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <label className="text-xs text-gray-600">
              Zoom
              <input
                type="range"
                min={minZoom}
                max={3}
                step={0.01}
                value={zoom}
                onChange={(e) => { e.stopPropagation(); setZoom(Number(e.target.value)); }}
                onPointerDown={(e) => e.stopPropagation()}
                onMouseDown={(e) => e.stopPropagation()}
                className="mt-1 w-full"
              />
            </label>

            <label className="text-xs text-gray-600">
              Rotation
              <input
                type="range"
                min={-180}
                max={180}
                step={1}
                value={rotation}
                onChange={(e) => { e.stopPropagation(); setRotation(Number(e.target.value)); }}
                onPointerDown={(e) => e.stopPropagation()}
                onMouseDown={(e) => e.stopPropagation()}
                className="mt-1 w-full"
              />
            </label>
          </div>

          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setRotation((r) => r - 90)}
                className="inline-flex items-center gap-1 rounded-md border px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50"
              >
                <RotateCcw className="h-3.5 w-3.5" /> Rotate Left
              </button>
              <button
                type="button"
                onClick={() => setRotation((r) => r + 90)}
                className="inline-flex items-center gap-1 rounded-md border px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50"
              >
                <RotateCw className="h-3.5 w-3.5" /> Rotate Right
              </button>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onCancel}
                disabled={applying}
                className="rounded-md border px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleApply}
                disabled={applying || !croppedAreaPixels}
                className="rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
              >
                {applying ? "Applying..." : "Apply"}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

