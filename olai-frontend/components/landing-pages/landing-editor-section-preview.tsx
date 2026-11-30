// @ts-nocheck
/**
 * Canvas previews — restrained typography, generous spacing, event-site polish.
 */
import { createContext, useContext, useEffect, useRef, useState } from "react";
import { QRCodeCanvas } from "qrcode.react";
import {
  Calendar,
  Clock,
  ExternalLink,
  MapPin,
  Building2,
  Menu,
  QrCode,
  Share2,
  ListChecks,
  User,
  Users,
  X,
} from "lucide-react";

import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  formatPublicEventDate,
  formatPublicEventTimeRange,
  resolveRegistrationFormId,
  landingSectionPad,
  landingHeadingText,
  landingBodyText,
  type LiveLandingPayload,
} from "./landing-live-helpers";
import { LandingLiveForm } from "./LandingLiveForm";
import {
  openExternalUrlIfValid,
  safeHttpHref,
} from "@/lib/safeRedirect";
import {
  mergeSectionProps,
  sectionLabel,
  type LandingSection,
  type PreviewLayout,
} from "./landing-section-registry";
import { resolveNavLogoUrl } from "./landing-nav-logo";
import { resolveLayoutId } from "./block-catalog";
import {
  BookDemoPreview,
  BoothPreview,
  ContactPreview,
  CtaBannerPreview,
  FaqPreview,
  GiveawaysPreview,
  MeetingBookingPreview,
  MetricsFooterPreview,
  ResourcesPreview,
  SchedulePreview,
  SpeakersPreview,
  TeamPreview,
  TestimonialsPreview,
  TrustedByPreview,
  WhyMeetUsPreview,
} from "./landing-professional-block-previews";
import {
  lpBadge,
  lpBtnPrimary,
  lpCard,
  lpCardSurface,
  lpEyebrow,
  lpFormSkeleton,
  lpIconTile,
  lpImageFrame,
  lpGlassNav,
  lpGlassNavDark,
  lpNavBoothForest,
  lpNavOverHero,
  lpNavOverHeroBooth,
  lpFadeIn,
  lpNavEnter,
  lpAvatarFallback,
} from "./landing-section-design";
import { normalizeHex, isHexColor, resolveSectionSurface, chosenBlockFill } from "./landing-section-surface";
import {
  resolveHeroPrimaryBtnColor,
  resolveHeroSecondaryBtnClass,
  resolveHeroSecondaryBtnBg,
  resolveHeroSecondaryBtnColor,
  heroKeepsDesignedBackground,
  heroSideImageProp,
  resolveHeroTone,
  resolveHeroVariant,
  type HeroSecondaryBtnStyle,
} from "./landing-hero-helpers";
import { resolveBodyTypography, resolveTitleTypography, withTypographySize } from "./landing-section-typography";
import { editorImageUrl, placeholderImage, resolveLandingImageUrl } from "./landing-placeholder-images";
import { LandingCopyInline } from "./landing-rich-text";
import {
  detailIconFor,
  normalizeDetailTiles,
  resolveDetailLiveValues,
} from "./landing-details-section";

export const LandingPreviewCtx = createContext<{
  previewLayout: PreviewLayout;
  scrollToAnchor?: (anchorId: string) => void;
  live?: LiveLandingPayload | null;
}>({ previewLayout: "desktop" });

const PreviewCtx = LandingPreviewCtx;

export function useLandingPreviewCtx() {
  return useContext(LandingPreviewCtx);
}

function usePreviewCtx() {
  return useLandingPreviewCtx();
}

function colsFor(layout: PreviewLayout): 1 | 2 | 3 {
  if (layout === "desktop") return 3;
  if (layout === "tablet") return 2;
  return 1;
}

function richMediaTwoCol(layout: PreviewLayout): boolean {
  return layout === "tablet" || layout === "desktop";
}

function str(v: unknown): string {
  return v == null ? "" : String(v);
}

/** Trimmed section prop — never inject placeholder copy. */
function propText(v: unknown): string {
  return str(v).trim();
}

/** Use saved copy first; optional live event fallback on the public page only. */
function propOrLive(prop: unknown, liveVal: unknown): string {
  const saved = propText(prop);
  if (saved) return saved;
  return liveVal ? str(liveVal).trim() : "";
}

/** Prefer live event data on the public page so edits sync without republishing. */
function liveOrProp(liveVal: unknown, prop: unknown): string {
  const live = liveVal ? str(liveVal).trim() : "";
  if (live) return live;
  return propText(prop);
}

/** Prefer saved copy in the editor; live event data on the public page. */
function sectionCopy(
  prop: unknown,
  liveVal: unknown,
  live?: LiveLandingPayload | null,
): string {
  if (!live) return propText(prop);
  if (live.preferSavedCopy) return propOrLive(prop, liveVal);
  return liveOrProp(liveVal, prop);
}

/** User color wins. Otherwise keep the layout's original wash. */
function designedWashStyle(p, designedDefault, keepDesigned, designedStyle) {
  const chosen = chosenBlockFill(p, designedDefault);
  if (chosen) return { backgroundColor: chosen };
  if (!keepDesigned) return undefined;
  return designedStyle;
}

function clampOpacity(n: unknown): number {
  const x = Number(n);
  if (Number.isFinite(x)) return Math.min(100, Math.max(0, x));
  return 50;
}

export function SectionPreviewBlock({
  section,
  accentHex = "#4f46e5",
  className,
  previewLayout = "desktop",
  scrollToAnchor,
  live = null,
  pullUnderNav = false,
  navFixed = false,
}: {
  section: LandingSection;
  accentHex?: string;
  className?: string;
  previewLayout?: PreviewLayout;
  scrollToAnchor?: (anchorId: string) => void;
  live?: LiveLandingPayload | null;
  /** When the previous block is Over-hero nav, pull this hero up underneath. */
  pullUnderNav?: boolean;
  /** Sticky over-hero nav is fixed — hero should pad content, not negative-margin. */
  navFixed?: boolean;
}) {
  const p = {
    ...mergeSectionProps(section.type, section.props),
    ...(pullUnderNav ? { pullUnderNav: true } : {}),
    ...(navFixed ? { navFixed: true } : {}),
  };

  let inner;
  switch (section.type) {
    case "site_navigation":
      inner = <SiteNavPreview accentHex={accentHex} p={p} className={className} />;
      break;
    case "venue":
      inner = <VenuePreview accentHex={accentHex} p={p} className={className} />;
      break;
    case "contact":
      inner = <ContactPreview accentHex={accentHex} p={p} className={className} />;
      break;
    case "hero":
      inner = <HeroPreview accentHex={accentHex} p={p} className={className} />;
      break;
    case "details":
      inner = <DetailsPreview p={p} accentHex={accentHex} className={className} />;
      break;
    case "stats":
      inner = <StatsPreview p={p} accentHex={accentHex} className={className} />;
      break;
    case "about":
      inner = <AboutPreview p={p} className={className} />;
      break;
    case "registration":
      inner = <RegistrationPreview p={p} accentHex={accentHex} className={className} />;
      break;
    case "attendees":
      inner = <AttendeesPreview p={p} className={className} />;
      break;
    case "share":
      inner = <SharePreview p={p} accentHex={accentHex} className={className} />;
      break;
    case "text":
      inner = <TextPreview p={p} className={className} />;
      break;
    case "media_text":
      inner = <MediaTextPreview p={p} accentHex={accentHex} className={className} />;
      break;
    case "media_text_list":
      inner = <MediaTextListPreview p={p} accentHex={accentHex} className={className} />;
      break;
    case "testimonials":
      inner = <TestimonialsPreview p={p} accentHex={accentHex} className={className} />;
      break;
    case "list":
      inner = <FeatureListPreview p={p} accentHex={accentHex} className={className} />;
      break;
    case "embed":
      inner = <EmbedPreview p={p} className={className} />;
      break;
    case "cta_banner":
      inner = <CtaBannerPreview p={p} accentHex={accentHex} className={className} />;
      break;
    case "faq":
      inner = <FaqPreview p={p} accentHex={accentHex} className={className} />;
      break;
    case "book_demo":
      inner = <BookDemoPreview p={p} accentHex={accentHex} className={className} />;
      break;
    case "trusted_by":
      inner = <TrustedByPreview p={p} accentHex={accentHex} className={className} />;
      break;
    case "why_meet_us":
      inner = <WhyMeetUsPreview p={p} accentHex={accentHex} className={className} />;
      break;
    case "team":
      inner = <TeamPreview p={p} accentHex={accentHex} className={className} />;
      break;
    case "meeting_booking":
      inner = <MeetingBookingPreview p={p} accentHex={accentHex} className={className} />;
      break;
    case "speakers":
      inner = <SpeakersPreview p={p} accentHex={accentHex} className={className} />;
      break;
    case "booth":
      inner = <BoothPreview p={p} accentHex={accentHex} className={className} />;
      break;
    case "schedule":
      inner = <SchedulePreview p={p} accentHex={accentHex} className={className} />;
      break;
    case "giveaways":
      inner = <GiveawaysPreview p={p} accentHex={accentHex} className={className} />;
      break;
    case "resources":
      inner = <ResourcesPreview p={p} accentHex={accentHex} className={className} />;
      break;
    case "metrics_footer":
      inner = <MetricsFooterPreview p={p} accentHex={accentHex} className={className} />;
      break;
    default:
      inner = (
        <div className={cn("bg-white", landingSectionPad(previewLayout), className)}>
          <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-zinc-400">
            {sectionLabel(section.type)}
          </p>
          <p className="mt-2 text-sm leading-relaxed text-zinc-600">Custom block</p>
        </div>
      );
  }

  return (
    <PreviewCtx.Provider value={{ previewLayout, scrollToAnchor, live }}>
      {inner}
    </PreviewCtx.Provider>
  );
}

