import { useEffect, useMemo, useRef, useState } from "react";
import { sanitizeHtml } from "@/lib/sanitizeHtml";

/**
 * Shows signature HTML at its real layout, shrunk to fit the space available
 * (signatures are built ~560px wide; side panels are often narrower).
 */
export function ScaledSignaturePreview({
  html,
  className,
}: {
  html: string;
  className?: string;
}) {
  const frameRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ scale: 1, height: 0 });
  // Stored on the campaign step, so treat it like any workspace-authored HTML.
  const safeHtml = useMemo(() => sanitizeHtml(html, "email-preview"), [html]);

  useEffect(() => {
    const frame = frameRef.current;
    const content = contentRef.current;
    if (!frame || !content) return;
    const measure = () => {
      const available = frame.clientWidth;
      const natural = Math.max(content.scrollWidth, 1);
      const scale = Math.min(1, available / natural);
      setBox({ scale, height: Math.ceil(content.scrollHeight * scale) });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(frame);
    observer.observe(content);
    // Photos and logos change the height once they load.
    const images = Array.from(content.querySelectorAll("img"));
    images.forEach((img) => img.addEventListener("load", measure));
    return () => {
      observer.disconnect();
      images.forEach((img) => img.removeEventListener("load", measure));
    };
  }, [safeHtml]);

  return (
    <div className={className}>
      <div
        ref={frameRef}
        style={{ height: box.height || undefined, overflow: "hidden" }}
      >
        <div
          ref={contentRef}
          className="pointer-events-none select-none"
          style={{
            width: "max-content",
            transform: `scale(${box.scale})`,
            transformOrigin: "top left",
          }}
          dangerouslySetInnerHTML={{ __html: safeHtml }}
        />
      </div>
    </div>
  );
}
