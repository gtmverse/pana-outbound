// @ts-nocheck
import { useEffect, useState } from "react";

function absoluteUrl(path: string): string {
  if (!path || !path.startsWith("/") || typeof window === "undefined") return path;
  return `${window.location.origin}${path}`;
}

/** Full-bleed cover photo — no bundled stock fallback; waits for generated asset URL. */
export default function BgPhotoFullBleed({
  src,
  position = "center 62%",
}: {
  src: string;
  fallback?: string;
  position?: string;
}) {
  const [active, setActive] = useState<string | null>(null);

  useEffect(() => {
    const target = src?.trim();
    if (!target || target.startsWith("$asset:")) {
      setActive(null);
      return;
    }
    const probe = new Image();
    probe.onload = () => setActive(absoluteUrl(target));
    probe.onerror = () => setActive(null);
    probe.src = absoluteUrl(target);
  }, [src]);

  if (!active) {
    return (
      <div
        aria-hidden
        style={{
          position: "absolute",
          inset: 0,
          zIndex: 0,
          background: "linear-gradient(155deg, #1e293b 0%, #334155 50%, #0f172a 100%)",
        }}
      />
    );
  }

  return (
    <img
      aria-hidden
      alt=""
      src={active}
      draggable={false}
      style={{
        position: "absolute",
        inset: 0,
        width: "100%",
        height: "100%",
        objectFit: "cover",
        objectPosition: position,
        zIndex: 0,
        display: "block",
        pointerEvents: "none",
      }}
    />
  );
}
