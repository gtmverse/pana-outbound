import type { Metadata } from "next";
import { eventsFavicon } from "@/lib/shareFavicon";

export const metadata: Metadata = {
  title: "Share",
  robots: { index: false },
  icons: eventsFavicon,
};

/**
 * Health / landing page for the share app apex domain.
 * Public content lives at /f/[id], /e/[id], and /bc/[id].
 */
export default function ShareHomePage() {
  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-gradient-to-br from-slate-50 via-white to-orange-50 px-6">
      <div className="max-w-md text-center space-y-3">
        <h1 className="text-2xl font-semibold text-gray-900">Event Share</h1>
        <p className="text-sm text-gray-600 leading-relaxed">
          Public forms, event pages, and business cards are served from this
          app. Open a direct link such as{" "}
          <code className="text-xs bg-gray-100 px-1.5 py-0.5 rounded">/f/…</code>
          ,{" "}
          <code className="text-xs bg-gray-100 px-1.5 py-0.5 rounded">/e/…</code>
          , or{" "}
          <code className="text-xs bg-gray-100 px-1.5 py-0.5 rounded">/bc/…</code>
          .
        </p>
      </div>
    </div>
  );
}
