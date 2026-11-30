// @ts-nocheck
import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import Head from "next/head";
import { cn } from "@/lib/utils";
import {
  mergeSectionProps,
  sectionDomId,
  findLandingSectionForAnchor,
  isSectionHidden,
  type LandingSection,
} from "./landing-section-registry";
import { normaliseSection } from "./landing-section-normalizer";
import { resolveLayoutId } from "./block-catalog";
import { SectionPreviewBlock } from "./landing-editor-section-preview";
import { navOverlapsHero, navReservedHeightClass } from "./landing-site-nav";
import {
  collectLandingFormIds,
  useLandingPreviewLayout,
  type LiveLandingPayload,
} from "./landing-live-helpers";
import { collectLandingFontFamilies } from "./landing-google-fonts";
import { LandingGoogleFontLinks } from "./landing-google-font-links";

const API_URL =
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000/api";

type PublicLandingPageProps = {
  event: Record<string, unknown>;
  shareUrl: string;
  copiedShare: boolean;
  onCopyShare: () => void;
  formSubmitting: boolean;
  formSubmitted: boolean;
  attendeePass?: import("@/lib/attendeePass").AttendeePassInfo | null;
  formRenderKeys?: Record<string, number>;
  formError: string | null;
  onFormSubmit: (formId: string, data: Record<string, unknown>) => void;
};

function normalizeHex(v: unknown, fallback: string): string {
  const s = String(v || "").trim();
  return /^#[0-9A-Fa-f]{6}$/.test(s) ? s : fallback;
}

