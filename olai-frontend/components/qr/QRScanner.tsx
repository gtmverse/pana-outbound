// @ts-nocheck
import { useEffect, useId, useRef, useState } from "react";
import { Html5Qrcode, Html5QrcodeScannerState } from "html5-qrcode";
import { Upload } from "lucide-react";
import toast from "react-hot-toast";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type QRScannerProps = {
  /** When false, camera is stopped (e.g. dialog closed). */
  active?: boolean;
  onScanSuccess: (text: string) => void;
  onScanError?: (err: string) => void;
  /** Show upload badge photo button below the camera. */
  showUpload?: boolean;
};

async function stopScanner(scanner: Html5Qrcode | null) {
  if (!scanner) return;
  try {
    if (scanner.getState() === Html5QrcodeScannerState.SCANNING) {
      await scanner.stop();
    }
  } catch {
    // ignore stop errors
  }
  try {
    await scanner.clear();
  } catch {
    // ignore clear errors
  }
}

export default function QRScanner({
  active = true,
  onScanSuccess,
  onScanError,
  showUpload = true,
}: QRScannerProps) {
  const readerId = useId().replace(/:/g, "");
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const onSuccessRef = useRef(onScanSuccess);
  const onErrorRef = useRef(onScanError);
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  useEffect(() => {
    onSuccessRef.current = onScanSuccess;
    onErrorRef.current = onScanError;
  }, [onScanSuccess, onScanError]);

  useEffect(() => {
    if (!active) {
      void stopScanner(scannerRef.current);
      scannerRef.current = null;
      setCameraReady(false);
      setCameraError(null);
      return;
    }

    let cancelled = false;
    const scanner = new Html5Qrcode(readerId);
    scannerRef.current = scanner;

    void scanner
      .start(
        { facingMode: "environment" },
        { fps: 10, qrbox: { width: 240, height: 240 } },
        (decodedText) => onSuccessRef.current(decodedText),
        () => {},
      )
      .then(() => {
        if (!cancelled) {
          setCameraReady(true);
          setCameraError(null);
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setCameraError("Camera access denied or unavailable on this device.");
        onErrorRef.current?.(String(err));
      });

    return () => {
      cancelled = true;
      void stopScanner(scanner);
      if (scannerRef.current === scanner) {
        scannerRef.current = null;
      }
    };
  }, [active, readerId]);

  const scanFromFile = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    try {
      let scanner = scannerRef.current;
      if (!scanner) {
        scanner = new Html5Qrcode(readerId);
      }
      const text = await scanner.scanFile(file, false);
      onSuccessRef.current(text);
    } catch {
      toast.error("Could not read a QR code from that image");
      onErrorRef.current?.("file_scan_failed");
    } finally {
      setUploading(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  };

  return (
    <div className="space-y-3">
      <div
        id={readerId}
        className={cn(
          "w-full overflow-hidden rounded-xl border border-gray-200 bg-gray-50 [&_video]:rounded-xl",
          cameraError && "sr-only h-0 overflow-hidden border-0",
          !cameraReady && !cameraError && "min-h-[200px]",
        )}
      />

      {cameraError ? (
        <p className="text-center text-xs text-amber-700">{cameraError}</p>
      ) : cameraReady ? (
        <p className="text-center text-xs text-gray-500">
          Point the camera at an attendee badge QR code.
        </p>
      ) : (
        <p className="text-center text-xs text-gray-500">Starting camera…</p>
      )}

      {showUpload ? (
        <div className="flex justify-center">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="sr-only"
            onChange={(e) => void scanFromFile(e.target.files?.[0])}
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-9 gap-2 text-xs"
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload className="h-3.5 w-3.5" />
            {uploading ? "Reading…" : "Upload badge photo"}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
