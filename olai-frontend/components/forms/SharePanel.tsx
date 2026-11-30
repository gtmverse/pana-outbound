// @ts-nocheck
import { useRef, useState } from "react";
import { QRCodeCanvas } from "qrcode.react";
import { Copy, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { getPublicShareUrl } from "@/lib/publicShareUrl";
import { appendFormUtmParams } from "@/lib/formShareUrl";
import {
  buildFormEmbedCode,
  getFormEmbedScriptUrl,
} from "@/lib/formEmbedScript";

interface SharePanelProps {
  formId: string;
  formName?: string | null;
  formStatus: string;
  workspaceSlug?: string | null;
  subdomainEnabled?: boolean;
  shareUtm?: Record<string, string> | null;
  defaultEventId?: string | null;
}

function appendEventId(url: string, eventId?: string | null): string {
  if (!eventId) return url;
  try {
    const u = new URL(url);
    u.searchParams.set("event_id", eventId);
    return u.toString();
  } catch {
    const sep = url.includes("?") ? "&" : "?";
    return `${url}${sep}event_id=${encodeURIComponent(eventId)}`;
  }
}

export default function SharePanel({
  formId,
  formName,
  formStatus,
  workspaceSlug,
  subdomainEnabled,
  shareUtm,
  defaultEventId,
}: SharePanelProps) {
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [copiedEmbed, setCopiedEmbed] = useState(false);
  const qrWrapRef = useRef<HTMLDivElement>(null);

  const utmOpts = {
    formId,
    formName,
    workspaceSlug,
    shareUtm,
  };

  const publicUrl = appendEventId(
    appendFormUtmParams(
      getPublicShareUrl({
        workspaceSlug,
        subdomainEnabled,
        type: "form",
        id: formId,
      }),
      utmOpts,
    ),
    defaultEventId,
  );

  const embedUrl = appendEventId(
    appendFormUtmParams(
      getPublicShareUrl({
        workspaceSlug,
        subdomainEnabled,
        type: "form",
        id: formId,
        embed: true,
      }),
      utmOpts,
    ),
    defaultEventId,
  );

  const embedScriptUrl = getFormEmbedScriptUrl({
    workspaceSlug,
    subdomainEnabled,
  });

  const embedCode = buildFormEmbedCode(embedUrl, embedScriptUrl);

  const copyUrl = async () => {
    await navigator.clipboard.writeText(publicUrl);
    setCopiedUrl(true);
    setTimeout(() => setCopiedUrl(false), 2000);
  };

  const copyEmbed = async () => {
    await navigator.clipboard.writeText(embedCode);
    setCopiedEmbed(true);
    setTimeout(() => setCopiedEmbed(false), 2000);
  };

  const isPublished = formStatus === "published";

  const downloadQr = () => {
    const canvas = qrWrapRef.current?.querySelector("canvas");
    if (!canvas) return;
    const url = canvas.toDataURL("image/png");
    const a = document.createElement("a");
    a.href = url;
    a.download = `form-qr-${formId}.png`;
    a.click();
  };

  return (
    <div className="min-h-full bg-slate-50">
      <div className="max-w-3xl mx-auto w-full px-6 py-8 space-y-6">
        <header>
          <h2 className="text-lg font-semibold text-gray-900">Share</h2>
          <p className="mt-1 text-sm text-gray-500">
            Copy a link, QR code, or embed snippet for this form.
          </p>
        </header>

        {!isPublished ? (
          <p className="text-sm text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-4 py-3">
            Publish the form before sharing the public link.
          </p>
        ) : null}

        {!defaultEventId ? (
          <p className="text-sm text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-4 py-3">
            This form isn't linked to an event yet. Submissions from this link/QR won't be
            attributed to a specific event. Set a default event in the form's Settings tab.
          </p>
        ) : null}

        <section className="rounded-xl border border-gray-200 bg-white overflow-hidden">
          <div className="flex items-center justify-between gap-4 px-5 py-4 border-b border-gray-100">
            <h3 className="text-sm font-semibold text-gray-900">Public link</h3>
            <button
              type="button"
              disabled={!isPublished}
              onClick={() => window.open(publicUrl, "_blank")}
              className={cn(
                "text-xs font-medium shrink-0",
                isPublished
                  ? "text-primary hover:underline"
                  : "text-gray-400 cursor-not-allowed",
              )}
            >
              Open in new tab
            </button>
          </div>
          <div className="p-5">
            <div className="flex gap-2">
              <Input
                readOnly
                value={publicUrl}
                className="h-10 text-sm text-gray-900 font-mono bg-slate-50 flex-1 min-w-0"
              />
              <Button
                variant="outline"
                size="sm"
                className="h-10 shrink-0 gap-1.5 px-4"
                type="button"
                onClick={copyUrl}
              >
                {copiedUrl ? (
                  <Check className="w-3.5 h-3.5 text-green-600" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                {copiedUrl ? "Copied" : "Copy"}
              </Button>
            </div>
          </div>
        </section>

        <section className="rounded-xl border border-gray-200 bg-white overflow-hidden">
          <div className="flex items-center justify-between gap-4 px-5 py-4 border-b border-gray-100">
            <h3 className="text-sm font-semibold text-gray-900">Embed</h3>
            <Button
              variant="outline"
              size="sm"
              className="h-8 gap-1.5 shrink-0 text-xs"
              type="button"
              onClick={copyEmbed}
            >
              {copiedEmbed ? (
                <Check className="w-3.5 h-3.5 text-green-600" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              {copiedEmbed ? "Copied" : "Copy code"}
            </Button>
          </div>
          <div className="p-5">
            <pre className="rounded-lg bg-slate-950 text-slate-100 text-xs leading-relaxed p-4 overflow-x-auto whitespace-pre-wrap break-all">
              {embedCode}
            </pre>
          </div>
        </section>

        <section className="rounded-xl border border-gray-200 bg-white overflow-hidden">
          <div className="flex items-center justify-between gap-4 px-5 py-4 border-b border-gray-100">
            <h3 className="text-sm font-semibold text-gray-900">QR code</h3>
            <Button
              variant="outline"
              size="sm"
              className="h-8 text-xs shrink-0"
              type="button"
              onClick={downloadQr}
            >
              Download PNG
            </Button>
          </div>
          <div className="flex justify-center bg-slate-50/60 px-5 py-8">
            <div
              ref={qrWrapRef}
              className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm"
            >
              <QRCodeCanvas value={publicUrl} size={160} level="H" includeMargin />
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
