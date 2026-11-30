"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import PublicLandingPage from "@/components/landing-pages/PublicLandingPage";
import { PageLoader } from "@/components/ui/loader";
import { appendLandingShareUtmParams } from "@/lib/landingShareUrl";

type PublicLandingTemplateClientProps = {
  templateId: string;
  initialPayload: Record<string, unknown> | null;
  shareOrigin: string;
};

export default function PublicLandingTemplateClient({
  templateId,
  initialPayload,
  shareOrigin,
}: PublicLandingTemplateClientProps) {
  const [payload] = useState(initialPayload);
  const [copied, setCopied] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    document.documentElement.classList.add("event-public-scrollable");
    return () => document.documentElement.classList.remove("event-public-scrollable");
  }, []);

  const shareUrl = useMemo(() => {
    const base = shareOrigin ? `${shareOrigin}/lp/${templateId}` : "";
    if (!base) return "";
    const shareUtm =
      payload?.share_utm && typeof payload.share_utm === "object"
        ? (payload.share_utm as Record<string, string>)
        : null;
    return appendLandingShareUtmParams(base, {
      eventId: templateId,
      eventName: String(payload?.template_name || payload?.name || ""),
      shareUtm,
    });
  }, [payload, shareOrigin, templateId]);

  const handleCopyShare = () => {
    if (!shareUrl) return;
    navigator.clipboard.writeText(shareUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleFormSubmit = async () => {
    setFormError(
      "This is a template preview. Assign this landing page to an event to accept registrations.",
    );
  };

  if (!payload || payload.error) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center p-6 text-center">
        <h1 className="text-2xl font-bold text-gray-900">Landing page not found</h1>
        <p className="mt-2 max-w-md text-sm text-gray-600">
          This template may be a draft or has not been published yet.
        </p>
        <Link
          href="/"
          className="mt-8 rounded-xl bg-gray-900 px-6 py-3 text-sm font-medium text-white hover:bg-gray-800"
        >
          Go to Share home
        </Link>
      </div>
    );
  }

  if (!payload.landing_document) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <PageLoader />
      </div>
    );
  }

  return (
    <PublicLandingPage
      event={payload}
      shareUrl={shareUrl}
      copiedShare={copied}
      onCopyShare={handleCopyShare}
      formSubmitting={false}
      formSubmitted={false}
      formRenderKeys={{}}
      formError={formError}
      onFormSubmit={handleFormSubmit}
    />
  );
}
