"use client";

import { useState } from "react";
import { Check, Link2, Printer } from "lucide-react";
import { EventBadge, badgeAccent } from "@/components/badge/EventBadge";
import type { AttendeePassInfo } from "@/lib/attendeePass";

type PublicBadgePageClientProps = {
  eventId: string;
  slug: string;
  initialPass: Record<string, unknown> | null;
};

const PAGE_BG = "#ffffff";

export default function PublicBadgePageClient({ slug, initialPass }: PublicBadgePageClientProps) {
  const [copied, setCopied] = useState(false);

  if (!initialPass) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-zinc-50 px-4">
        <div className="max-w-md rounded-2xl border border-zinc-200 bg-white p-8 text-center shadow-sm">
          <h1 className="text-xl font-semibold text-zinc-900">Pass not found</h1>
          <p className="mt-2 text-sm text-zinc-600">This check-in pass is invalid or has expired.</p>
        </div>
      </div>
    );
  }

  const pass = { badge_slug: slug, ...initialPass } as AttendeePassInfo;
  const accent = badgeAccent(pass);

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      /* clipboard blocked — nothing to do */
    }
  };

  return (
    <div
      className="relative min-h-screen overflow-hidden px-4 pb-16 print:bg-white print:p-0"
      style={{ backgroundColor: PAGE_BG }}
    >
      {/* Brand glow + dot grid */}
      <div
        className="pointer-events-none absolute inset-0 print:hidden"
        style={{
          background: `radial-gradient(55% 40% at 50% 40%, ${accent}1f 0%, transparent 70%)`,
        }}
        aria-hidden
      />
      <div
        className="pointer-events-none absolute inset-0 opacity-[0.35] print:hidden"
        style={{
          backgroundImage: "radial-gradient(rgba(15,23,42,.18) 1px, transparent 1px)",
          backgroundSize: "22px 22px",
          maskImage: "radial-gradient(70% 60% at 50% 40%, #000 30%, transparent 80%)",
        }}
        aria-hidden
      />

      <div className="relative">
        <EventBadge pass={pass} backdrop={PAGE_BG} />

        <div className="mx-auto mt-8 flex max-w-[380px] flex-col items-center gap-4 text-center print:hidden">
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex h-11 items-center gap-2 rounded-full bg-zinc-900 px-5 text-sm font-semibold text-white shadow-lg transition hover:-translate-y-0.5 hover:bg-zinc-800 hover:shadow-xl"
            >
              <Printer className="h-4 w-4" aria-hidden />
              Print or save PDF
            </button>
            <button
              type="button"
              onClick={copyLink}
              className="inline-flex h-11 items-center gap-2 rounded-full border border-zinc-200 bg-white px-5 text-sm font-semibold text-zinc-900 shadow-sm transition hover:bg-zinc-50"
            >
              {copied ? <Check className="h-4 w-4" aria-hidden /> : <Link2 className="h-4 w-4" aria-hidden />}
              {copied ? "Copied" : "Copy link"}
            </button>
          </div>
          <p className="max-w-xs text-xs leading-relaxed text-zinc-500">
            Show the QR at the entrance. Turn your screen brightness up for a faster scan.
          </p>
        </div>
      </div>
    </div>
  );
}
