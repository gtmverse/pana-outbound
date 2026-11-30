// Vendored from olai-frontend/components/business-cards/ContactRowValue.tsx by scripts/sync-card-render.sh — do not edit here.
import React from "react";

/** Build a clickable href for a contact row value (public share page). */
export function contactRowHref(
  linkType: string,
  value: string,
): string | undefined {
  const v = value.trim();
  if (!v || v === "—") return undefined;

  const t = (linkType || "other").toLowerCase();

  if (t === "phone") {
    return undefined;
  }

  if (t === "email") {
    return undefined;
  }

  if (t === "whatsapp") {
    const digits = v.replace(/[^\d+]/g, "");
    if (digits) return `https://wa.me/${digits.replace(/^\+/, "")}`;
  }

  if (t === "address" || t === "location") {
    if (/^https?:\/\//i.test(v)) return v;
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(v)}`;
  }

  if (/^https?:\/\//i.test(v)) return v;
  if (/^www\./i.test(v)) return `https://${v}`;

  if (/[a-z0-9.-]+\.[a-z]{2,}/i.test(v) && !/\s/.test(v)) {
    return `https://${v.replace(/^\/\//, "")}`;
  }

  return undefined;
}

type ContactRowValueProps = {
  href?: string;
  value: string;
  valueMuted?: boolean;
  className?: string;
  style?: React.CSSProperties;
};

/** Renders contact text as a link when `href` is set (public card pages). */
export function ContactRowValue({
  href,
  value,
  valueMuted,
  className = "",
  style,
}: ContactRowValueProps) {
  const muted = valueMuted ? " italic text-gray-400" : "";
  const classes = `${className}${muted}`.trim();

  if (href && !valueMuted) {
    const external = href.startsWith("http");
    return (
      <a
        href={href}
        className={`${classes} hover:underline`}
        style={style}
        data-link-label={value}
        {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
      >
        {value}
      </a>
    );
  }

  return (
    <span className={classes} style={style}>
      {value}
    </span>
  );
}
