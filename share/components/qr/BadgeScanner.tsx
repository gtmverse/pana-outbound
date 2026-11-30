"use client";

import { useEffect, useId, useRef, useState } from "react";
import { CameraOff } from "lucide-react";

type Scanner = {
  start: (...args: unknown[]) => Promise<unknown>;
  stop: () => Promise<void>;
  clear: () => void;
  getState: () => number;
};

const SCANNING = 2; // Html5QrcodeScannerState.SCANNING

async function stopScanner(scanner: Scanner | null) {
  if (!scanner) return;
  try {
    if (scanner.getState() === SCANNING) await scanner.stop();
  } catch {
    // already stopped
  }
  try {
    scanner.clear();
  } catch {
    // ignore
  }
}

/** Rear-camera QR reader. Stops the camera when `active` is false or on unmount. */
export default function BadgeScanner({
  active = true,
  onScan,
}: {
  active?: boolean;
  onScan: (text: string) => void;
}) {
  const readerId = `reader-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const onScanRef = useRef(onScan);
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    onScanRef.current = onScan;
  }, [onScan]);

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    let scanner: Scanner | null = null;
    setError(null);
    setReady(false);

    void import("html5-qrcode").then(({ Html5Qrcode }) => {
      if (cancelled) return;
      scanner = new Html5Qrcode(readerId) as unknown as Scanner;
      scanner
        .start(
          { facingMode: "environment" },
          { fps: 10, qrbox: { width: 240, height: 240 } },
          (text: string) => onScanRef.current(text),
          () => {},
        )
        .then(() => {
          if (!cancelled) setReady(true);
        })
        .catch((err: unknown) => {
          if (cancelled) return;
          const message = String((err as Error)?.message || err || "");
          setError(
            /permission|notallowed/i.test(message)
              ? "Camera access was blocked. Allow the camera for this site in your browser settings, or type codes below."
              : "Couldn't start the camera. You can still type codes below.",
          );
        });
    });

    return () => {
      cancelled = true;
      void stopScanner(scanner);
    };
  }, [active, readerId]);

  return (
    <div className="relative overflow-hidden rounded-2xl bg-gray-950">
      <div id={readerId} className="aspect-square w-full [&_video]:!h-full [&_video]:!w-full [&_video]:object-cover" />
      {!ready && !error ? (
        <div className="absolute inset-0 flex items-center justify-center text-sm text-gray-400">Starting camera…</div>
      ) : null}
      {error ? (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 px-6 text-center text-sm text-gray-200">
          <CameraOff className="h-6 w-6 text-gray-400" aria-hidden />
          {error}
        </div>
      ) : null}
    </div>
  );
}