function SiteNavPreview({
  p,
  accentHex,
  className,
}: {
  p: Record<string, unknown>;
  accentHex: string;
  className?: string;
}) {
  const { previewLayout, scrollToAnchor, live } = usePreviewCtx();
  const ev = live?.event;
  const layoutId = resolveLayoutId("site_navigation", p);
  const isOverHero = layoutId === "transparent_over_hero";
  const isLight = !isOverHero && str(p.variant) === "light";
  const sticky = p.sticky !== false;
  const navLogoVariant = isOverHero || !isLight ? "dark" : "light";
  const companyLogoUrl =
    str(live?.event?.company_logo_url) ||
    str(live?.workspaceLogoUrl) ||
    "";
  const logoUrl = resolveNavLogoUrl({
    sectionLogoUrl: p.logo_url,
    companyLogoUrl,
    navVariant: navLogoVariant,
  });
  const logoText = sectionCopy(p.logo_text, ev?.name, live);
  const ctaLabel = str(p.cta_label).trim();
  const links = Array.isArray(p.links) ? p.links : [];
  const isMobile = previewLayout === "mobile";
  const [menuOpen, setMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const navRef = useRef(null);
  const customBg = str(p.backgroundColor).trim();
  const customText = str(p.text_color).trim();
  const navTheme = str(p.nav_theme).trim();
  const isBoothGreenNav = navTheme === "booth_green";
  const boothForestGreen = "#0d2818";
  // Custom background applies to classic and over-hero layouts.
  const resolvedBg = isHexColor(customBg)
    ? customBg
    : !isOverHero && isBoothGreenNav
      ? boothForestGreen
      : "";
  const ctaBg = isHexColor(str(p.cta_color)) ? str(p.cta_color).trim() : accentHex;
  const hasEffectiveBg = isHexColor(resolvedBg);
  const overHeroScrolled = isOverHero && sticky && scrolled;

  useEffect(() => {
    setMenuOpen(false);
  }, [previewLayout]);

  useEffect(() => {
    if (!sticky) {
      setScrolled(false);
      return;
    }
    const el = navRef.current;
    if (!el || typeof window === "undefined") return;

    const scrollParent = (() => {
      let node = el.parentElement;
      while (node && node !== document.body) {
        const { overflowY } = window.getComputedStyle(node);
        if (overflowY === "auto" || overflowY === "scroll" || overflowY === "overlay") {
          return node;
        }
        node = node.parentElement;
      }
      return null;
    })();

    const readScroll = () => {
      const y = scrollParent ? scrollParent.scrollTop : window.scrollY || window.pageYOffset || 0;
      setScrolled(y > 8);
    };

    readScroll();
    const target = scrollParent || window;
    target.addEventListener("scroll", readScroll, { passive: true });
    return () => target.removeEventListener("scroll", readScroll);
  }, [sticky]);

  const visibleLinks = links
    .map((link) => (typeof link === "object" && link ? link : {}))
    .filter((row) => str(row.label).trim());

  const handleLink = (e, link, closeMenu = false) => {
    e.preventDefault();
    e.stopPropagation();
    const ext = str(link?.external_url).trim();
    if (ext) {
      if (openExternalUrlIfValid(ext)) {
        if (closeMenu) setMenuOpen(false);
      }
      return;
    }
    const aid = str(link?.anchor_id).trim();
    if (aid && scrollToAnchor) scrollToAnchor(aid);
    if (closeMenu) setMenuOpen(false);
  };

  const handleCta = (e, closeMenu = false) => {
    e.preventDefault();
    e.stopPropagation();
    const ext = str(p.cta_external_url).trim();
    if (ext) {
      if (openExternalUrlIfValid(ext)) {
        if (closeMenu) setMenuOpen(false);
      }
      return;
    }
    const aid = str(p.cta_anchor_id).trim();
    if (aid && scrollToAnchor) scrollToAnchor(aid);
    if (closeMenu) setMenuOpen(false);
  };

  const linkTextColor = isHexColor(customText) ? customText : undefined;
  const useLightLinks = isOverHero || !isLight;
  const linkBtnClass = cn(
    "rounded-md px-3 py-2 text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40",
    !linkTextColor &&
      (useLightLinks
        ? "text-white/90 hover:bg-white/10 hover:text-white"
        : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"),
  );

  const logoNode = logoUrl ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={logoUrl} alt={logoText || "Logo"} className="h-8 w-auto max-w-[160px] object-contain" />
  ) : logoText ? (
    <span
      className={cn(
        "truncate text-sm font-semibold tracking-tight",
        !linkTextColor && (useLightLinks ? "text-white" : "text-zinc-900"),
      )}
      style={linkTextColor ? { color: linkTextColor } : undefined}
    >
      <LandingCopyInline value={logoText} />
    </span>
  ) : null;

  const renderNavLink = (row: Record<string, unknown>, i: number, mobileMenu = false) => {
    const label = str(row.label).trim();
    const asButton = str(row.style) === "button";
    const onClick = (e: React.MouseEvent) => handleLink(e, row, mobileMenu);

    if (asButton) {
      return (
        <button
          key={i}
          type="button"
          onClick={onClick}
          className={cn(
            lpBtnPrimary,
            "h-8 shrink-0 px-3.5 text-[13px] shadow-none",
            mobileMenu && "h-10 w-full justify-center",
          )}
          style={{ backgroundColor: ctaBg }}
        >
          {label}
        </button>
      );
    }

    return (
      <button
        key={i}
        type="button"
        onClick={onClick}
        className={cn(linkBtnClass, mobileMenu && "w-full px-3 py-2.5 text-left text-[15px]")}
        style={linkTextColor ? { color: linkTextColor } : undefined}
      >
        {label}
      </button>
    );
  };

  const ctaNode = ctaLabel ? (
    <button
      type="button"
      onClick={handleCta}
      className={cn(lpBtnPrimary, "h-9 shrink-0 px-4 text-[13px] shadow-none")}
      style={{ backgroundColor: ctaBg }}
    >
      {ctaLabel}
    </button>
  ) : null;

  const navSurfaceClass = hasEffectiveBg
    ? cn(
        isBoothGreenNav || !isLight ? "text-white" : "",
        sticky && scrolled && "shadow-md",
      )
    : isOverHero
      ? cn(
          isBoothGreenNav ? lpNavOverHeroBooth : lpNavOverHero,
          overHeroScrolled && "shadow-md backdrop-blur-lg",
        )
      : isLight
        ? cn(lpGlassNav, sticky && scrolled && "shadow-md")
        : isBoothGreenNav
          ? cn(lpNavBoothForest, sticky && scrolled && "shadow-md")
          : cn(lpGlassNavDark, sticky && scrolled && "shadow-md");

  const navSurfaceStyle: React.CSSProperties | undefined = hasEffectiveBg
    ? { backgroundColor: resolvedBg }
    : undefined;

  const mobileMenuSurfaceClass = hasEffectiveBg
    ? "border-t border-white/10"
    : isOverHero || !isLight
      ? isBoothGreenNav
        ? "border-white/10 bg-[#0d2818]"
        : "border-white/10 bg-[#0a1220]"
      : "border-zinc-200 bg-white";

  const mobileMenuStyle: React.CSSProperties | undefined = hasEffectiveBg
    ? { backgroundColor: resolvedBg }
    : undefined;

  return (
    <nav
      ref={navRef}
      className={cn(
        "relative z-30 w-full border-0 outline-none ring-0",
        navSurfaceClass,
        lpNavEnter,
        className,
      )}
      style={navSurfaceStyle}
      data-lp-sticky={sticky ? "true" : "false"}
    >
      <div
        className={cn(
          "mx-auto grid max-w-6xl min-h-[56px] items-center gap-4 py-2",
          isMobile ? "grid-cols-[1fr_auto] px-5" : "grid-cols-[1fr_auto_1fr] px-8 lg:px-10",
        )}
      >
        <div className="flex min-w-0 items-center justify-self-start">{logoNode}</div>

        {isMobile ? (
          <button
            type="button"
            onClick={() => setMenuOpen((open) => !open)}
            className={cn(
              "inline-flex h-9 w-9 shrink-0 items-center justify-center justify-self-end rounded-md transition-colors",
              linkTextColor
                ? "hover:bg-black/5"
                : useLightLinks
                  ? "text-white hover:bg-white/10"
                  : "text-zinc-800 hover:bg-zinc-100",
            )}
            style={linkTextColor ? { color: linkTextColor } : undefined}
            aria-expanded={menuOpen}
            aria-label={menuOpen ? "Close menu" : "Open menu"}
          >
            {menuOpen ? <X className="h-5 w-5" aria-hidden /> : <Menu className="h-5 w-5" aria-hidden />}
          </button>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-center gap-1 justify-self-center sm:gap-2">
              {visibleLinks.map((row, i) => renderNavLink(row, i))}
            </div>
            <div className="flex items-center justify-self-end">{ctaNode}</div>
          </>
        )}
      </div>

      {isMobile && menuOpen ? (
        <div className={cn("px-5 pb-4 pt-2", mobileMenuSurfaceClass)} style={mobileMenuStyle}>
          <div className="flex flex-col gap-1">
            {visibleLinks.map((row, i) => renderNavLink(row, i, true))}
          </div>
          {ctaLabel ? (
            <button
              type="button"
              onClick={(e) => handleCta(e, true)}
              className="mt-3 inline-flex w-full items-center justify-center rounded-lg px-4 py-2.5 text-sm font-semibold text-white"
              style={{ backgroundColor: ctaBg }}
            >
              {ctaLabel}
            </button>
          ) : null}
        </div>
      ) : null}
    </nav>
  );
}

function VenuePreview({
  p,
  accentHex,
  className,
}: {
  p: Record<string, unknown>;
  accentHex: string;
  className?: string;
}) {
  const { previewLayout, live } = usePreviewCtx();
  const ev = live?.event;
  const stack = previewLayout === "mobile";
  const layoutId = str(p.layout).trim();
  const isDetailsWithPhoto = layoutId === "details_with_photo";
  const isVenueMapSplit = layoutId === "venue_map_split";
  const isConferenceVenueCard = layoutId === "conference_venue_card";
  const imgUrl = editorImageUrl(
    p.image_url,
    isDetailsWithPhoto ? "executiveDinnerVenue" : "venue",
    { live },
  );
  const mapUrl = str(p.map_embed_url).trim();
  const mapOk = /^https:\/\//i.test(mapUrl);
  const address = sectionCopy(
    p.address,
    [ev?.venue_name, ev?.address, ev?.city, ev?.state, ev?.country]
      .filter(Boolean)
      .map(String)
      .join(", "),
    live,
  );
  const directionsUrl = safeHttpHref(
    sectionCopy(p.directions_url, ev?.map_link, live),
  );
  const title = sectionCopy(p.title, ev?.venue_name, live);
  const subtitle = propText(p.subtitle);
  const ctaLabel = propText(p.cta_label);
  const surface = resolveSectionSurface(p, { white: "bg-white" }, "white");
  const titleTypo = resolveTitleTypography(p);
  const bodyTypo = resolveBodyTypography(p, { defaultColorClass: "text-zinc-500" });
  const titleClass = isDetailsWithPhoto
    ? cn("text-[11px] font-semibold uppercase tracking-[0.22em] text-zinc-500", titleTypo.sizeClassName)
    : titleTypo.className;
  const titleStyle = titleTypo.style;

  if (isConferenceVenueCard) {
    const amenities = Array.isArray(p.amenities) ? p.amenities : [];
    const venuePhoto = editorImageUrl(p.image_url, "venue", { live });
    return (
      <div className={cn(surface.className, className)} style={surface.style}>
        <div className={cn("mx-auto max-w-5xl", landingSectionPad(previewLayout))}>
          {title ? (
            <p
              {...withTypographySize(
                titleTypo,
                "mb-8 text-[11px] font-semibold uppercase tracking-[0.22em]",
                { color: accentHex },
              )}
            >
              <LandingCopyInline value={title} />
            </p>
          ) : null}
          <div className={cn(lpCardSurface, "overflow-hidden p-0")}>
            {venuePhoto ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={venuePhoto} alt="" className="aspect-[16/9] w-full object-cover" />
            ) : (
              <div className="flex aspect-[16/9] items-center justify-center bg-zinc-100 text-sm text-zinc-400">
                Venue photo
              </div>
            )}
            <div className="space-y-4 p-6 sm:p-8">
              {subtitle ? (
                <p {...withTypographySize(bodyTypo, "text-xl font-semibold text-zinc-900 sm:text-2xl")}><LandingCopyInline value={subtitle} /></p>
              ) : null}
              {address ? (
                <p className={cn("text-[15px] leading-relaxed", bodyTypo.className)} style={bodyTypo.style}>
                  <LandingCopyInline value={address} />
                </p>
              ) : null}
              {directionsUrl && ctaLabel ? (
                <a
                  href={directionsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-sm font-semibold transition-opacity hover:opacity-80"
                  style={{ color: accentHex }}
                >
                  {ctaLabel}
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              ) : ctaLabel ? (
                <span
                  className="inline-flex items-center gap-1.5 text-sm font-semibold"
                  style={{ color: accentHex }}
                >
                  {ctaLabel}
                  <ExternalLink className="h-3.5 w-3.5" />
                </span>
              ) : null}
              {amenities.length ? (
                <div className="flex flex-wrap gap-4 pt-2">
                  {amenities.map((it, i) => {
                    const row = typeof it === "object" && it ? it : {};
                    return (
                      <span key={i} className="inline-flex items-center gap-2 text-sm text-zinc-600">
                        <MapPin className="h-4 w-4 shrink-0" style={{ color: accentHex }} aria-hidden />
                        <LandingCopyInline value={propText(row.title)} />
                      </span>
                    );
                  })}
                </div>
              ) : null}
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (isVenueMapSplit) {
    return (
      <div className={cn(surface.className, className)} style={surface.style}>
        <div className={cn("mx-auto max-w-5xl", landingSectionPad(previewLayout))}>
          <div className={cn("gap-10", stack ? "flex flex-col" : "grid grid-cols-2 items-start")}>
            <div className="min-w-0 space-y-4">
              {title ? (
                <p
                  {...withTypographySize(
                    titleTypo,
                    "text-[11px] font-semibold uppercase tracking-[0.22em]",
                    { color: accentHex },
                  )}
                >
                  <LandingCopyInline value={title} />
                </p>
              ) : null}
              {subtitle ? (
                <p {...withTypographySize(bodyTypo, "text-xl font-semibold text-zinc-900 sm:text-2xl")}><LandingCopyInline value={subtitle} /></p>
              ) : null}
              {address ? (
                <p className={cn("text-[15px] leading-relaxed", bodyTypo.className)} style={bodyTypo.style}>
                  <LandingCopyInline value={address} />
                </p>
              ) : null}
              {directionsUrl && ctaLabel ? (
                <a
                  href={directionsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#2563EB] transition-opacity hover:opacity-80"
                >
                  {ctaLabel}
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              ) : ctaLabel ? (
                <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#2563EB]">
                  {ctaLabel}
                  <ExternalLink className="h-3.5 w-3.5" />
                </span>
              ) : null}
            </div>
            <div className="min-w-0">
              {mapOk ? (
                <iframe
                  title="Map preview"
                  src={mapUrl}
                  className={cn(lpImageFrame, "aspect-square h-auto w-full max-w-[320px] bg-zinc-100")}
                  loading="lazy"
                  referrerPolicy="no-referrer-when-downgrade"
                />
              ) : (
                <div
                  className={cn(
                    lpImageFrame,
                    "flex aspect-square max-w-[320px] items-center justify-center bg-zinc-50 text-sm text-zinc-400",
                  )}
                >
                  <MapPin className="mr-2 h-4 w-4" />
                  Map embed
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (isDetailsWithPhoto) {
    const directionsUrl = safeHttpHref(
      sectionCopy(p.directions_url, ev?.map_link, live),
    );
    return (
      <div className={cn(surface.className, className)} style={surface.style}>
        <div className={cn("mx-auto max-w-5xl", landingSectionPad(previewLayout))}>
          {title ? (
            <h3 className={titleClass} style={titleStyle}>
              <LandingCopyInline value={title} />
            </h3>
          ) : null}
          <div className={cn("mt-10 gap-10", stack ? "flex flex-col" : "grid grid-cols-2 items-center")}>
            <div className="min-w-0 space-y-4">
              {subtitle ? (
                <p {...withTypographySize(bodyTypo, "text-xl font-semibold text-zinc-900 sm:text-2xl")}><LandingCopyInline value={subtitle} /></p>
              ) : null}
              {address ? (
                <p className={cn("text-[15px] leading-relaxed", bodyTypo.className)} style={bodyTypo.style}>
                  <LandingCopyInline value={address} />
                </p>
              ) : null}
              {directionsUrl && ctaLabel ? (
                <a
                  href={directionsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-sm font-semibold"
                  style={{ color: accentHex }}
                >
                  {ctaLabel}
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              ) : ctaLabel ? (
                <span
                  className="inline-flex items-center gap-1.5 text-sm font-semibold"
                  style={{ color: accentHex }}
                >
                  {ctaLabel}
                  <ExternalLink className="h-3.5 w-3.5" />
                </span>
              ) : null}
            </div>
            <div className={cn(lpImageFrame, "aspect-[4/3] w-full overflow-hidden")}>
              {imgUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={imgUrl} alt="" className="h-full w-full object-cover" />
              ) : (
                <div className="flex h-full min-h-[220px] items-center justify-center bg-zinc-100 text-sm text-zinc-400">
                  Venue photo
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={cn(surface.className, className)} style={surface.style}>
      <div className={cn("mx-auto max-w-5xl", landingSectionPad(previewLayout))}>
        {title ? (
          <h3 className={titleTypo.className} style={titleTypo.style}>
            <LandingCopyInline value={title} />
          </h3>
        ) : null}
        {subtitle ? (
          <p className={cn(bodyTypo.className, title ? "mt-3" : "")} style={bodyTypo.style}>
            <LandingCopyInline value={subtitle} />
          </p>
        ) : null}
        <div className={cn("mt-10 gap-10", stack ? "flex flex-col" : "grid grid-cols-2 items-start")}>
          <div className="min-w-0 space-y-5">
            <div className={cn(lpImageFrame, stack ? "aspect-[16/10]" : "aspect-[4/3]")}>
              {imgUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={imgUrl} alt="" className="h-full w-full object-cover" />
              ) : (
                <div className="flex h-full min-h-[180px] w-full flex-col items-center justify-center gap-2 bg-gradient-to-br from-zinc-100 to-zinc-50 text-xs text-zinc-400">
                  <MapPin className="h-10 w-10 opacity-30" />
                  Venue photo
                </div>
              )}
            </div>
            {address ? (
              <div className={cn(lpCardSurface, "flex gap-4 p-5")}>
                <Building2 className="mt-0.5 h-5 w-5 shrink-0 text-zinc-400" />
                <div>
                  <p className="text-sm font-semibold text-zinc-900">Address</p>
                  <p className="mt-1 text-sm leading-relaxed text-zinc-600"><LandingCopyInline value={address} /></p>
                  {directionsUrl && ctaLabel ? (
                    <a
                      href={directionsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-3 inline-flex items-center gap-1 text-sm font-semibold"
                      style={{ color: accentHex }}
                    >
                      {ctaLabel}
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  ) : ctaLabel && !directionsUrl ? (
                    <span
                      className="mt-3 inline-flex items-center gap-1 text-sm font-semibold"
                      style={{ color: accentHex }}
                    >
                      {ctaLabel}
                      <ExternalLink className="h-3.5 w-3.5" />
                    </span>
                  ) : null}
                </div>
              </div>
            ) : null}
          </div>
          <div className="min-w-0">
            {mapOk ? (
              <iframe
                title="Map preview"
                src={mapUrl}
                className={cn(lpImageFrame, "h-[280px] w-full bg-zinc-100")}
                loading="lazy"
                referrerPolicy="no-referrer-when-downgrade"
              />
            ) : (
              <div
                className={cn(
                  lpImageFrame,
                  "flex h-[240px] items-center justify-center bg-zinc-50 text-sm text-zinc-400",
                )}
              >
                Map embed
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function StandardHeroBackground({
  p,
  variant,
  imageUrl,
  solidFallback = "#0f172a",
}: {
  p: Record<string, unknown>;
  variant: string;
  imageUrl: string;
  solidFallback?: string;
}) {
  const ov = clampOpacity(p.overlayOpacity);
  if (variant === "image") {
    return (
      <>
        {imageUrl ? (
          <div
            className="absolute inset-0 bg-cover bg-center"
            style={{ backgroundImage: `url(${imageUrl})` }}
          />
        ) : (
          <div className="absolute inset-0 bg-zinc-950" />
        )}
        <div className="absolute inset-0 bg-zinc-950" style={{ opacity: ov / 100 }} />
      </>
    );
  }
  if (variant === "solid") {
    return (
      <div
        className="absolute inset-0"
        style={{ backgroundColor: normalizeHex(p.solidColor, solidFallback) }}
      />
    );
  }
  const gradFrom = normalizeHex(p.gradientFrom, "#0f172a");
  const gradVia = normalizeHex(p.gradientVia, "#4c1d95");
  const gradTo = normalizeHex(p.gradientTo, "#312e81");
  return (
    <>
      <div
        className="absolute inset-0"
        style={{ backgroundImage: `linear-gradient(135deg, ${gradFrom}, ${gradVia}, ${gradTo})` }}
      />
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,rgba(255,255,255,0.08),transparent_55%)]" />
    </>
  );
}

function splitColumnImage(
  p: Record<string, unknown>,
  placeholder: Parameters<typeof editorImageUrl>[1],
  live: unknown,
): string {
  return editorImageUrl(heroSideImageProp(p), placeholder, { live: !!live });
}

function photoBackgroundImage(
  p: Record<string, unknown>,
  live: Parameters<typeof sectionCopy>[2],
  ev: { cover_image?: unknown } | null | undefined,
): string {
  return (
    sectionCopy(p.backgroundImageUrl, ev?.cover_image, live) ||
    editorImageUrl("", "hero", { live: !!live })
  );
}

function SpeakerSpotlightHero({
  p,
  accentHex,
  className,
}: {
  p: Record<string, unknown>;
  accentHex: string;
  className?: string;
}) {
  const { previewLayout, scrollToAnchor, live } = usePreviewCtx();
  const ev = live?.event;
  const stack = previewLayout === "mobile" || previewLayout === "tablet";
  const accent = normalizeHex(accentHex, "#5D3FD3");
  const bgUrl = splitColumnImage(p, "speakerHeadshot", live);
  const photoBg = photoBackgroundImage(p, live, ev);
  const badge =
    p.showBadge === false ? null : sectionCopy(p.badgeText, ev?.event_type_name, live) || "Speaking at";
  const headline = landingHeadingText(p.headline, ev?.name);
  const sessionTitle = landingBodyText(p.subheadline);
  const sessionDate = sectionCopy(
    p.sessionDate,
    formatPublicEventDate(ev?.start_date),
    live,
  );
  const sessionTime = sectionCopy(
    p.sessionTime,
    formatPublicEventTimeRange(ev),
    live,
  );
  const sessionLocation = sectionCopy(
    p.sessionLocation,
    propText(ev?.venue_name) || propText(ev?.address),
    live,
  );
  const primaryCta = propText(p.primaryCtaText) || "Reserve your seat";
  const primaryAnchor = str(p.primaryCtaAnchor).trim() || "cta-banner";
  const primaryBtnColor = resolveHeroPrimaryBtnColor(p, accentHex);

  const scrollCta = (e: React.MouseEvent) => {
    if (!live) return;
    e.preventDefault();
    scrollToAnchor?.(primaryAnchor);
  };

  const metaItems = [
    sessionDate ? { icon: Calendar, text: sessionDate } : null,
    sessionTime ? { icon: Clock, text: sessionTime } : null,
    sessionLocation ? { icon: MapPin, text: sessionLocation } : null,
  ].filter(Boolean) as { icon: typeof Calendar; text: string }[];

  const heroBg = normalizeHex(p.solidColor, "#F3EFFF");
  const bgVariant = resolveHeroVariant("speaker_spotlight", p);
  const keepDesignedBg = heroKeepsDesignedBackground("speaker_spotlight", bgVariant);
  const tone = resolveHeroTone(p, "speaker_spotlight", bgVariant);

  return (
    <div
      className={cn(
        "relative overflow-hidden",
        keepDesignedBg || tone === "light" ? "text-zinc-900" : "text-white",
        lpFadeIn,
        className,
      )}
      style={designedWashStyle(
        p,
        "#F3EFFF",
        keepDesignedBg,
        { background: `linear-gradient(135deg, #FAF8FF 0%, ${heroBg} 42%, #EDE5FF 100%)` },
      )}
    >
      {keepDesignedBg ? null : (
        <StandardHeroBackground p={p} variant={bgVariant} imageUrl={photoBg} solidFallback={heroBg} />
      )}
      <div
        className="pointer-events-none absolute -left-24 top-8 h-72 w-72 rounded-full opacity-40"
        style={{ background: `radial-gradient(circle, ${accent}22 0%, transparent 70%)` }}
      />
      <div
        className="pointer-events-none absolute left-[38%] top-0 h-56 w-56 rounded-full opacity-30"
        style={{ background: `radial-gradient(circle, ${accent}18 0%, transparent 68%)` }}
      />
      <div
        className="pointer-events-none absolute -right-20 bottom-0 h-96 w-96 rounded-full opacity-35"
        style={{ background: `radial-gradient(circle, ${accent}20 0%, transparent 72%)` }}
      />
      <div
        className="pointer-events-none absolute right-0 top-0 h-full w-[42%] opacity-30"
        style={{
          backgroundImage: "radial-gradient(circle, rgba(255,255,255,0.9) 1.5px, transparent 1.5px)",
          backgroundSize: "20px 20px",
        }}
      />
      <div
        className={cn(
          "relative z-[1] mx-auto flex min-h-[440px] w-full max-w-6xl sm:min-h-[520px]",
          stack
            ? "flex-col px-6 py-14"
            : "grid grid-cols-2 items-center gap-12 px-10 pb-14 pt-16 lg:gap-16",
        )}
      >
        <div className="flex flex-col justify-center text-left">
          {badge ? (
            <span
              className="mb-4 inline-flex w-fit rounded-full px-3.5 py-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-white"
              style={{ backgroundColor: accent }}
            >
              <LandingCopyInline value={badge} />
            </span>
          ) : null}
          {headline ? (
            <h1
              {...withTypographySize(
                resolveTitleTypography(p, { variant: "hero" }),
                "max-w-xl text-[2rem] font-semibold leading-[1.12] tracking-tight text-[#1A1A1A] sm:text-[2.35rem]",
              )}
            >
              <LandingCopyInline value={headline} />
            </h1>
          ) : null}
          {sessionTitle ? (
            <p
              {...withTypographySize(
                resolveBodyTypography(p, { variant: "hero" }),
                "mt-3 max-w-xl text-lg font-medium leading-snug sm:text-xl",
                { color: accent },
              )}
            >
              {sessionTitle}
            </p>
          ) : null}
          {metaItems.length ? (
            <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-zinc-700">
              {metaItems.map(({ icon: Icon, text }, i) => (
                <span key={i} className="inline-flex items-center gap-2">
                  <Icon className="h-4 w-4 shrink-0 text-[#1A1A1A]" aria-hidden />
                  <LandingCopyInline value={text} />
                </span>
              ))}
            </div>
          ) : null}
          {primaryCta ? (
            <div className="mt-8">
              {live ? (
                <button
                  type="button"
                  onClick={scrollCta}
                  className={lpBtnPrimary}
                  style={{ backgroundColor: primaryBtnColor }}
                >
                  {primaryCta}
                </button>
              ) : (
                <span className={lpBtnPrimary} style={{ backgroundColor: primaryBtnColor }}>
                  {primaryCta}
                </span>
              )}
            </div>
          ) : null}
        </div>
        <div
          className={cn(
            "relative overflow-hidden rounded-2xl",
            stack ? "mt-10 aspect-square w-full max-w-md" : "min-h-[360px]",
          )}
          style={{
            background: `linear-gradient(135deg, ${accent}22 0%, ${accent}44 50%, ${accent}22 100%)`,
          }}
        >
          <div
            className="pointer-events-none absolute inset-0 opacity-40"
            style={{
              backgroundImage: "radial-gradient(circle, rgba(255,255,255,0.35) 1px, transparent 1px)",
              backgroundSize: "18px 18px",
            }}
          />
          <div className="relative flex h-full items-end justify-center p-6 sm:p-8">
            {bgUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={bgUrl}
                alt=""
                className="max-h-[92%] w-auto max-w-full object-contain drop-shadow-xl"
              />
            ) : (
              <div className="flex h-48 w-48 items-center justify-center rounded-full bg-white/30 text-sm text-zinc-500">
                Speaker photo
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function ProductLaunchHubHero({
  p,
  accentHex,
  className,
}: {
  p: Record<string, unknown>;
  accentHex: string;
  className?: string;
}) {
  const { previewLayout, scrollToAnchor, live } = usePreviewCtx();
  const ev = live?.event;
  const stack = previewLayout === "mobile" || previewLayout === "tablet";
  const accent = normalizeHex(accentHex, "#F97316");
  const heroBg = normalizeHex(p.solidColor, "#FBF9F7");
  const bgVariant = resolveHeroVariant("product_launch_hub", p);
  const keepDesignedBg = heroKeepsDesignedBackground("product_launch_hub", bgVariant);
  const tone = resolveHeroTone(p, "product_launch_hub", bgVariant);
  const bgUrl = splitColumnImage(p, "productDashboard", live);
  const photoBg = photoBackgroundImage(p, live, ev);
  const badge =
    p.showBadge === false ? null : sectionCopy(p.badgeText, ev?.event_type_name, live) || "Launching at";
  const headline = landingHeadingText(p.headline, ev?.name);
  const sub = landingBodyText(p.subheadline);
  const primaryCta = propText(p.primaryCtaText) || "Get early access";
  const secondaryCta = propText(p.secondaryCtaText) || "See it in action";
  const primaryAnchor = str(p.primaryCtaAnchor).trim() || "schedule";
  const secondaryAnchor = str(p.secondaryCtaAnchor).trim() || "the-solution";
  const primaryBtnColor = resolveHeroPrimaryBtnColor(p, accentHex);

  const scrollCta = (e: React.MouseEvent, anchor: string) => {
    if (!live) return;
    e.preventDefault();
    scrollToAnchor?.(anchor);
  };

  return (
    <div
      className={cn(
        "relative overflow-hidden",
        keepDesignedBg || tone === "light" ? "text-zinc-900" : "text-white",
        lpFadeIn,
        className,
      )}
      style={designedWashStyle(
        p,
        "#FBF9F7",
        keepDesignedBg,
        { background: `linear-gradient(135deg, #FFFBF5 0%, ${heroBg} 45%, #FFF7ED 100%)` },
      )}
    >
      {keepDesignedBg ? null : (
        <StandardHeroBackground p={p} variant={bgVariant} imageUrl={photoBg} solidFallback={heroBg} />
      )}
      <div
        className="pointer-events-none absolute -left-20 top-6 h-64 w-64 rounded-full opacity-50"
        style={{ background: `radial-gradient(circle, ${accent}18 0%, transparent 70%)` }}
      />
      <div
        className="pointer-events-none absolute right-0 top-0 h-80 w-80 rounded-full opacity-40"
        style={{ background: `radial-gradient(circle, ${accent}14 0%, transparent 68%)` }}
      />
      <div
        className={cn(
          "relative z-[1] mx-auto flex min-h-[440px] w-full max-w-6xl sm:min-h-[520px]",
          stack
            ? "flex-col px-6 py-14"
            : "grid grid-cols-2 items-center gap-12 px-10 pb-14 pt-16 lg:gap-16",
        )}
      >
        <div className="flex flex-col justify-center text-left">
          {badge ? (
            <span
              className="mb-4 inline-flex w-fit rounded-full px-3.5 py-1 text-[11px] font-semibold uppercase tracking-[0.14em]"
              style={{ backgroundColor: `${accent}20`, color: accent }}
            >
              <LandingCopyInline value={badge} />
            </span>
          ) : null}
          {headline ? (
            <h1
              {...withTypographySize(
                resolveTitleTypography(p, { variant: "hero" }),
                "max-w-xl text-[2rem] font-semibold leading-[1.12] tracking-tight text-[#1A1A1A] sm:text-[2.35rem]",
              )}
            >
              <LandingCopyInline value={headline} />
            </h1>
          ) : null}
          {sub ? (
            <p
              {...withTypographySize(
                resolveBodyTypography(p, { variant: "hero" }),
                "mt-4 max-w-xl text-[15px] leading-relaxed text-zinc-600 sm:text-base",
              )}
            >
              <LandingCopyInline value={sub} />
            </p>
          ) : null}
          {(primaryCta || secondaryCta) ? (
            <div className="mt-8 flex flex-wrap gap-3">
              {primaryCta ? (
                live ? (
                  <button
                    type="button"
                    onClick={(e) => scrollCta(e, primaryAnchor)}
                    className={lpBtnPrimary}
                    style={{ backgroundColor: primaryBtnColor }}
                  >
                    {primaryCta}
                  </button>
                ) : (
                  <span className={lpBtnPrimary} style={{ backgroundColor: primaryBtnColor }}>
                    {primaryCta}
                  </span>
                )
              ) : null}
              {secondaryCta ? (
                live ? (
                  <button
                    type="button"
                    onClick={(e) => scrollCta(e, secondaryAnchor)}
                    className="inline-flex items-center justify-center rounded-xl border-2 bg-white px-6 py-2.5 text-sm font-semibold shadow-sm transition-all duration-200 hover:bg-orange-50/50 active:scale-[0.98]"
                    style={{ borderColor: accent, color: accent }}
                  >
                    {secondaryCta}
                  </button>
                ) : (
                  <span
                    className="inline-flex items-center justify-center rounded-xl border-2 bg-white px-6 py-2.5 text-sm font-semibold shadow-sm"
                    style={{ borderColor: accent, color: accent }}
                  >
                    {secondaryCta}
                  </span>
                )
              ) : null}
            </div>
          ) : null}
        </div>
        <div
          className={cn(
            "relative overflow-hidden rounded-2xl border border-orange-100/80 bg-white shadow-[0_20px_50px_rgba(249,115,22,0.12)]",
            stack ? "mt-10 aspect-[4/3] w-full" : "min-h-[340px]",
          )}
        >
          {bgUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={bgUrl} alt="" className="h-full w-full object-cover" />
          ) : (
            <div className="flex h-full min-h-[280px] items-center justify-center bg-orange-50/50 text-sm text-zinc-400">
              Product mockup
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function WorkshopTrainingHero({
  p,
  accentHex,
  className,
}: {
  p: Record<string, unknown>;
  accentHex: string;
  className?: string;
}) {
  const { previewLayout, scrollToAnchor, live } = usePreviewCtx();
  const ev = live?.event;
  const stack = previewLayout === "mobile" || previewLayout === "tablet";
  const accent = normalizeHex(accentHex, "#0052CC");
  const heroBg = normalizeHex(p.solidColor, "#F0F7FF");
  const bgVariant = resolveHeroVariant("workshop_training", p);
  const keepDesignedBg = heroKeepsDesignedBackground("workshop_training", bgVariant);
  const tone = resolveHeroTone(p, "workshop_training", bgVariant);
  const savedBg = splitColumnImage(p, "workshopTrainingHero", live);
  const bgUrl = savedBg;
  const photoBg = photoBackgroundImage(p, live, ev);
  const headline = landingHeadingText(p.headline, ev?.name);
  const sub = landingBodyText(p.subheadline);
  const body = propText(p.body);
  const sessionDate = sectionCopy(
    p.sessionDate,
    formatPublicEventDate(ev?.start_date),
    live,
  );
  const sessionTime = sectionCopy(
    p.sessionTime,
    formatPublicEventTimeRange(ev),
    live,
  );
  const sessionLocation = sectionCopy(
    p.sessionLocation,
    propText(ev?.venue_name) || propText(ev?.address),
    live,
  );
  const primaryCta = propText(p.primaryCtaText) || "Reserve your seat";
  const secondaryCta = propText(p.secondaryCtaText) || "Download brochure";
  const primaryAnchor = str(p.primaryCtaAnchor).trim() || "registration";
  const secondaryAnchor = str(p.secondaryCtaAnchor).trim() || "resources";
  const primaryBtnColor = resolveHeroPrimaryBtnColor(p, accentHex);

  const scrollCta = (e: React.MouseEvent, anchor: string) => {
    if (!live) return;
    e.preventDefault();
    scrollToAnchor?.(anchor);
  };

  const metaItems = [
    sessionDate ? { icon: Calendar, text: sessionDate } : null,
    sessionTime ? { icon: Clock, text: sessionTime } : null,
    sessionLocation ? { icon: MapPin, text: sessionLocation } : null,
  ].filter(Boolean) as { icon: typeof Calendar; text: string }[];

  return (
    <div
      className={cn(
        "relative overflow-hidden",
        keepDesignedBg || tone === "light" ? "text-zinc-900" : "text-white",
        lpFadeIn,
        className,
      )}
      style={designedWashStyle(
        p,
        "#F0F7FF",
        keepDesignedBg,
        { background: `linear-gradient(135deg, #FFFFFF 0%, ${heroBg} 50%, #E8F2FF 100%)` },
      )}
    >
      {keepDesignedBg ? null : (
        <StandardHeroBackground p={p} variant={bgVariant} imageUrl={photoBg} solidFallback={heroBg} />
      )}
      <div
        className="pointer-events-none absolute -left-20 top-8 h-64 w-64 rounded-full opacity-50"
        style={{ background: `radial-gradient(circle, ${accent}14 0%, transparent 70%)` }}
      />
      <div
        className={cn(
          "relative z-[1] mx-auto flex min-h-[440px] w-full max-w-6xl sm:min-h-[520px]",
          stack
            ? "flex-col px-6 py-14"
            : "grid grid-cols-2 items-center gap-12 px-10 pb-14 pt-16 lg:gap-16",
        )}
      >
        <div className="flex flex-col justify-center text-left">
          <span
            className="mb-5 inline-flex h-9 w-9 items-center justify-center rounded-full text-white"
            style={{ backgroundColor: accent }}
            aria-hidden
          >
            <User className="h-4 w-4" />
          </span>
          {headline ? (
            <h1
              {...withTypographySize(
                resolveTitleTypography(p, { variant: "hero" }),
                "max-w-xl text-[2rem] font-semibold leading-[1.12] tracking-tight text-[#1A1A1A] sm:text-[2.35rem]",
              )}
            >
              <LandingCopyInline value={headline} />
            </h1>
          ) : null}
          {sub ? (
            <p
              {...withTypographySize(
                resolveBodyTypography(p, { variant: "hero" }),
                "mt-3 max-w-xl text-lg font-semibold leading-snug text-[#1A1A1A] sm:text-xl",
              )}
            >
              <LandingCopyInline value={sub} />
            </p>
          ) : null}
          {body ? (
            <p
              {...withTypographySize(
                resolveBodyTypography(p, { variant: "hero" }),
                "mt-4 max-w-xl text-[15px] leading-relaxed text-zinc-600 sm:text-base",
              )}
            >
              <LandingCopyInline value={body} />
            </p>
          ) : null}
          {metaItems.length ? (
            <div className="mt-6 flex flex-col gap-2.5 text-sm text-zinc-700">
              {metaItems.map(({ icon: Icon, text }, i) => (
                <span key={i} className="inline-flex items-center gap-2.5">
                  <Icon className="h-4 w-4 shrink-0" style={{ color: accent }} aria-hidden />
                  <LandingCopyInline value={text} />
                </span>
              ))}
            </div>
          ) : null}
          {(primaryCta || secondaryCta) ? (
            <div className="mt-8 flex flex-wrap gap-3">
              {primaryCta ? (
                live ? (
                  <button
                    type="button"
                    onClick={(e) => scrollCta(e, primaryAnchor)}
                    className={lpBtnPrimary}
                    style={{ backgroundColor: primaryBtnColor }}
                  >
                    {primaryCta}
                  </button>
                ) : (
                  <span className={lpBtnPrimary} style={{ backgroundColor: primaryBtnColor }}>
                    {primaryCta}
                  </span>
                )
              ) : null}
              {secondaryCta ? (
                live ? (
                  <button
                    type="button"
                    onClick={(e) => scrollCta(e, secondaryAnchor)}
                    className="inline-flex items-center justify-center rounded-xl border-2 bg-white px-6 py-2.5 text-sm font-semibold shadow-sm transition-all duration-200 hover:bg-blue-50/50 active:scale-[0.98]"
                    style={{ borderColor: accent, color: accent }}
                  >
                    {secondaryCta}
                  </button>
                ) : (
                  <span
                    className="inline-flex items-center justify-center rounded-xl border-2 bg-white px-6 py-2.5 text-sm font-semibold shadow-sm"
                    style={{ borderColor: accent, color: accent }}
                  >
                    {secondaryCta}
                  </span>
                )
              ) : null}
            </div>
          ) : null}
        </div>
        <div
          className={cn(
            "relative overflow-hidden rounded-2xl",
            stack ? "mt-10 aspect-square w-full max-w-md" : "min-h-[360px]",
          )}
          style={{
            background: `linear-gradient(135deg, ${accent}18 0%, ${accent}30 50%, ${accent}18 100%)`,
          }}
        >
          <div
            className="pointer-events-none absolute inset-0 opacity-40"
            style={{
              backgroundImage: "radial-gradient(circle, rgba(255,255,255,0.35) 1px, transparent 1px)",
              backgroundSize: "18px 18px",
            }}
          />
          <div className="relative flex h-full items-center justify-center p-6 sm:p-8">
            {bgUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={bgUrl}
                alt=""
                className="max-h-[92%] w-auto max-w-full object-contain drop-shadow-xl"
              />
            ) : (
              <div className="flex h-48 w-48 items-center justify-center rounded-full bg-white/30 text-sm text-zinc-500">
                Workshop illustration
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function CommunityMeetupHero({
  p,
  accentHex,
  className,
}: {
  p: Record<string, unknown>;
  accentHex: string;
  className?: string;
}) {
  const { previewLayout, scrollToAnchor, live } = usePreviewCtx();
  const ev = live?.event;
  const stack = previewLayout === "mobile" || previewLayout === "tablet";
  const accent = normalizeHex(accentHex, "#FF5722");
  const heroBg = normalizeHex(p.solidColor, "#FFF5F2");
  const bgVariant = resolveHeroVariant("community_meetup", p);
  const keepDesignedBg = heroKeepsDesignedBackground("community_meetup", bgVariant);
  const tone = resolveHeroTone(p, "community_meetup", bgVariant);
  const sideUrl = splitColumnImage(p, "communityMeetupHero", live);
  const photoBg = photoBackgroundImage(p, live, ev);
  const [heroImageUrl, setHeroImageUrl] = useState(sideUrl);
  useEffect(() => {
    setHeroImageUrl(sideUrl);
  }, [sideUrl]);
  const headline = landingHeadingText(p.headline, ev?.name);
  const sub = landingBodyText(p.subheadline);
  const body = propText(p.body);
  const sessionDate = sectionCopy(
    p.sessionDate,
    formatPublicEventDate(ev?.start_date),
    live,
  );
  const sessionTime = sectionCopy(
    p.sessionTime,
    formatPublicEventTimeRange(ev),
    live,
  );
  const sessionLocation = sectionCopy(
    p.sessionLocation,
    propText(ev?.venue_name) || propText(ev?.address),
    live,
  );
  const primaryCta = propText(p.primaryCtaText) || "RSVP now";
  const primaryAnchor = str(p.primaryCtaAnchor).trim() || "registration";
  const primaryBtnColor = resolveHeroPrimaryBtnColor(p, accentHex);

  const scrollCta = (e: React.MouseEvent) => {
    if (!live) return;
    e.preventDefault();
    scrollToAnchor?.(primaryAnchor);
  };

  const metaItems = [
    sessionDate ? { icon: Calendar, text: sessionDate } : null,
    sessionTime ? { icon: Clock, text: sessionTime } : null,
    sessionLocation ? { icon: MapPin, text: sessionLocation } : null,
  ].filter(Boolean) as { icon: typeof Calendar; text: string }[];

  return (
    <div
      className={cn(
        "relative overflow-hidden",
        keepDesignedBg || tone === "light" ? "text-zinc-900" : "text-white",
        lpFadeIn,
        className,
      )}
      style={designedWashStyle(
        p,
        "#FFF5F2",
        keepDesignedBg,
        { background: `linear-gradient(135deg, #FFFFFF 0%, ${heroBg} 55%, #FFE8DE 100%)` },
      )}
    >
      {keepDesignedBg ? null : (
        <StandardHeroBackground p={p} variant={bgVariant} imageUrl={photoBg} solidFallback={heroBg} />
      )}
      <div
        className="pointer-events-none absolute -left-20 top-8 h-64 w-64 rounded-full opacity-50"
        style={{ background: `radial-gradient(circle, ${accent}12 0%, transparent 70%)` }}
      />
      <div
        className={cn(
          "relative z-[1] mx-auto flex min-h-[440px] w-full max-w-6xl sm:min-h-[520px]",
          stack
            ? "flex-col px-6 py-14"
            : "grid grid-cols-2 items-center gap-12 px-10 pb-14 pt-16 lg:gap-16",
        )}
      >
        <div className="flex flex-col justify-center text-left">
          <span
            className="mb-5 inline-flex h-9 w-9 items-center justify-center rounded-full text-white"
            style={{ backgroundColor: accent }}
            aria-hidden
          >
            <Users className="h-4 w-4" />
          </span>
          {headline ? (
            <h1
              {...withTypographySize(
                resolveTitleTypography(p, { variant: "hero" }),
                "max-w-xl text-[2rem] font-semibold leading-[1.12] tracking-tight text-[#1A1A1A] sm:text-[2.35rem]",
              )}
            >
              <LandingCopyInline value={headline} />
            </h1>
          ) : null}
          {sub ? (
            <p
              {...withTypographySize(
                resolveBodyTypography(p, { variant: "hero" }),
                "mt-3 max-w-xl text-lg font-semibold leading-snug text-[#1A1A1A] sm:text-xl",
              )}
            >
              <LandingCopyInline value={sub} />
            </p>
          ) : null}
          {body ? (
            <p
              {...withTypographySize(
                resolveBodyTypography(p, { variant: "hero" }),
                "mt-4 max-w-xl text-[15px] leading-relaxed text-zinc-600 sm:text-base",
              )}
            >
              <LandingCopyInline value={body} />
            </p>
          ) : null}
          {metaItems.length ? (
            <div className="mt-6 flex flex-col gap-2.5 text-sm text-zinc-700">
              {metaItems.map(({ icon: Icon, text }, i) => (
                <span key={i} className="inline-flex items-center gap-2.5">
                  <Icon className="h-4 w-4 shrink-0 text-zinc-500" aria-hidden />
                  <LandingCopyInline value={text} />
                </span>
              ))}
            </div>
          ) : null}
          {primaryCta ? (
            <div className="mt-8">
              {live ? (
                <button
                  type="button"
                  onClick={scrollCta}
                  className={lpBtnPrimary}
                  style={{ backgroundColor: primaryBtnColor }}
                >
                  {primaryCta}
                </button>
              ) : (
                <span className={lpBtnPrimary} style={{ backgroundColor: primaryBtnColor }}>
                  {primaryCta}
                </span>
              )}
            </div>
          ) : null}
        </div>
        <div
          className={cn(
            "relative overflow-hidden rounded-2xl shadow-[0_20px_50px_rgba(255,87,34,0.12)]",
            stack ? "mt-10 aspect-[4/3] w-full" : "min-h-[360px]",
          )}
        >
          {heroImageUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={heroImageUrl}
              alt=""
              className="h-full w-full object-cover"
              onError={() => setHeroImageUrl(placeholderImage("communityMeetupHero"))}
            />
          ) : (
            <div className="flex h-full min-h-[280px] items-center justify-center bg-orange-50/50 text-sm text-zinc-400">
              Meetup photo
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function ExecutiveDinnerHero({
  p,
  accentHex,
  className,
}: {
  p: Record<string, unknown>;
  accentHex: string;
  className?: string;
}) {
  const { previewLayout, scrollToAnchor, live } = usePreviewCtx();
  const ev = live?.event;
  const stack = previewLayout === "mobile";
  const accent = normalizeHex(accentHex, "#2D6A4F");
  const overlay = normalizeHex(p.overlayColor, "#0D2818");
  const savedBg = sectionCopy(p.backgroundImageUrl, ev?.cover_image, live);
  const bgUrl = resolveLandingImageUrl(savedBg, "executiveDinnerHero");
  const headline = landingHeadingText(p.headline, ev?.name);
  const tagline = landingBodyText(p.subheadline);
  const body = propText(p.body);
  const sessionDate = sectionCopy(
    p.sessionDate,
    formatPublicEventDate(ev?.start_date),
    live,
  );
  const sessionLocation = sectionCopy(
    p.sessionLocation,
    propText(ev?.venue_name) || propText(ev?.address),
    live,
  );
  const primaryCta = propText(p.primaryCtaText) || "Request an invitation";
  const primaryAnchor = str(p.primaryCtaAnchor).trim() || "registration";
  const primaryBtnColor = resolveHeroPrimaryBtnColor(p, accentHex);

  const scrollCta = (e: React.MouseEvent) => {
    if (!live) return;
    e.preventDefault();
    scrollToAnchor?.(primaryAnchor);
  };

  const metaItems = [
    sessionDate ? { icon: Calendar, text: sessionDate } : null,
    sessionLocation ? { icon: MapPin, text: sessionLocation } : null,
  ].filter(Boolean) as { icon: typeof Calendar; text: string }[];

  const bgVariant = resolveHeroVariant("executive_dinner", p);
  const keepDesignedBg = heroKeepsDesignedBackground("executive_dinner", bgVariant);
  const tone = resolveHeroTone(p, "executive_dinner", bgVariant);

  return (
    <div
      className={cn(
        "relative min-h-[520px] overflow-hidden sm:min-h-[600px]",
        keepDesignedBg || tone === "dark" ? "text-white" : "text-zinc-900",
        lpFadeIn,
        className,
      )}
    >
      {keepDesignedBg ? (
        <>
          {bgUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={bgUrl}
              alt=""
              className="absolute inset-0 h-full w-full object-cover"
              style={{ objectPosition: "75% center" }}
            />
          ) : (
            <div className="absolute inset-0 bg-[#0D2818]" />
          )}
          <div
            className="absolute inset-0"
            style={{
              background: `linear-gradient(105deg, ${overlay}eb 0%, ${overlay}bf 38%, ${overlay}66 62%, ${overlay}33 100%)`,
            }}
          />
        </>
      ) : (
        <StandardHeroBackground p={p} variant={bgVariant} imageUrl={bgUrl} solidFallback="#0D2818" />
      )}
      <div
        className={cn(
          "relative z-[1] mx-auto flex min-h-[520px] w-full max-w-6xl items-center sm:min-h-[600px]",
          stack ? "px-6 py-24" : "px-10 py-28",
        )}
      >
        <div className="w-full max-w-xl text-left">
          {headline ? (
            <h1
              {...withTypographySize(
                resolveTitleTypography(p, { variant: "hero" }),
                "text-[2.25rem] font-semibold leading-[1.08] tracking-tight sm:text-[3rem] lg:text-[3.25rem]",
              )}
            >
              <LandingCopyInline value={headline} />
            </h1>
          ) : null}
          {tagline ? (
            <p
              {...withTypographySize(
                resolveBodyTypography(p, { variant: "hero" }),
                "mt-4 text-lg font-medium text-white/90 sm:text-xl",
              )}
            >
              <LandingCopyInline value={tagline} />
            </p>
          ) : null}
          {body ? (
            <p
              {...withTypographySize(
                resolveBodyTypography(p, { variant: "hero" }),
                "mt-4 max-w-xl text-[15px] leading-relaxed text-white/75 sm:text-base",
              )}
            >
              <LandingCopyInline value={body} />
            </p>
          ) : null}
          {metaItems.length ? (
            <ul className="mt-6 flex flex-col gap-2.5">
              {metaItems.map(({ icon: Icon, text }, i) => (
                <li key={i} className="flex items-start gap-2.5 text-sm text-white/85">
                  <Icon className="mt-0.5 h-4 w-4 shrink-0" style={{ color: accent }} aria-hidden />
                  <span><LandingCopyInline value={text} /></span>
                </li>
              ))}
            </ul>
          ) : null}
          {primaryCta ? (
            <div className="mt-8">
              {live ? (
                <button
                  type="button"
                  onClick={scrollCta}
                  className={cn(lpBtnPrimary, "px-8 py-3 text-base")}
                  style={{ backgroundColor: primaryBtnColor }}
                >
                  {primaryCta}
                </button>
              ) : (
                <span
                  className={cn(lpBtnPrimary, "px-8 py-3 text-base")}
                  style={{ backgroundColor: primaryBtnColor }}
                >
                  {primaryCta}
                </span>
              )}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function SaasConferenceHero({
  p,
  accentHex,
  className,
}: {
  p: Record<string, unknown>;
  accentHex: string;
  className?: string;
}) {
  const { previewLayout, scrollToAnchor, live } = usePreviewCtx();
  const ev = live?.event;
  const stack = previewLayout === "mobile" || previewLayout === "tablet";
  const accent = normalizeHex(accentHex, "#5D3FD3");
  const overlay = normalizeHex(p.overlayColor, "#0A0618");
  const savedBg = sectionCopy(p.backgroundImageUrl, ev?.cover_image, live);
  const bgUrl = resolveLandingImageUrl(savedBg, "saasConferenceHero");
  const [heroImageUrl, setHeroImageUrl] = useState(bgUrl);
  useEffect(() => {
    setHeroImageUrl(bgUrl);
  }, [bgUrl]);
  const badge =
    p.showBadge === false ? null : sectionCopy(p.badgeText, ev?.event_type_name, live) || "India's largest SaaS community event";
  const headline = landingHeadingText(p.headline, ev?.name);
  const body = propText(p.body) || landingBodyText(p.subheadline);
  const sessionDate = sectionCopy(
    p.sessionDate,
    formatPublicEventDate(ev?.start_date),
    live,
  );
  const sessionLocation = sectionCopy(
    p.sessionLocation,
    propText(ev?.venue_name) || propText(ev?.address),
    live,
  );
  const primaryCta = propText(p.primaryCtaText) || "Register now";
  const secondaryCta = propText(p.secondaryCtaText) || "View agenda";
  const primaryAnchor = str(p.primaryCtaAnchor).trim() || "registration";
  const secondaryAnchor = str(p.secondaryCtaAnchor).trim() || "schedule";
  const primaryBtnColor = resolveHeroPrimaryBtnColor(p, accentHex);
  const heroStats = Array.isArray(p.heroStats) ? p.heroStats : [];
  const pullUnderNav = p.pullUnderNav === true;

  const scrollCta = (e: React.MouseEvent, anchor: string) => {
    if (!live) return;
    e.preventDefault();
    scrollToAnchor?.(anchor);
  };

  const metaItems = [
    sessionDate ? { icon: Calendar, text: sessionDate } : null,
    sessionLocation ? { icon: MapPin, text: sessionLocation } : null,
  ].filter(Boolean) as { icon: typeof Calendar; text: string }[];

  const bgVariant = resolveHeroVariant("saas_conference", p);
  const keepDesignedBg = heroKeepsDesignedBackground("saas_conference", bgVariant);
  const tone = resolveHeroTone(p, "saas_conference", bgVariant);

  return (
    <div
      className={cn(
        "relative min-h-[560px] overflow-hidden sm:min-h-[640px]",
        keepDesignedBg || tone === "dark" ? "text-white" : "text-zinc-900",
        pullUnderNav && "-mt-14 sm:-mt-16",
        lpFadeIn,
        className,
      )}
    >
      {keepDesignedBg ? (
        <>
          {heroImageUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={heroImageUrl}
              alt=""
              className="absolute inset-0 h-full w-full object-cover"
              onError={(e) => {
                const fallback = placeholderImage("saasConferenceHero");
                if (e.currentTarget.src !== fallback) {
                  setHeroImageUrl(fallback);
                  e.currentTarget.src = fallback;
                }
              }}
            />
          ) : (
            <div className="absolute inset-0 bg-[#0A0618]" />
          )}
          <div
            className="absolute inset-0"
            style={{
              background: `linear-gradient(180deg, ${overlay}cc 0%, ${overlay}99 45%, ${overlay}dd 100%)`,
            }}
          />
        </>
      ) : (
        <StandardHeroBackground
          p={p}
          variant={bgVariant}
          imageUrl={heroImageUrl}
          solidFallback="#0A0618"
        />
      )}
      <div
        className={cn(
          "relative z-[1] mx-auto flex min-h-[560px] w-full max-w-6xl flex-col sm:min-h-[640px]",
          stack ? "px-6 pb-36 pt-28" : "px-10 pb-40 pt-32",
        )}
      >
        <div className="flex flex-1 flex-col items-center justify-center text-center">
          {badge ? (
            <span
              className="mb-5 inline-flex rounded-full px-4 py-1.5 text-xs font-semibold tracking-wide text-white"
              style={{ backgroundColor: `${accent}cc` }}
            >
              <LandingCopyInline value={badge} />
            </span>
          ) : null}
          {headline ? (
            <h1
              {...withTypographySize(
                resolveTitleTypography(p, { variant: "hero" }),
                "max-w-3xl text-[2.25rem] font-semibold leading-[1.08] tracking-tight sm:text-[3rem] lg:text-[3.25rem]",
              )}
            >
              <LandingCopyInline value={headline} />
            </h1>
          ) : null}
          {metaItems.length ? (
            <div className={cn("mt-5 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-sm text-white/85", stack && "flex-col gap-2")}>
              {metaItems.map(({ icon: Icon, text }, i) => (
                <span key={i} className="inline-flex items-center gap-2">
                  <Icon className="h-4 w-4 shrink-0 text-white/70" aria-hidden />
                  <LandingCopyInline value={text} />
                </span>
              ))}
            </div>
          ) : null}
          {body ? (
            <p
              {...withTypographySize(
                resolveBodyTypography(p, { variant: "hero" }),
                "mt-5 max-w-2xl text-[15px] leading-relaxed text-white/75 sm:text-base",
              )}
            >
              <LandingCopyInline value={body} />
            </p>
          ) : null}
          {(primaryCta || secondaryCta) ? (
            <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
              {primaryCta ? (
                live ? (
                  <button
                    type="button"
                    onClick={(e) => scrollCta(e, primaryAnchor)}
                    className={lpBtnPrimary}
                    style={{ backgroundColor: primaryBtnColor }}
                  >
                    {primaryCta}
                  </button>
                ) : (
                  <span className={lpBtnPrimary} style={{ backgroundColor: primaryBtnColor }}>
                    {primaryCta}
                  </span>
                )
              ) : null}
              {secondaryCta ? (
                live ? (
                  <button
                    type="button"
                    onClick={(e) => scrollCta(e, secondaryAnchor)}
                    className="inline-flex items-center justify-center rounded-xl border border-white/30 bg-transparent px-6 py-2.5 text-sm font-semibold text-white transition-all duration-200 hover:border-white/50 hover:bg-white/10 active:scale-[0.98]"
                  >
                    {secondaryCta}
                  </button>
                ) : (
                  <span className="inline-flex items-center justify-center rounded-xl border border-white/30 bg-transparent px-6 py-2.5 text-sm font-semibold text-white">
                    {secondaryCta}
                  </span>
                )
              ) : null}
            </div>
          ) : null}
        </div>
        {heroStats.length ? (
          <div
            className={cn(
              "mx-auto w-full max-w-5xl rounded-2xl border border-white/10 bg-black/35 px-6 py-5 backdrop-blur-sm",
              stack ? "grid grid-cols-2 gap-4" : "grid grid-cols-5 gap-4",
            )}
          >
            {heroStats.map((it, i) => {
              const row = typeof it === "object" && it ? it : {};
              return (
                <div key={i} className="text-center">
                  <p className="text-xl font-bold tracking-tight sm:text-2xl">{propText(row.stat)}</p>
                  <p className="mt-1 text-[11px] font-medium uppercase tracking-wide text-white/65">
                    <LandingCopyInline value={propText(row.title)} />
                  </p>
                </div>
              );
            })}
          </div>
        ) : null}
      </div>
    </div>
  );
}

function ConferenceSummitHero({
  p,
  accentHex,
  className,
}: {
  p: Record<string, unknown>;
  accentHex: string;
  className?: string;
}) {
  const { previewLayout, scrollToAnchor, live } = usePreviewCtx();
  const ev = live?.event;
  const stack = previewLayout === "mobile" || previewLayout === "tablet";
  const accent = normalizeHex(accentHex, "#6366F1");
  const heroBg = normalizeHex(p.solidColor, "#0A0A12");
  const bgVariant = resolveHeroVariant("conference_summit", p);
  const keepDesignedBg = heroKeepsDesignedBackground("conference_summit", bgVariant);
  const tone = resolveHeroTone(p, "conference_summit", bgVariant);
  const bgUrl = splitColumnImage(p, "conferenceHero", live);
  const photoBg = photoBackgroundImage(p, live, ev);
  const headline = landingHeadingText(p.headline, ev?.name);
  const sub = landingBodyText(p.subheadline);
  const sessionDate = sectionCopy(
    p.sessionDate,
    formatPublicEventDate(ev?.start_date),
    live,
  );
  const sessionLocation = sectionCopy(
    p.sessionLocation,
    propText(ev?.venue_name) || propText(ev?.address),
    live,
  );
  const primaryCta = propText(p.primaryCtaText) || "Register now";
  const secondaryCta = propText(p.secondaryCtaText) || "View agenda";
  const primaryAnchor = str(p.primaryCtaAnchor).trim() || "registration";
  const secondaryAnchor = str(p.secondaryCtaAnchor).trim() || "schedule";
  const primaryBtnColor = resolveHeroPrimaryBtnColor(p, accentHex);

  const scrollCta = (e: React.MouseEvent, anchor: string) => {
    if (!live) return;
    e.preventDefault();
    scrollToAnchor?.(anchor);
  };

  const metaItems = [
    sessionDate ? { icon: Calendar, text: sessionDate } : null,
    sessionLocation ? { icon: MapPin, text: sessionLocation } : null,
  ].filter(Boolean) as { icon: typeof Calendar; text: string }[];

  return (
    <div
      className={cn(
        "relative overflow-hidden",
        keepDesignedBg || tone === "dark" ? "text-white" : "text-zinc-900",
        lpFadeIn,
        className,
      )}
      style={designedWashStyle(p, "#0A0A12", keepDesignedBg, { backgroundColor: heroBg })}
    >
      {keepDesignedBg ? null : (
        <StandardHeroBackground p={p} variant={bgVariant} imageUrl={photoBg} solidFallback={heroBg} />
      )}
      <div
        className="pointer-events-none absolute inset-0 opacity-40"
        style={{
          background: `radial-gradient(ellipse 80% 60% at 70% 50%, ${accent}33 0%, transparent 70%)`,
        }}
      />
      <div
        className={cn(
          "relative z-[1] mx-auto flex min-h-[440px] w-full max-w-6xl sm:min-h-[520px]",
          stack
            ? "flex-col px-6 py-14"
            : "grid grid-cols-2 items-center gap-10 px-10 pb-14 pt-16 lg:gap-14",
        )}
      >
        <div className="flex flex-col justify-center text-left">
          {headline ? (
            <h1
              {...withTypographySize(
                resolveTitleTypography(p, { variant: "hero" }),
                "max-w-xl text-[2rem] font-semibold leading-[1.1] tracking-tight text-white sm:text-[2.5rem] lg:text-[2.75rem]",
              )}
            >
              <LandingCopyInline value={headline} />
            </h1>
          ) : null}
          {sub ? (
            <p
              {...withTypographySize(
                resolveBodyTypography(p, { variant: "hero" }),
                "mt-4 max-w-xl text-[15px] leading-relaxed text-white/70 sm:text-base",
              )}
            >
              <LandingCopyInline value={sub} />
            </p>
          ) : null}
          {metaItems.length ? (
            <ul className="mt-6 flex flex-col gap-2.5">
              {metaItems.map(({ icon: Icon, text }, i) => (
                <li key={i} className="flex items-start gap-2.5 text-sm text-white/80">
                  <Icon className="mt-0.5 h-4 w-4 shrink-0" style={{ color: accent }} aria-hidden />
                  <span><LandingCopyInline value={text} /></span>
                </li>
              ))}
            </ul>
          ) : null}
          {(primaryCta || secondaryCta) ? (
            <div className="mt-8 flex flex-wrap gap-3">
              {primaryCta ? (
                live ? (
                  <button
                    type="button"
                    onClick={(e) => scrollCta(e, primaryAnchor)}
                    className={lpBtnPrimary}
                    style={{ backgroundColor: primaryBtnColor }}
                  >
                    {primaryCta}
                  </button>
                ) : (
                  <span className={lpBtnPrimary} style={{ backgroundColor: primaryBtnColor }}>
                    {primaryCta}
                  </span>
                )
              ) : null}
              {secondaryCta ? (
                live ? (
                  <button
                    type="button"
                    onClick={(e) => scrollCta(e, secondaryAnchor)}
                    className="inline-flex items-center justify-center rounded-xl border border-white/25 bg-transparent px-6 py-2.5 text-sm font-semibold text-white transition-all duration-200 hover:border-white/40 hover:bg-white/10 active:scale-[0.98]"
                  >
                    {secondaryCta}
                  </button>
                ) : (
                  <span className="inline-flex items-center justify-center rounded-xl border border-white/25 bg-transparent px-6 py-2.5 text-sm font-semibold text-white">
                    {secondaryCta}
                  </span>
                )
              ) : null}
            </div>
          ) : null}
        </div>
        <div
          className={cn(
            "relative overflow-hidden rounded-2xl",
            stack ? "mt-10 aspect-[4/3] w-full" : "min-h-[360px]",
          )}
        >
          {bgUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={bgUrl} alt="" className="h-full w-full object-cover" />
          ) : (
            <div className="flex h-full min-h-[280px] items-center justify-center bg-white/5 text-sm text-white/40">
              Conference imagery
            </div>
          )}
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-l from-transparent via-transparent to-[#0A0A12]/30" />
        </div>
      </div>
    </div>
  );
}

function GiveawayFocusedHero({
  p,
  accentHex,
  className,
}: {
  p: Record<string, unknown>;
  accentHex: string;
  className?: string;
}) {
  const { previewLayout, scrollToAnchor, live } = usePreviewCtx();
  const ev = live?.event;
  const stack = previewLayout === "mobile" || previewLayout === "tablet";
  const accent = normalizeHex(accentHex, "#D63384");
  const heroBg = normalizeHex(p.solidColor, "#FFF0F5");
  const bgVariant = resolveHeroVariant("giveaway_focused", p);
  const keepDesignedBg = heroKeepsDesignedBackground("giveaway_focused", bgVariant);
  const tone = resolveHeroTone(p, "giveaway_focused", bgVariant);
  const bgUrl = splitColumnImage(p, "giveawayHero", live);
  const photoBg = photoBackgroundImage(p, live, ev);
  const badge =
    p.showBadge === false ? null : sectionCopy(p.badgeText, ev?.event_type_name, live) || "Win big at";
  const headline = landingHeadingText(p.headline, ev?.name);
  const sub = landingBodyText(p.subheadline);
  const primaryCta = propText(p.primaryCtaText) || "Book a Demo";
  const secondaryCta = propText(p.secondaryCtaText) || "Visit Booth #B12";
  const primaryAnchor = str(p.primaryCtaAnchor).trim() || "book-demo";
  const secondaryAnchor = str(p.secondaryCtaAnchor).trim() || "booth";
  const primaryBtnColor = resolveHeroPrimaryBtnColor(p, accentHex);

  const scrollCta = (e: React.MouseEvent, anchor: string) => {
    if (!live) return;
    e.preventDefault();
    scrollToAnchor?.(anchor);
  };

  return (
    <div
      className={cn(
        "relative overflow-hidden",
        keepDesignedBg || tone === "light" ? "text-zinc-900" : "text-white",
        lpFadeIn,
        className,
      )}
      style={designedWashStyle(
        p,
        "#FFF0F5",
        keepDesignedBg,
        { background: `linear-gradient(135deg, #FFF5F9 0%, ${heroBg} 45%, #FFE4EF 100%)` },
      )}
    >
      {keepDesignedBg ? null : (
        <StandardHeroBackground p={p} variant={bgVariant} imageUrl={photoBg} solidFallback={heroBg} />
      )}
      <div
        className="pointer-events-none absolute -left-20 top-6 h-64 w-64 rounded-full opacity-50"
        style={{ background: `radial-gradient(circle, ${accent}20 0%, transparent 70%)` }}
      />
      <div
        className="pointer-events-none absolute right-0 top-0 h-80 w-80 rounded-full opacity-40"
        style={{ background: `radial-gradient(circle, ${accent}16 0%, transparent 68%)` }}
      />
      <div
        className={cn(
          "relative z-[1] mx-auto flex min-h-[440px] w-full max-w-6xl sm:min-h-[520px]",
          stack
            ? "flex-col px-6 py-14"
            : "grid grid-cols-2 items-center gap-12 px-10 pb-14 pt-16 lg:gap-16",
        )}
      >
        <div className="flex flex-col justify-center text-left">
          {badge ? (
            <span
              className="mb-4 inline-flex w-fit rounded-full px-3.5 py-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-white"
              style={{ backgroundColor: accent }}
            >
              <LandingCopyInline value={badge} />
            </span>
          ) : null}
          {headline ? (
            <h1
              {...withTypographySize(
                resolveTitleTypography(p, { variant: "hero" }),
                "max-w-xl text-[2rem] font-semibold leading-[1.12] tracking-tight text-[#1A1A1A] sm:text-[2.35rem]",
              )}
            >
              <LandingCopyInline value={headline} />
            </h1>
          ) : null}
          {sub ? (
            <p
              {...withTypographySize(
                resolveBodyTypography(p, { variant: "hero" }),
                "mt-4 max-w-xl text-[15px] leading-relaxed text-zinc-600 sm:text-base",
              )}
            >
              <LandingCopyInline value={sub} />
            </p>
          ) : null}
          {(primaryCta || secondaryCta) ? (
            <div className="mt-8 flex flex-wrap gap-3">
              {primaryCta ? (
                live ? (
                  <button
                    type="button"
                    onClick={(e) => scrollCta(e, primaryAnchor)}
                    className={lpBtnPrimary}
                    style={{ backgroundColor: primaryBtnColor }}
                  >
                    {primaryCta}
                  </button>
                ) : (
                  <span className={lpBtnPrimary} style={{ backgroundColor: primaryBtnColor }}>
                    {primaryCta}
                  </span>
                )
              ) : null}
              {secondaryCta ? (
                live ? (
                  <button
                    type="button"
                    onClick={(e) => scrollCta(e, secondaryAnchor)}
                    className="inline-flex items-center justify-center rounded-xl border-2 bg-white px-6 py-2.5 text-sm font-semibold shadow-sm transition-all duration-200 hover:bg-pink-50/50 active:scale-[0.98]"
                    style={{ borderColor: accent, color: accent }}
                  >
                    {secondaryCta}
                  </button>
                ) : (
                  <span
                    className="inline-flex items-center justify-center rounded-xl border-2 bg-white px-6 py-2.5 text-sm font-semibold shadow-sm"
                    style={{ borderColor: accent, color: accent }}
                  >
                    {secondaryCta}
                  </span>
                )
              ) : null}
            </div>
          ) : null}
        </div>
        <div
          className={cn(
            "relative overflow-hidden rounded-2xl border border-pink-100/80 bg-white shadow-[0_20px_50px_rgba(214,51,132,0.14)]",
            stack ? "mt-10 aspect-[4/3] w-full" : "min-h-[340px]",
          )}
        >
          {bgUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={bgUrl} alt="" className="h-full w-full object-cover" />
          ) : (
            <div className="flex h-full min-h-[280px] items-center justify-center bg-pink-50/50 text-sm text-zinc-400">
              Prize imagery
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function HeroPreview({
  p,
  accentHex,
  className,
}: {
  p: Record<string, unknown>;
  accentHex: string;
  className?: string;
}) {
  const { previewLayout, scrollToAnchor, live } = usePreviewCtx();
  const ev = live?.event;
  const layoutId = resolveLayoutId("hero", p);
  if (layoutId === "speaker_spotlight") {
    return <SpeakerSpotlightHero p={p} accentHex={accentHex} className={className} />;
  }
  if (layoutId === "product_launch_hub") {
    return <ProductLaunchHubHero p={p} accentHex={accentHex} className={className} />;
  }
  if (layoutId === "giveaway_focused") {
    return <GiveawayFocusedHero p={p} accentHex={accentHex} className={className} />;
  }
  if (layoutId === "conference_summit") {
    return <ConferenceSummitHero p={p} accentHex={accentHex} className={className} />;
  }
  if (layoutId === "saas_conference") {
    return <SaasConferenceHero p={p} accentHex={accentHex} className={className} />;
  }
  if (layoutId === "executive_dinner") {
    return <ExecutiveDinnerHero p={p} accentHex={accentHex} className={className} />;
  }
  if (layoutId === "workshop_training") {
    return <WorkshopTrainingHero p={p} accentHex={accentHex} className={className} />;
  }
  if (layoutId === "community_meetup") {
    return <CommunityMeetupHero p={p} accentHex={accentHex} className={className} />;
  }
  const isMeetingAccelerator = layoutId === "meeting_accelerator";
  const isBoothTraffic = layoutId === "booth_traffic";
  const isBoothHero = isMeetingAccelerator || isBoothTraffic;
  const isSplit = layoutId === "split_image_right" || isBoothHero;
  const isFullBleed = layoutId === "full_bleed_image";
  const isCentered =
    layoutId === "centered_gradient" || layoutId === "minimal_headline" || isFullBleed;
  const variant = resolveHeroVariant(layoutId, p);
  const tone = resolveHeroTone(p, layoutId, variant);
  const isDark = tone === "dark";
  // Centered / full-bleed always center — ignore leftover left align from other layouts.
  const contentCentered = isCentered || str(p.contentAlign) === "center";
  const mh = str(p.minHeight) === "compact" ? "min-h-[320px]" : "min-h-[480px] sm:min-h-[560px]";
  const align = contentCentered ? "text-center items-center" : "text-left items-start";
  const ov = clampOpacity(p.overlayOpacity);
  const bgUrl = photoBackgroundImage(p, live, ev);
  const sideUrl = splitColumnImage(
    p,
    isBoothTraffic ? "boothHero" : "heroSplit",
    live,
  );
  const solidDefault = isBoothTraffic ? "#0A1A1A" : isMeetingAccelerator ? "#000D21" : "#0f172a";
  const hex = chosenBlockFill(p, solidDefault) || normalizeHex(p.solidColor, solidDefault);
  const gradFrom = normalizeHex(p.gradientFrom, "#0f172a");
  const gradVia = normalizeHex(p.gradientVia, "#4c1d95");
  const gradTo = normalizeHex(p.gradientTo, "#312e81");
  const primaryBtnColor = resolveHeroPrimaryBtnColor(p, accentHex);
  const secondaryBtnStyle = (
    str(p.secondaryCtaStyle) === "outline"
      ? "outline"
      : str(p.secondaryCtaStyle) === "ghost"
        ? "ghost"
        : "auto"
  ) as HeroSecondaryBtnStyle;
  const secondaryBtnColor = resolveHeroSecondaryBtnColor(p);
  const secondaryBtnBg = resolveHeroSecondaryBtnBg(p);
  const secondaryBtnClass = cn(
    isBoothTraffic
      ? "inline-flex items-center justify-center rounded-xl border border-white/20 bg-white px-6 py-2.5 text-sm font-semibold text-[#1A202C] shadow-sm transition-all duration-200 hover:bg-white/95 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
      : resolveHeroSecondaryBtnClass(tone, secondaryBtnStyle),
    secondaryBtnBg === "transparent" && "!bg-transparent",
  );
  const secondaryBtnStyleProps =
    secondaryBtnColor || secondaryBtnBg != null
      ? {
          ...(secondaryBtnBg != null ? { backgroundColor: secondaryBtnBg } : {}),
          ...(secondaryBtnColor
            ? { borderColor: secondaryBtnColor, color: secondaryBtnColor }
            : {}),
        }
      : undefined;

  const headline = landingHeadingText(p.headline, ev?.name);
  const sub = landingBodyText(p.subheadline);
  const badge =
    p.showBadge === false
      ? null
      : sectionCopy(p.badgeText, ev?.event_type_name, live) || null;
  const primaryCta = propText(p.primaryCtaText);
  const secondaryCta = propText(p.secondaryCtaText);
  const primaryAnchor =
    str(p.primaryCtaAnchor).trim() ||
    (isBoothTraffic ? "giveaways" : isMeetingAccelerator ? "meeting-booking" : "registration");
  const secondaryAnchor =
    str(p.secondaryCtaAnchor).trim() ||
    (isBoothTraffic ? "booth" : isMeetingAccelerator ? "why-meet-us" : "about");
  const primaryExternal = str(p.primaryCtaExternalUrl).trim();
  const secondaryExternal = str(p.secondaryCtaExternalUrl).trim();

  const scrollCta = (e: React.MouseEvent, anchor: string, externalUrl = "") => {
    if (!live) return;
    e.preventDefault();
    if (externalUrl && openExternalUrlIfValid(externalUrl)) return;
    scrollToAnchor?.(anchor);
  };

  const pullUnderNav = p.pullUnderNav === true;
  const navFixed = p.navFixed === true;
  // Match SiteNav horizontal padding so logo / hero edges share one axis.
  const pxPad =
    previewLayout === "mobile"
      ? cn("px-5 py-12", (pullUnderNav || navFixed) && "pt-20")
      : cn(
          "px-8 lg:px-10",
          isCentered || contentCentered ? "py-16 sm:py-20" : "pb-14 pt-14 sm:pt-16",
          (pullUnderNav || navFixed) && "pt-24",
        );
  const titleSize =
    previewLayout === "mobile"
      ? "text-[1.75rem] leading-[1.12]"
      : previewLayout === "tablet"
        ? "text-[2.15rem] leading-[1.1]"
        : isCentered || contentCentered
          ? "text-[2.5rem] leading-[1.08] sm:text-[2.85rem]"
          : "text-[2.35rem] leading-[1.12]";
  const titleTypo = resolveTitleTypography(p, { variant: "hero", heroLayoutSize: titleSize });
  const bodyTypo = resolveBodyTypography(p, { variant: "hero" });
  const isStacked = previewLayout === "mobile" || (previewLayout === "tablet" && isSplit);

  const titleColorClass = isDark ? "text-white" : "text-zinc-900";
  const subColorClass = isDark ? "text-white/80" : "text-zinc-600";
  const titleStyle = titleTypo.style?.color
    ? titleTypo.style
    : isDark
      ? titleTypo.style
      : { ...titleTypo.style, color: undefined };
  const bodyStyle = bodyTypo.style?.color
    ? bodyTypo.style
    : isDark
      ? bodyTypo.style
      : { ...bodyTypo.style, color: undefined };

  const backgroundLayer = (
    <>
      {variant === "image" && bgUrl ? (
        <>
          <div
            className="absolute inset-0 bg-cover bg-center"
            style={{ backgroundImage: `url(${bgUrl})` }}
          />
          <div className="absolute inset-0 bg-zinc-950" style={{ opacity: ov / 100 }} />
        </>
      ) : variant === "solid" ? (
        <div className="absolute inset-0" style={{ backgroundColor: hex }} />
      ) : (
        <div
          className="absolute inset-0"
          style={{
            backgroundImage: `linear-gradient(135deg, ${gradFrom}, ${gradVia}, ${gradTo})`,
          }}
        />
      )}
      {variant === "gradient" ? (
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,rgba(255,255,255,0.08),transparent_55%)]" />
      ) : null}
    </>
  );

  const copyBlock = (
    <div className={cn("flex w-full flex-col", align)}>
      {badge ? (
        <span
          className={cn(
            "mb-4 inline-flex rounded-full px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.14em]",
            isBoothTraffic
              ? "text-white shadow-sm"
              : isMeetingAccelerator
                ? "border border-white/20 bg-white/10 text-white/90"
                : isDark
                  ? lpBadge
                  : "border border-zinc-200 bg-zinc-100 text-zinc-600",
          )}
          style={
            isBoothTraffic
              ? { backgroundColor: normalizeHex(accentHex, "#00A651") }
              : undefined
          }
        >
          <LandingCopyInline value={badge} />
        </span>
      ) : null}
      {headline ? (
        <h1
          className={cn(
            "w-full max-w-3xl font-semibold tracking-tight",
            titleTypo.className,
            !titleTypo.style?.color && titleColorClass,
          )}
          style={titleStyle}
        >
          <LandingCopyInline value={headline} />
        </h1>
      ) : null}
      {sub ? (
        <p
          className={cn(
            "mt-4 w-full max-w-2xl text-[15px] leading-relaxed sm:text-base",
            bodyTypo.className,
            !bodyTypo.style?.color && subColorClass,
            !headline && "mt-0",
          )}
          style={bodyStyle}
        >
          <LandingCopyInline value={sub} />
        </p>
      ) : null}
      {primaryCta || secondaryCta ? (
        <div
          className={cn(
            "mt-8 flex flex-wrap gap-3",
            contentCentered ? "justify-center" : "justify-start",
            !headline && !sub && "mt-0",
          )}
        >
          {primaryCta ? (
            live ? (
              <button
                type="button"
                onClick={(e) => scrollCta(e, primaryAnchor, primaryExternal)}
                className={lpBtnPrimary}
                style={{ backgroundColor: primaryBtnColor }}
              >
                {primaryCta}
              </button>
            ) : (
              <span className={lpBtnPrimary} style={{ backgroundColor: primaryBtnColor }}>
                {primaryCta}
              </span>
            )
          ) : null}
          {secondaryCta ? (
            live ? (
              <button
                type="button"
                onClick={(e) => scrollCta(e, secondaryAnchor, secondaryExternal)}
                className={secondaryBtnClass}
                style={secondaryBtnStyleProps}
              >
                {secondaryCta}
              </button>
            ) : (
              <span className={secondaryBtnClass} style={secondaryBtnStyleProps}>
                {secondaryCta}
              </span>
            )
          ) : null}
        </div>
      ) : null}
    </div>
  );

  const imageColumn = (
    <div
      className={cn(
        isBoothHero
          ? "overflow-hidden rounded-2xl shadow-2xl shadow-black/30 ring-1 ring-white/10"
          : "overflow-hidden rounded-2xl bg-zinc-100 shadow-[0_16px_48px_rgba(0,0,0,0.12)] ring-1 ring-black/5",
        isStacked ? "mt-8 aspect-[16/10] w-full" : "h-full min-h-[280px] w-full",
      )}
    >
      {sideUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={sideUrl} alt="" className="h-full w-full object-cover" />
      ) : (
        <div
          className={cn(
            "flex h-full min-h-[200px] w-full flex-col items-center justify-center gap-2 text-xs",
            isDark ? "bg-white/5 text-white/40" : "bg-zinc-100 text-zinc-400",
          )}
        >
          Hero image
        </div>
      )}
    </div>
  );

  // items-center so max-w-* children truly center (mx-auto alone fails on stretched flex items).
  const shellClass = cn(
    "relative flex w-full flex-col items-center overflow-hidden",
    isDark ? "text-white" : "text-zinc-900",
    mh,
    p.pullUnderNav === true && p.navFixed !== true && "-mt-14",
    lpFadeIn,
    className,
  );

  if (isSplit) {
    return (
      <div className={shellClass}>
        {backgroundLayer}
        <div
          className={cn(
            "relative z-[1] flex w-full max-w-6xl flex-1",
            isStacked
              ? cn("flex-col justify-center", pxPad, align)
              : cn("grid grid-cols-2 items-center gap-10 lg:gap-14", pxPad),
          )}
        >
          <div className={cn("flex min-w-0 flex-col justify-center", align)}>{copyBlock}</div>
          {imageColumn}
        </div>
      </div>
    );
  }

  return (
    <div className={shellClass}>
      {backgroundLayer}
      <div
        className={cn(
          "relative z-[1] flex w-full flex-1 flex-col justify-center",
          contentCentered
            ? "max-w-3xl items-center text-center"
            : "max-w-5xl items-start text-left",
          pxPad,
        )}
      >
        {copyBlock}
      </div>
    </div>
  );
}

function DetailsPreview({
  p,
  accentHex,
  className,
}: {
  p: Record<string, unknown>;
  accentHex: string;
  className?: string;
}) {
  const { previewLayout, live } = usePreviewCtx();
  const ev = live?.event;
  const n = colsFor(previewLayout);
  const surface = resolveSectionSurface(p, { white: "bg-white", mist: "bg-zinc-50/90" });
  const tiles = normalizeDetailTiles(p);
  const liveValues = resolveDetailLiveValues(ev);
  const iconStyle = str(p.iconStyle) === "dark" ? "dark" : str(p.iconStyle) === "outline" ? "outline" : "accent";
  const stacked = str(p.layout) === "stacked";
  const sectionTitle = propText(p.title);
  const accent = normalizeHex(accentHex, "#4f46e5");

  const gridClass =
    n === 3 ? "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3" : n === 2 ? "grid-cols-1 sm:grid-cols-2" : "grid-cols-1";
  const titleTypo = resolveTitleTypography(p);
  const bodyTypo = resolveBodyTypography(p, { defaultColorClass: "text-zinc-500" });

  const visibleTiles = tiles
    .map((tile, i) => {
      const liveVal = liveValues[i] ?? { primary: "", secondary: "" };
      const primary = sectionCopy(tile.primary, liveVal.primary, live);
      const secondary = sectionCopy(tile.secondary, liveVal.secondary, live);
      return { tile, primary, secondary, index: i };
    })
    .filter(({ primary, secondary, tile }) => {
      if (live && !live.preferSavedCopy) {
        return Boolean(primary || secondary || propText(tile.label));
      }
      return true;
    });

  if (!visibleTiles.length) return null;

  return (
    <div className={cn(surface.className, className)} style={surface.style}>
      <div className={cn("mx-auto max-w-5xl", landingSectionPad(previewLayout))}>
        {sectionTitle ? (
          <h3
            className={cn("mb-8 text-center sm:mb-10", titleTypo.className)}
            style={titleTypo.style}
          >
            {sectionTitle}
          </h3>
        ) : null}
        <div className={cn("grid gap-4 sm:gap-5", gridClass)}>
          {visibleTiles.map(({ tile, primary, secondary, index: i }) => {
            const Ico = detailIconFor(tile.icon);
            const emphasized = p.emphasizeFirst === true && i === 0;
            const hasContent = Boolean(primary || secondary);
            const showPlaceholder = !hasContent && (!live || live.preferSavedCopy);

            return (
              <div
                key={`${tile.label}-${i}`}
                className={cn(
                  "relative overflow-hidden rounded-2xl border bg-white transition-shadow",
                  stacked
                    ? "flex flex-col items-center px-5 py-7 text-center sm:px-6 sm:py-8"
                    : "flex items-start gap-4 p-5 sm:gap-5 sm:p-6",
                  emphasized
                    ? "border-zinc-200 shadow-md ring-1 ring-zinc-900/5"
                    : "border-zinc-100/90 shadow-[0_1px_3px_rgba(0,0,0,0.04)] hover:shadow-md",
                )}
                style={
                  emphasized
                    ? { boxShadow: `0 8px 30px -12px ${accent}55, 0 0 0 1px ${accent}22` }
                    : undefined
                }
              >
                <div
                  className={cn(
                    "flex shrink-0 items-center justify-center rounded-xl",
                    stacked ? "h-12 w-12" : "h-11 w-11",
                    iconStyle === "dark" && "bg-zinc-900 text-white shadow-sm",
                    iconStyle === "outline" && "border border-zinc-200 bg-zinc-50 text-zinc-700",
                    iconStyle === "accent" && "text-white shadow-sm",
                  )}
                  style={
                    iconStyle === "accent"
                      ? { backgroundColor: accent, boxShadow: `0 6px 16px -6px ${accent}99` }
                      : undefined
                  }
                >
                  <Ico className="h-5 w-5" strokeWidth={2} aria-hidden />
                </div>
                <div className={cn("min-w-0 flex-1", stacked && "w-full")}>
                  <p
                    className={cn(
                      "text-[11px] font-semibold uppercase tracking-[0.12em] text-zinc-400",
                      !stacked && "leading-none",
                    )}
                  >
                    {tile.label}
                  </p>
                  {showPlaceholder ? (
                    <div className="mt-3 space-y-2">
                      <p className={cn("text-sm italic text-zinc-300", bodyTypo.className)} style={bodyTypo.style}>
                        Auto-filled from event
                      </p>
                    </div>
                  ) : (
                    <>
                      {primary ? (
                        <p
                          className={cn(
                            "mt-2 font-semibold leading-snug tracking-tight text-zinc-900",
                            stacked ? "text-base sm:text-[17px]" : "text-[15px] sm:text-base",
                            titleTypo.className,
                          )}
                          style={titleTypo.style}
                        >
                          <LandingCopyInline value={primary} />
                        </p>
                      ) : null}
                      {secondary ? (
                        <p
                          className={cn(
                            "mt-1 text-sm leading-relaxed text-zinc-500",
                            bodyTypo.className,
                          )}
                          style={bodyTypo.style}
                        >
                          <LandingCopyInline value={secondary} />
                        </p>
                      ) : null}
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function StatsPreview({
  p,
  accentHex,
  className,
}: {
  p: Record<string, unknown>;
  accentHex: string;
  className?: string;
}) {
  const { previewLayout, live } = usePreviewCtx();
  const ev = live?.event;
  const accent = str(p.accentStyle) === "bold";
  const viewCount = live
    ? Number(ev?.landing_page_view_count ?? 0)
    : 0;
  const rsvpCount = live
    ? Number(ev?.registration_submission_count ?? 0)
    : 0;
  const viewsLabel = propText(p.viewsLabel);
  const rsvpsLabel = propText(p.rsvpsLabel);
  const surface = resolveSectionSurface(p, { white: "bg-white" }, "white");
  const titleTypo = resolveTitleTypography(p);
  const bodyTypo = resolveBodyTypography(p, { defaultColorClass: "text-zinc-500" });

  return (
    <div className={cn(surface.className, landingSectionPad(previewLayout), className)} style={surface.style}>
      <div className="mx-auto flex max-w-4xl flex-wrap items-stretch justify-center gap-5 sm:gap-6">
        {p.showViews === false ? null : live || viewsLabel ? (
          <div className={cn(lpCardSurface, "min-w-[140px] flex-1 p-6 text-center sm:max-w-[200px]")}>
            <p
              className={cn("tabular-nums tracking-tight", titleTypo.className, accent && !titleTypo.style?.color && "font-bold")}
              style={accent && !titleTypo.style?.color ? { ...titleTypo.style, color: accentHex } : titleTypo.style}
            >
              {viewCount}
            </p>
            {viewsLabel ? (
              <p
                className={cn("mt-2 text-[11px] font-semibold uppercase tracking-[0.16em]", bodyTypo.className)}
                style={bodyTypo.style}
              >
                {viewsLabel}
              </p>
            ) : null}
          </div>
        ) : null}
        {p.showRsvps === false ? null : live || rsvpsLabel ? (
          <div className={cn(lpCardSurface, "min-w-[140px] flex-1 p-6 text-center sm:max-w-[200px]")}>
            <p
              className={cn("tabular-nums tracking-tight", titleTypo.className, accent && !titleTypo.style?.color && "font-bold")}
              style={accent && !titleTypo.style?.color ? { ...titleTypo.style, color: accentHex } : titleTypo.style}
            >
              {rsvpCount}
            </p>
            {rsvpsLabel ? (
              <p
                className={cn("mt-2 text-[11px] font-semibold uppercase tracking-[0.16em]", bodyTypo.className)}
                style={bodyTypo.style}
              >
                {rsvpsLabel}
              </p>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}

function AboutPreview({
  p,
  className,
}: {
  p: Record<string, unknown>;
  className?: string;
}) {
  const { previewLayout, live } = usePreviewCtx();
  const ev = live?.event;
  const surface = resolveSectionSurface(p, { white: "bg-white", mist: "bg-[#fafafa]" }, "mist");
  const title = sectionCopy(p.title, ev?.name ? `About ${ev.name}` : "", live);
  const body = landingBodyText(p.body);
  const narrow = p.narrow === true;
  const titleTypo = resolveTitleTypography(p);
  const bodyTypo = resolveBodyTypography(p);

  return (
    <div className={cn(surface.className, landingSectionPad(previewLayout), className)} style={surface.style}>
      <div className={cn("mx-auto", narrow ? "max-w-3xl" : "max-w-4xl")}>
        {title || body ? (
          <>
            {title ? (
              <h3
                className={cn(
                  "text-2xl font-semibold tracking-tight text-zinc-900 sm:text-[1.75rem]",
                  titleTypo.className,
                )}
                style={titleTypo.style}
              >
                <LandingCopyInline value={title} />
              </h3>
            ) : null}
            {body ? (
              <p
                className={cn(
                  "text-[15px] leading-relaxed text-zinc-600 sm:text-base",
                  bodyTypo.className,
                  title ? "mt-5" : "",
                )}
                style={bodyTypo.style}
              >
                <LandingCopyInline value={body} />
              </p>
            ) : null}
          </>
        ) : null}
      </div>
    </div>
  );
}

function RegistrationPreview({
  p,
  accentHex,
  className,
}: {
  p: Record<string, unknown>;
  accentHex: string;
  className?: string;
}) {
  const { live, previewLayout } = usePreviewCtx();
  const card = p.cardStyle !== false;
  const surface = resolveSectionSurface(p, { white: "bg-white", muted: "bg-zinc-50/95" }, "muted");
  const formId = live
    ? resolveRegistrationFormId(p, live.event)
    : p.form_id
      ? String(p.form_id)
      : "";
  const sectionTitle = propText(p.title);
  const sectionSubtitle = propText(p.subtitle);
  const footerNote = propText(p.footerNote);
  const layoutId = str(p.layout).trim();
  const isInvitationRequest = layoutId === "invitation_request";
  const isRsvpPanel = layoutId === "rsvp_panel";
  const isPricingRegister = layoutId === "pricing_register";
  const panelTint = normalizeHex(p.panelTint, "#FFF5F2");
  const submitLabel = propText(p.submitLabel) || (isRsvpPanel ? "RSVP now" : "Request invitation");
  const titleTypo = resolveTitleTypography(p);
  const bodyTypo = resolveBodyTypography(p, { defaultColorClass: "text-zinc-500" });
  const maxWidth = isInvitationRequest || isRsvpPanel || isPricingRegister ? "max-w-2xl" : "max-w-3xl";
  const pricingTiers = Array.isArray(p.pricingTiers) ? p.pricingTiers : [];

  const formShell = (
    <>
      {live ? (
        <LandingLiveForm
          formId={formId}
          live={live}
          sectionTitle={sectionTitle}
          sectionSubtitle={sectionSubtitle}
          showSectionCopy={Boolean(sectionTitle || sectionSubtitle)}
          titleTypography={titleTypo}
          bodyTypography={bodyTypo}
          className="!mt-0"
        />
      ) : isRsvpPanel ? (
        <>
          {sectionTitle ? (
            <p
              {...withTypographySize(
                titleTypo,
                "text-center text-[11px] font-semibold uppercase tracking-[0.22em]",
                { color: accentHex },
              )}
            >
              {sectionTitle}
            </p>
          ) : null}
          {sectionSubtitle ? (
            <p
              {...withTypographySize(
                bodyTypo,
                cn("mt-3 text-center text-[15px] text-zinc-600", sectionTitle ? "" : ""),
              )}
            >
              {sectionSubtitle}
            </p>
          ) : null}
          <div className={cn("grid gap-3 sm:grid-cols-2", sectionTitle || sectionSubtitle ? "mt-8" : "")}>
            <div className={lpFormSkeleton} />
            <div className={lpFormSkeleton} />
            <div className={cn(lpFormSkeleton, "sm:col-span-2")} />
          </div>
          <div className="mt-6">
            <span
              className={cn(lpBtnPrimary, "w-full justify-center sm:w-full")}
              style={{ backgroundColor: accentHex }}
            >
              {submitLabel}
            </span>
          </div>
          {footerNote ? (
            <p className="mt-4 text-center text-xs text-zinc-400"><LandingCopyInline value={footerNote} /></p>
          ) : null}
          {!formId && !p.form_id ? (
            <p className="mt-3 text-center text-xs text-zinc-400">Link a published form in the inspector →</p>
          ) : null}
        </>
      ) : isInvitationRequest ? (
          <>
            {sectionTitle ? (
              <p
                {...withTypographySize(
                  titleTypo,
                  "text-[11px] font-semibold uppercase tracking-[0.22em]",
                  { color: accentHex },
                )}
              >
                {sectionTitle}
              </p>
            ) : null}
            {sectionSubtitle ? (
              <p
                {...withTypographySize(
                  bodyTypo,
                  cn("mt-3 text-[15px] text-zinc-600", sectionTitle ? "" : ""),
                )}
              >
                {sectionSubtitle}
              </p>
            ) : null}
            <div className={cn("grid gap-3 sm:grid-cols-2", sectionTitle || sectionSubtitle ? "mt-8" : "")}>
              <div className={lpFormSkeleton} />
              <div className={lpFormSkeleton} />
              <div className={lpFormSkeleton} />
              <div className={lpFormSkeleton} />
            </div>
            <div className={cn(lpFormSkeleton, "mt-3 h-11")} />
            <div className="mt-6">
              <span className={cn(lpBtnPrimary, "w-full justify-center sm:w-full")} style={{ backgroundColor: accentHex }}>
                Request invitation
              </span>
            </div>
            {footerNote ? (
              <p className="mt-4 text-center text-xs text-zinc-400"><LandingCopyInline value={footerNote} /></p>
            ) : null}
            {!formId && !p.form_id ? (
              <p className="mt-3 text-center text-xs text-zinc-400">Link a published form in the inspector →</p>
            ) : null}
          </>
        ) : (
          <>
            {sectionTitle ? (
              <h3 className={titleTypo.className} style={titleTypo.style}>
                {sectionTitle}
              </h3>
            ) : null}
            {sectionSubtitle ? (
              <p
                className={cn(bodyTypo.className, sectionTitle ? "mt-3" : "")}
                style={bodyTypo.style}
              >
                {sectionSubtitle}
              </p>
            ) : null}
            <div className={cn("space-y-3", sectionTitle || sectionSubtitle ? "mt-8" : "")}>
              <div className={lpFormSkeleton} />
              <div className={lpFormSkeleton} />
              <div className={cn(lpFormSkeleton, "h-24")} />
            </div>
            <div className="mt-8">
              <span className={lpBtnPrimary} style={{ backgroundColor: accentHex }}>
                Submit
              </span>
              {!formId && !p.form_id ? (
                <p className="mt-3 text-xs text-zinc-400">Link a published form in the inspector →</p>
              ) : null}
            </div>
          </>
        )}
    </>
  );

  const pricingTierCards = pricingTiers.length ? (
    <div className={cn("grid gap-3", pricingTiers.length >= 3 ? "sm:grid-cols-3" : "sm:grid-cols-2")}>
      {pricingTiers.map((it, i) => {
        const row = typeof it === "object" && it ? it : {};
        const featured = row.featured === true;
        return (
          <div
            key={i}
            className={cn(
              "rounded-2xl border px-4 py-4 text-center",
              featured ? "border-transparent text-white shadow-md" : "border-zinc-200/90 bg-white",
            )}
            style={featured ? { backgroundColor: accentHex } : undefined}
          >
            <p className={cn("text-xs font-semibold uppercase tracking-wide", featured ? "text-white/80" : "text-zinc-500")}>
              {propText(row.label)}
            </p>
            <p className="mt-2 text-xl font-bold tracking-tight">{propText(row.price)}</p>
            {propText(row.note) ? (
              <p className={cn("mt-1 text-xs", featured ? "text-white/75" : "text-zinc-500")}>{propText(row.note)}</p>
            ) : null}
          </div>
        );
      })}
    </div>
  ) : null;

  if (isPricingRegister) {
    return (
      <div className={cn(landingSectionPad(previewLayout), "bg-white", className)}>
        <div className={cn("mx-auto w-full", maxWidth)}>
          {sectionTitle ? (
            <p
              {...withTypographySize(
                titleTypo,
                "text-center text-[11px] font-semibold uppercase tracking-[0.22em]",
                { color: accentHex },
              )}
            >
              {sectionTitle}
            </p>
          ) : null}
          {sectionSubtitle ? (
            <p
              {...withTypographySize(
                bodyTypo,
                cn("mt-3 text-center text-[15px] text-zinc-600", sectionTitle ? "" : ""),
              )}
            >
              {sectionSubtitle}
            </p>
          ) : null}
          {pricingTierCards ? (
            <div className={cn(sectionTitle || sectionSubtitle ? "mt-8" : "")}>{pricingTierCards}</div>
          ) : null}
          <div className={cn("mt-8", card && cn(lpCardSurface, "p-6 sm:p-8"))}>{formShell}</div>
        </div>
      </div>
    );
  }

  if (isRsvpPanel) {
    return (
      <div className={cn(landingSectionPad(previewLayout), "bg-white", className)}>
        <div
          className={cn("mx-auto w-full rounded-3xl px-6 py-10 sm:px-10 sm:py-12", maxWidth)}
          style={{ backgroundColor: panelTint }}
        >
          {formShell}
        </div>
      </div>
    );
  }

  return (
    <div
      className={cn(landingSectionPad(previewLayout), surface.className, className)}
      style={surface.style}
    >
      <div
        className={cn(
          "mx-auto w-full",
          maxWidth,
          card && !live && cn(lpCardSurface, "p-8 sm:p-10"),
        )}
      >
        {formShell}
      </div>
    </div>
  );
}

function attendeeInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return "?";
}

const ATTENDEE_GRID_COLS: Record<number, string> = {
  1: "grid-cols-1",
  2: "grid-cols-2",
  3: "grid-cols-2 sm:grid-cols-3",
  4: "grid-cols-2 sm:grid-cols-3 lg:grid-cols-4",
  5: "grid-cols-2 sm:grid-cols-3 lg:grid-cols-5",
  6: "grid-cols-2 sm:grid-cols-3 lg:grid-cols-6",
};

function AttendeeAvatar({
  name,
  photoUrl,
  showPhotos,
  size = "md",
}: {
  name: string;
  photoUrl?: string;
  showPhotos: boolean;
  size?: "sm" | "md" | "lg";
}) {
  const dim = size === "sm" ? "h-10 w-10" : size === "lg" ? "h-20 w-20" : "h-14 w-14";
  const text = size === "sm" ? "text-xs" : size === "lg" ? "text-base" : "text-sm";
  const src = showPhotos && photoUrl ? photoUrl : "";
  return (
    <Avatar className={cn(dim, "shrink-0 ring-2 ring-white shadow-sm")}>
      {src ? <AvatarImage src={src} alt={name} /> : null}
      <AvatarFallback className={cn("bg-zinc-100 font-semibold text-zinc-600", text)}>
        {attendeeInitials(name)}
      </AvatarFallback>
    </Avatar>
  );
}

function AttendeesPreview({
  p,
  className,
}: {
  p: Record<string, unknown>;
  className?: string;
}) {
  const { previewLayout, live } = usePreviewCtx();
  const ev = live?.event;
  type AttendeeRow = {
    display?: string;
    subtitle?: string;
    name?: string;
    designation?: string;
    photo_url?: string;
  };
  const attendees = live && Array.isArray(ev?.attendees_preview)
    ? (ev.attendees_preview as AttendeeRow[])
    : [];
  const maxPreview = Math.min(Number(p.maxPreview) || 12, 50);
  const showList = live ? attendees.slice(0, maxPreview) : [];
  const title = propText(p.title);
  const emptyMessage = propText(p.emptyMessage);
  const registeredCount = live ? Number(ev?.registration_submission_count ?? 0) : 0;
  const showPhotos = p.showPhotos !== false;
  const layout = str(p.layout) === "list" ? "list" : "cards";
  const columnsPerRow = Math.min(6, Math.max(1, Number(p.columnsPerRow) || 4));
  const gridColsClass = ATTENDEE_GRID_COLS[columnsPerRow] ?? ATTENDEE_GRID_COLS[4];
  const surface = resolveSectionSurface(p, { white: "bg-white", mist: "bg-zinc-50" });
  const useLiveAttendees = live && !live.preferSavedCopy;

  const editorSamples: AttendeeRow[] = [
    { name: "Alex Morgan", designation: "Marketing Director", photo_url: placeholderImage("team", 0) },
    { name: "Jordan Lee", designation: "Product Lead", photo_url: placeholderImage("team", 1) },
    { name: "Sam Patel", designation: "Engineering Manager", photo_url: placeholderImage("team", 2) },
  ];

  const rows = useLiveAttendees ? showList : editorSamples;
  const titleTypo = resolveTitleTypography(p);
  const bodyTypo = resolveBodyTypography(p, { defaultColorClass: "text-zinc-500" });

  return (
    <div
      className={cn(surface.className, landingSectionPad(previewLayout), className)}
      style={surface.style}
    >
      <div className="mx-auto max-w-5xl">
        {title ? (
          <div className={cn(live ? "flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between" : "")}>
            <h3 className={titleTypo.className} style={titleTypo.style}>
              <LandingCopyInline value={title} />
            </h3>
            {live ? (
              <p className="text-sm font-medium text-zinc-500">{registeredCount} registered</p>
            ) : null}
          </div>
        ) : live ? (
          <p className="text-sm text-zinc-500">{registeredCount} registered</p>
        ) : null}

        {rows.length > 0 ? (
          layout === "cards" ? (
            <ul className={cn("grid gap-4", gridColsClass, title || live ? "mt-8" : "")}>
              {rows.map((row, i) => {
                const name = row.name || row.display || "Guest";
                const designation = row.designation || row.subtitle || "";
                return (
                  <li
                    key={i}
                    className={cn(
                      lpCardSurface,
                      "flex flex-col items-center justify-center gap-3 p-6 text-center",
                    )}
                  >
                    <AttendeeAvatar
                      name={name}
                      photoUrl={row.photo_url}
                      showPhotos={showPhotos}
                      size="lg"
                    />
                    <div className="min-w-0 w-full space-y-1">
                      <p className="text-sm font-semibold leading-snug text-zinc-900 break-words">
                        {name}
                      </p>
                      {designation ? (
                        <p className="text-xs leading-relaxed text-zinc-500 break-words">
                          {designation}
                        </p>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <ul className={cn("divide-y divide-zinc-100", title || live ? "mt-8" : "")}>
              {rows.map((row, i) => {
                const name = row.name || row.display || "Guest";
                const designation = row.designation || row.subtitle || "";
                return (
                  <li key={i} className="flex items-center gap-4 py-4">
                    <AttendeeAvatar name={name} photoUrl={row.photo_url} showPhotos={showPhotos} size="sm" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-zinc-900">{name}</p>
                      {designation ? (
                        <p className="mt-0.5 truncate text-xs text-zinc-500">{designation}</p>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          )
        ) : null}

        {live && showList.length === 0 && emptyMessage ? (
          <p className={cn(bodyTypo.className, title ? "mt-8" : "")} style={bodyTypo.style}>
            <LandingCopyInline value={emptyMessage} />
          </p>
        ) : !live && emptyMessage ? (
          <p className={cn("mt-6 text-sm italic text-zinc-400", title ? "mt-8" : "")}><LandingCopyInline value={emptyMessage} /></p>
        ) : null}
        {!live && rows.length > 0 ? (
          <p className="mt-4 text-center text-[11px] text-zinc-400">
            Sample layout — live registrants appear after publish.
          </p>
        ) : null}
      </div>
    </div>
  );
}

function SharePreview({
  p,
  accentHex,
  className,
}: {
  p: Record<string, unknown>;
  accentHex: string;
  className?: string;
}) {
  const { previewLayout, live } = usePreviewCtx();
  const surface = resolveSectionSurface(p, { white: "bg-white", muted: "bg-zinc-50" });
  const row = previewLayout === "tablet" || previewLayout === "desktop";
  const shareUrl = live?.shareUrl || "";
  const title = propText(p.title);
  const subtitle = propText(p.subtitle);
  const titleTypo = resolveTitleTypography(p);
  const bodyTypo = resolveBodyTypography(p, { defaultColorClass: "text-zinc-500" });

  return (
    <div
      className={cn(landingSectionPad(previewLayout, "wide"), surface.className, className)}
      style={surface.style}
    >
      <div
        className={cn(
          "mx-auto flex max-w-4xl flex-col items-center text-center",
          row && "flex-row items-start justify-between text-left",
        )}
      >
        <div className="max-w-md">
          {title ? (
            <h3 className={titleTypo.className} style={titleTypo.style}>
              <LandingCopyInline value={title} />
            </h3>
          ) : null}
          {subtitle ? (
            <p className={cn(bodyTypo.className, title ? "mt-3" : "")} style={bodyTypo.style}>
              <LandingCopyInline value={subtitle} />
            </p>
          ) : null}
          <div
            className={cn(
              "flex flex-wrap gap-3",
              title || subtitle ? "mt-6" : "",
              previewLayout === "mobile" ? "justify-center" : "justify-start",
            )}
          >
            {p.showCopyLink === false ? null : (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="gap-2 rounded-lg border-zinc-200 bg-white shadow-sm hover:bg-zinc-50"
                onClick={live?.onCopyShare}
                disabled={!live}
              >
                <Share2 className="h-3.5 w-3.5" />
                {live?.copiedShare ? "Copied!" : "Copy link"}
              </Button>
            )}
            {live && shareUrl ? (
              <Button
                type="button"
                size="sm"
                className="gap-2 rounded-lg text-white shadow-md"
                style={{ backgroundColor: accentHex }}
                onClick={() => window.open(shareUrl, "_blank", "noopener,noreferrer")}
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Open page
              </Button>
            ) : (
              <Button
                type="button"
                size="sm"
                className="gap-2 rounded-lg text-white shadow-md"
                style={{ backgroundColor: accentHex }}
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Open page
              </Button>
            )}
          </div>
        </div>
        {p.showQr === false ? null : live && shareUrl ? (
          <div className={cn("mt-10 flex flex-col items-center", row ? "mt-0" : "")}>
            <QRCodeCanvas value={shareUrl} size={128} level="H" includeMargin={false} />
            <p className="mt-3 text-xs text-zinc-400">Scan to share</p>
          </div>
        ) : (
          <div className={cn("mt-10 flex flex-col items-center", row ? "mt-0" : "")}>
            <div className={cn(lpCardSurface, "flex h-32 w-32 items-center justify-center p-0")}>
              <QrCode className="h-14 w-14 text-zinc-300" />
            </div>
            <p className="mt-3 text-xs text-zinc-400">QR export on publish</p>
          </div>
        )}
      </div>
    </div>
  );
}

function TextPreview({
  p,
  className,
}: {
  p: Record<string, unknown>;
  className?: string;
}) {
  const { previewLayout } = usePreviewCtx();
  const align =
    str(p.alignment) === "center" ? "text-center" : str(p.alignment) === "right" ? "text-right" : "text-left";
  const mw =
    str(p.maxWidth) === "full"
      ? "max-w-none"
      : str(p.maxWidth) === "narrow"
        ? "max-w-xl"
        : "max-w-3xl";

  const body = propText(p.body);
  const lead = p.leadStyle === true;
  const surface = resolveSectionSurface(p, { white: "bg-white" }, "white");
  const bodyTypo = resolveBodyTypography(p);

  if (!body) {
    return <div className={cn(surface.className, className)} style={surface.style} />;
  }

  return (
    <div
      className={cn(surface.className, landingSectionPad(previewLayout), className)}
      style={surface.style}
    >
      <div className={cn("mx-auto", mw, align)}>
        <p
          className={cn(
            bodyTypo.className,
            lead && "font-medium",
            !bodyTypo.style?.color && lead && "text-zinc-800",
          )}
          style={bodyTypo.style}
        >
          <LandingCopyInline value={body} />
        </p>
      </div>
    </div>
  );
}

function MediaTextPreview({
  p,
  accentHex,
  className,
}: {
  p: Record<string, unknown>;
  accentHex: string;
  className?: string;
}) {
  const { previewLayout, live } = usePreviewCtx();
  const layout = str(p.layout) === "left" ? "left" : "right";
  const url = editorImageUrl(p.media_url, "mediaEvent", { live });
  const surface = resolveSectionSurface(p, { white: "bg-white", mist: "bg-zinc-50/95" });
  const heading = propText(p.heading);
  const body = propText(p.body);
  const titleTypo = resolveTitleTypography(p);
  const bodyTypo = resolveBodyTypography(p);

  const ratio = str(p.mediaRatio) === "square" ? "aspect-square" : "aspect-video";
  const two = richMediaTwoCol(previewLayout);

  return (
    <div className={cn(surface.className, className)} style={surface.style}>
      <div
        className={cn(
          "mx-auto grid max-w-5xl gap-8 sm:gap-12",
          landingSectionPad(previewLayout),
          two && "grid-cols-2 items-center",
        )}
      >
        <div
          className={cn(
            lpImageFrame,
            ratio,
            two ? (layout === "left" ? "order-1" : "order-2") : "order-2",
          )}
        >
          {url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={url} alt={str(p.mediaAlt)} className="h-full w-full object-cover" />
          ) : (
            <div className="flex h-full min-h-[200px] w-full flex-col items-center justify-center gap-2 bg-gradient-to-br from-zinc-100 to-zinc-50 text-xs text-zinc-400">
              <Calendar className="h-10 w-10 opacity-30" />
              Media
            </div>
          )}
        </div>
        <div className={cn("space-y-4", two ? (layout === "left" ? "order-2" : "order-1") : "order-1")}>
          {heading ? (
            <h3 className={titleTypo.className} style={titleTypo.style}>
              <LandingCopyInline value={heading} />
            </h3>
          ) : null}
          {body ? (
            <p className={cn(bodyTypo.className, !heading && "mt-0")} style={bodyTypo.style}>
              <LandingCopyInline value={body} />
            </p>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function MediaTextListPreview({
  p,
  accentHex,
  className,
}: {
  p: Record<string, unknown>;
  accentHex: string;
  className?: string;
}) {
  const { previewLayout, live } = usePreviewCtx();
  const items = Array.isArray(p.items) ? p.items : [];
  const mediaKeys = ["mediaKeynote", "mediaWorkshop", "mediaNetworking"] as const;
  const heading = propText(p.heading);
  const subheading = propText(p.subheading);
  const n = colsFor(previewLayout);
  const gridClass = n === 3 ? "grid-cols-3" : n === 2 ? "grid-cols-2" : "grid-cols-1";
  const surface = resolveSectionSurface(p, { white: "bg-white" }, "white");
  const titleTypo = resolveTitleTypography(p);
  const bodyTypo = resolveBodyTypography(p, { defaultColorClass: "text-zinc-500" });

  return (
    <div
      className={cn(surface.className, landingSectionPad(previewLayout, "wide"), className)}
      style={surface.style}
    >
      <div className="mx-auto max-w-5xl">
        {heading ? (
          <h3 className={titleTypo.className} style={titleTypo.style}>
            <LandingCopyInline value={heading} />
          </h3>
        ) : null}
        {subheading ? (
          <p
            className={cn("max-w-2xl", bodyTypo.className, heading ? "mt-3" : "")}
            style={bodyTypo.style}
          >
            <LandingCopyInline value={subheading} />
          </p>
        ) : null}
        {items.length > 0 ? (
          <div className={cn("grid gap-6", gridClass, heading || subheading ? "mt-10" : "")}>
            {items.slice(0, 3).map((it, i) => {
              const row = typeof it === "object" && it ? it : {};
              const u = editorImageUrl(row.media_url, mediaKeys[i] ?? "mediaEvent", { live, index: i });
              const itemTitle = propText(row.title);
              const itemBody = propText(row.body);
              return (
                <div key={i} className={cn(lpCardSurface, "overflow-hidden p-0")}>
                  <div className="aspect-[4/3] bg-gradient-to-br from-zinc-100 to-zinc-50">
                    {u ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={u} alt="" className="h-full w-full object-cover" />
                    ) : (
                      <div className="flex h-full items-center justify-center text-[10px] font-medium uppercase tracking-wider text-zinc-400">
                        Slot {i + 1}
                      </div>
                    )}
                  </div>
                  {itemTitle || itemBody ? (
                    <div className="space-y-2 p-5">
                      {itemTitle ? (
                        <p className={cn("font-semibold", titleTypo.className)} style={titleTypo.style}>
                          <LandingCopyInline value={itemTitle} />
                        </p>
                      ) : null}
                      {itemBody ? (
                        <p className={bodyTypo.className} style={bodyTypo.style}>
                          <LandingCopyInline value={itemBody} />
                        </p>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        ) : null}
      </div>
    </div>
  );
}

function FeatureListPreview({
  p,
  accentHex,
  className,
}: {
  p: Record<string, unknown>;
  accentHex: string;
  className?: string;
}) {
  const { previewLayout } = usePreviewCtx();
  const items = Array.isArray(p.items) ? p.items : [];
  const heading = propText(p.heading);
  const style = str(p.listStyle);
  const want2 = Number(p.columns) === 2 && previewLayout !== "mobile";
  const surface = resolveSectionSurface(p, { white: "bg-white" }, "white");
  const titleTypo = resolveTitleTypography(p);
  const bodyTypo = resolveBodyTypography(p);

  return (
    <div
      className={cn(surface.className, landingSectionPad(previewLayout), className)}
      style={surface.style}
    >
      <div className="mx-auto max-w-4xl">
        {heading ? (
          <h3 className={titleTypo.className} style={titleTypo.style}>
            <LandingCopyInline value={heading} />
          </h3>
        ) : null}
        {items.length > 0 ? (
          <ul className={cn("grid gap-5", want2 ? "grid-cols-2" : "grid-cols-1", heading ? "mt-8" : "")}>
            {items.slice(0, 4).map((it, i) => {
              const row = typeof it === "object" && it ? it : {};
              const itemTitle = propText(row.title);
              const itemSubtitle = propText(row.subtitle);
              if (!itemTitle && !itemSubtitle) return null;
              return (
                <li key={i} className={cn(lpCardSurface, "flex gap-4 p-5")}>
                  <span
                    className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-white shadow-sm"
                    style={{ backgroundColor: accentHex }}
                  >
                    {style === "numbered" ? (
                      <span className="text-[11px] font-bold">{i + 1}</span>
                    ) : style === "bullet" ? (
                      <span className="h-1.5 w-1.5 rounded-none bg-white" />
                    ) : (
                      <ListChecks className="h-3.5 w-3.5" />
                    )}
                  </span>
                  <div>
                    {itemTitle ? (
                      <p className={cn("font-medium", titleTypo.className)} style={titleTypo.style}>
                        <LandingCopyInline value={itemTitle} />
                      </p>
                    ) : null}
                    {itemSubtitle ? (
                      <p className={cn(bodyTypo.className, itemTitle ? "mt-1" : "")} style={bodyTypo.style}>
                        {itemSubtitle}
                      </p>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        ) : null}
      </div>
    </div>
  );
}

function EmbedPreview({
  p,
  className,
}: {
  p: Record<string, unknown>;
  className?: string;
}) {
  const { previewLayout, live } = usePreviewCtx();
  const h = Math.min(Math.max(Number(p.minHeight) || 320, 180), 640);
  const surface = resolveSectionSurface(p, { white: "bg-white", mist: "bg-zinc-50" });
  const url = str(p.url).trim();
  const embedOk = /^https:\/\//i.test(url);
  const caption = propText(p.caption);
  const bodyTypo = resolveBodyTypography(p, { defaultColorClass: "text-zinc-500" });

  return (
    <div
      className={cn(landingSectionPad(previewLayout), surface.className, className)}
      style={surface.style}
    >
      <div className="mx-auto max-w-4xl">
        {caption ? (
          <p className={bodyTypo.className} style={bodyTypo.style}>
            <LandingCopyInline value={caption} />
          </p>
        ) : null}
        {live && embedOk ? (
          <iframe
            title={caption || "Embed"}
            src={url}
            className={cn("w-full rounded-2xl bg-zinc-100 ring-1 ring-zinc-200/70", caption ? "mt-6" : "")}
            style={{ minHeight: h }}
            loading="lazy"
            referrerPolicy="no-referrer-when-downgrade"
          />
        ) : (
          <div
            className={cn(
              "flex min-h-[200px] items-center justify-center rounded-2xl bg-zinc-100 text-sm text-zinc-400 ring-1 ring-zinc-200/70",
              caption ? "mt-6" : "",
            )}
            style={{ minHeight: h }}
          >
            {url || "Paste a secure embed URL in the inspector"}
          </div>
        )}
      </div>
    </div>
  );
}
