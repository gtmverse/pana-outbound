import type { Metadata } from "next";
import {
  fetchPublicLandingPage,
  getShareOriginFromRequest,
} from "@/lib/api.server";
import { eventsFavicon } from "@/lib/shareFavicon";
import PublicLandingTemplateClient from "./PublicLandingTemplateClient";

export const dynamic = "force-dynamic";

type PageProps = {
  params: Promise<{ id: string }>;
};

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { id } = await params;
  const result = await fetchPublicLandingPage(id);

  if (!result.ok || !result.data?.name) {
    return { title: "Landing page not found", icons: eventsFavicon };
  }

  const page = result.data;
  const doc = page?.landing_document as Record<string, unknown> | undefined;
  const seo = doc?.seo as Record<string, unknown> | undefined;
  const branding = doc?.branding as Record<string, unknown> | undefined;
  const pageTitle =
    (typeof seo?.meta_title === "string" && seo.meta_title.trim()) ||
    (typeof branding?.site_title === "string" && branding.site_title.trim()) ||
    (typeof page?.template_name === "string" && page.template_name) ||
    page?.name;

  const metaDescription =
    (typeof seo?.meta_description === "string" && seo.meta_description.trim()) ||
    (typeof page?.description === "string" && page.description.trim()) ||
    `Preview ${String(page?.template_name || page?.name || "landing page")}`;

  const faviconUrl =
    typeof branding?.favicon_url === "string" ? branding.favicon_url.trim() : "";

  return {
    title: pageTitle ? `${pageTitle} | Landing` : "Landing page",
    description: metaDescription,
    robots: seo?.noindex ? { index: false, follow: false } : undefined,
    icons: faviconUrl
      ? { icon: [{ url: faviconUrl }], apple: [{ url: faviconUrl }] }
      : eventsFavicon,
  };
}

export default async function PublicLandingTemplatePage({ params }: PageProps) {
  const { id } = await params;
  const [pageResult, shareOrigin] = await Promise.all([
    fetchPublicLandingPage(id),
    getShareOriginFromRequest(),
  ]);
  const payload = pageResult.ok ? pageResult.data : null;

  return (
    <PublicLandingTemplateClient
      templateId={id}
      initialPayload={payload}
      shareOrigin={shareOrigin}
    />
  );
}
