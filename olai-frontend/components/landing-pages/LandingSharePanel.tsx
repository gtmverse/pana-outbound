// @ts-nocheck
import { useMemo, useRef, useState } from "react";
import { QRCodeCanvas } from "qrcode.react";
import { Copy, Check, ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getPublicShareUrl } from "@/lib/publicShareUrl";
import { appendLandingShareUtmParams } from "@/lib/landingShareUrl";

type ShareUtm = {
  utm_source?: string;
  utm_medium?: string;
  utm_campaign?: string;
  utm_term?: string;
  utm_content?: string;
};

interface LandingSharePanelProps {
  workspaceId?: string | null;
  templateName?: string | null;
  templateStatus?: string;
  workspaceSlug?: string | null;
  subdomainEnabled?: boolean;
  shareUtm?: ShareUtm | null;
  /** Workspace landing template id (settings template editor). */
  landingPageId?: string | null;
  /** When set, share URLs point to this event's public page (/e/{id}). */
  fixedEventId?: string;
  fixedEventName?: string | null;
}

export default function LandingSharePanel({
  templateName,
  templateStatus,
  workspaceSlug,
  subdomainEnabled,
  shareUtm,
  landingPageId,
  fixedEventId,
  fixedEventName,
}: LandingSharePanelProps) {
  const [copiedUrl, setCopiedUrl] = useState(false);
  const qrWrapRef = useRef<HTMLDivElement>(null);

  const isPublished = templateStatus === "published";

  const shareUrl = useMemo(() => {
    const customUtm = shareUtm || {};
    const cleaned = Object.fromEntries(
      Object.entries(customUtm).filter(([, v]) => String(v || "").trim()),
    );

    if (fixedEventId) {
      return appendLandingShareUtmParams(
        getPublicShareUrl({
          workspaceSlug,
          subdomainEnabled,
          type: "event",
          id: fixedEventId,
        }),
        {
          eventId: fixedEventId,
          eventName: fixedEventName || "",
          workspaceSlug,
          shareUtm: cleaned,
        },
      );
    }

    if (!landingPageId || !isPublished) return "";

    return appendLandingShareUtmParams(
      getPublicShareUrl({
        workspaceSlug,
        subdomainEnabled,
        type: "lp",
        id: landingPageId,
      }),
      {
        eventId: landingPageId,
        eventName: templateName || "",
        workspaceSlug,
        shareUtm: cleaned,
      },
    );
  }, [
    fixedEventId,
    fixedEventName,
    landingPageId,
    isPublished,
    templateName,
    workspaceSlug,
    subdomainEnabled,
    shareUtm,
  ]);

  const copyUrl = async () => {
    if (!shareUrl) return;
    await navigator.clipboard.writeText(shareUrl);
    setCopiedUrl(true);
    setTimeout(() => setCopiedUrl(false), 2000);
  };

  const downloadQr = () => {
    const canvas = qrWrapRef.current?.querySelector("canvas");
    if (!canvas || !shareUrl) return;
    const url = canvas.toDataURL("image/png");
    const a = document.createElement("a");
    a.href = url;
    a.download = fixedEventId
      ? `event-landing-qr-${fixedEventId}.png`
      : `landing-template-qr-${landingPageId}.png`;
    a.click();
  };

  const linkTitle = fixedEventId ? "Event landing link" : "Landing page link";
  const linkHint = fixedEventId
    ? "Public URL for this event with live event details and registration."
    : "Share this published landing page design. Event-specific URLs are available from each event's Campaign hub.";

  return (
    <div className="min-h-full bg-slate-50">
      <div className="mx-auto max-w-5xl space-y-10 px-6 py-10">
        <header>
          <h2 className="text-lg font-semibold text-gray-900">Share</h2>
          <p className="mt-1 max-w-2xl text-sm text-gray-500">{linkHint}</p>
        </header>

        {!fixedEventId && !isPublished && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-5 py-4 text-sm text-amber-900">
            <span className="font-semibold">Draft template.</span> Set status to
            Published to copy a share link and QR code.
          </div>
        )}

        <div className="grid gap-6 lg:grid-cols-2">
          <section className="space-y-4 rounded-xl border border-gray-200 bg-white p-7 shadow-sm">
            <h3 className="text-base font-semibold text-gray-900">{linkTitle}</h3>
            {!fixedEventId && templateName ? (
              <p className="text-sm font-medium text-gray-900">{templateName}</p>
            ) : null}
            {fixedEventId && fixedEventName ? (
              <p className="text-sm font-medium text-gray-900">{fixedEventName}</p>
            ) : null}
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input
                readOnly
                value={shareUrl}
                className="h-10 flex-1 bg-slate-50 font-mono text-xs"
              />
              <Button
                variant="outline"
                size="sm"
                className="h-10 shrink-0 px-4"
                type="button"
                onClick={copyUrl}
                disabled={!shareUrl}
              >
                {copiedUrl ? (
                  <Check className="h-4 w-4 text-green-600" />
                ) : (
                  <Copy className="h-4 w-4" />
                )}
                <span className="ml-1.5">{copiedUrl ? "Copied" : "Copy"}</span>
              </Button>
            </div>
            <Button
              type="button"
              variant="default"
              className="h-10 gap-2"
              disabled={!shareUrl}
              onClick={() => shareUrl && window.open(shareUrl, "_blank")}
            >
              <ExternalLink className="h-4 w-4" />
              Open in new tab
            </Button>
          </section>

          <section className="rounded-xl border border-gray-200 bg-white p-7 shadow-sm">
            <h3 className="mb-1 text-base font-semibold text-gray-900">QR code</h3>
            <p className="mb-5 text-xs text-gray-500">
              Scan to open the {fixedEventId ? "event landing page" : "landing page"}.
            </p>
            {shareUrl ? (
              <div className="flex flex-wrap items-start gap-6">
                <div
                  ref={qrWrapRef}
                  className="rounded-xl border border-gray-100 bg-white p-4 shadow-inner"
                >
                  <QRCodeCanvas value={shareUrl} size={152} level="H" includeMargin />
                </div>
                <div className="space-y-3 text-xs text-gray-600">
                  <p>Download a PNG for print or social.</p>
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-9 text-xs"
                    type="button"
                    onClick={downloadQr}
                  >
                    Download PNG
                  </Button>
                </div>
              </div>
            ) : (
              <p className="text-sm text-gray-500">
                Publish this template to generate a QR code.
              </p>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