export default function PublicLandingPage({
  event,
  shareUrl,
  copiedShare,
  onCopyShare,
  formSubmitting,
  formSubmitted,
  attendeePass = null,
  formRenderKeys,
  formError,
  onFormSubmit,
}: PublicLandingPageProps) {
  const doc = (event.landing_document || {}) as Record<string, unknown>;
  const branding = (doc.branding || {}) as Record<string, unknown>;
  const theme = (doc.theme || {}) as Record<string, unknown>;
  const seo = (doc.seo || {}) as Record<string, unknown>;
  const accentHex = normalizeHex(theme.accent_hex, "#4f46e5");
  const pageBg = String(theme.page_bg || "#f4f4f5");

  const sections = useMemo(() => {
    const raw = Array.isArray(doc.sections) ? doc.sections : [];
    return raw.map((sec) => {
      const s = sec as LandingSection;
      return normaliseSection({
        ...s,
        props: mergeSectionProps(s.type, s.props as Record<string, unknown>),
      });
    });
  }, [doc.sections]);

  const visibleSections = useMemo(
    () => {
      const shown = sections.filter((section) => !isSectionHidden(section));
      // The footer always closes the page, wherever it was saved.
      return [
        ...shown.filter((section) => section.type !== "site_footer"),
        ...shown.filter((section) => section.type === "site_footer"),
      ];
    },
    [sections],
  );

  const fallbackFormId = (event.registration_form as { id?: string } | undefined)
    ?.id;
  const formIds = useMemo(
    () => collectLandingFormIds(sections, fallbackFormId),
    [sections, fallbackFormId],
  );

  const [formsById, setFormsById] = useState<Record<string, unknown>>({});

  useEffect(() => {
    if (!formIds.length) {
      setFormsById({});
      return;
    }
    let cancelled = false;
    (async () => {
      const next: Record<string, unknown> = {};
      for (const fid of formIds) {
        if (
          event.registration_form &&
          String((event.registration_form as { id?: string }).id) === String(fid)
        ) {
          next[String(fid)] = event.registration_form;
        }
      }
      await Promise.all(
        formIds.map(async (fid) => {
          if (next[fid]) return;
          try {
            const res = await fetch(`${API_URL}/public/forms/${fid}/`);
            if (res.ok) next[fid] = await res.json();
          } catch {
            /* ignore */
          }
        }),
      );
      if (!cancelled) setFormsById(next);
    })();
    return () => {
      cancelled = true;
    };
  }, [formIds.join(","), event.registration_form]);

  const scrollToAnchor = useCallback(
    (anchorId: string) => {
      const needle = String(anchorId || "").replace(/^#+/, "").trim();
      if (!needle || typeof document === "undefined") return;

      const target = findLandingSectionForAnchor(sections, needle);
      const el = target
        ? document.getElementById(sectionDomId(target.anchor_id, target.id))
        : document.querySelector(`[data-section-type="${needle}"]`);

      if (!el) return;

      el.scrollIntoView({ behavior: "smooth", block: "start" });
      if (typeof window !== "undefined" && window.history?.replaceState) {
        const hash = `#${needle}`;
        window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}${hash}`);
      }
    },
    [sections],
  );

  useEffect(() => {
    if (typeof window === "undefined") return;
    const hash = window.location.hash?.replace(/^#+/, "").trim();
    if (!hash) return;
    const timer = window.setTimeout(() => scrollToAnchor(hash), 150);
    return () => window.clearTimeout(timer);
  }, [sections, scrollToAnchor]);

  const live: LiveLandingPayload = {
    event,
    formsById,
    branding,
    shareUrl,
    onCopyShare,
    copiedShare,
    formSubmitting,
    formSubmitted,
    attendeePass,
    formRenderKeys,
    formError,
    onFormSubmit,
    preferSavedCopy: true,
  };

  const fontFamilies = useMemo(() => collectLandingFontFamilies(sections), [sections]);
  const previewLayout = useLandingPreviewLayout();
  const pageTitle =
    String(seo.meta_title || "").trim() ||
    String(branding.site_title || "").trim() ||
    String(event.name || "Event");
  const metaDescription =
    String(seo.meta_description || "").trim() ||
    String(event.description || "").trim() ||
    `Join us at ${String(event.name || "this event")}`;
  const ogImage = String(seo.og_image_url || "").trim();
  const faviconUrl = String(branding.favicon_url || "").trim();
  const noindex = seo.noindex === true;

  return (
    <div className="min-h-screen antialiased" style={{ backgroundColor: pageBg }}>
      <LandingGoogleFontLinks families={fontFamilies} />
      <Head>
        <title>{pageTitle}</title>
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="description" content={metaDescription} />
        {noindex ? <meta name="robots" content="noindex, nofollow" /> : null}
        <meta property="og:title" content={pageTitle} />
        <meta property="og:description" content={metaDescription} />
        {ogImage ? <meta property="og:image" content={ogImage} /> : null}
        <meta name="twitter:card" content={ogImage ? "summary_large_image" : "summary"} />
        <meta name="twitter:title" content={pageTitle} />
        <meta name="twitter:description" content={metaDescription} />
        {ogImage ? <meta name="twitter:image" content={ogImage} /> : null}
        {faviconUrl ? (
          <link key="icon-svg" rel="icon" href={faviconUrl} />
        ) : null}
        {faviconUrl ? <link key="icon" rel="icon" href={faviconUrl} /> : null}
        {faviconUrl ? (
          <link key="apple-touch-icon" rel="apple-touch-icon" href={faviconUrl} />
        ) : null}
      </Head>

      {visibleSections.map((section, index) => {
        const domId = sectionDomId(section.anchor_id, section.id);
        const prev = visibleSections[index - 1];
        const next = visibleSections[index + 1];
        const navLayout =
          section.type === "site_navigation"
            ? resolveLayoutId("site_navigation", section.props)
            : "";
        const stickyNav =
          section.type === "site_navigation" && section.props?.sticky !== false;
        // Nav floats over a hero right after it ("Over hero" layout or "Overlay hero" switch).
        const navOverlay =
          section.type === "site_navigation" &&
          next?.type === "hero" &&
          navOverlapsHero(section.props);
        // The hero under a floating nav pads its own top so its content clears the bar.
        const navFixed =
          section.type === "hero" &&
          prev?.type === "site_navigation" &&
          navOverlapsHero(prev.props);

        return (
          <Fragment key={section.id}>
            {/* Reserve space for fixed sticky bars so content doesn't jump. */}
            {stickyNav && !navOverlay ? (
              <div className={cn(navReservedHeightClass(navLayout), "w-full shrink-0")} aria-hidden />
            ) : null}
            <div
              id={domId}
              data-section-type={section.type}
              className={cn(
                "scroll-mt-[72px]",
                stickyNav && "fixed inset-x-0 top-0 z-50",
                navOverlay && !stickyNav && "relative z-50 h-0 overflow-visible",
              )}
            >
              <SectionPreviewBlock
                section={section}
                accentHex={accentHex}
                previewLayout={previewLayout}
                scrollToAnchor={scrollToAnchor}
                live={live}
                navFixed={navFixed}
              />
            </div>
          </Fragment>
        );
      })}
    </div>
  );
}
