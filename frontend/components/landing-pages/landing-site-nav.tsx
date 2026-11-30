// @ts-nocheck
/**
 * Navigation block for event landing pages.
 *
 * Layouts (block-catalog "site_navigation"):
 *   logo_left_menu_right  Classic: logo left, links centred, button right
 *   logo_left_links_right Left logo: logo left, links and button grouped right
 *   logo_centered         Centred logo: links left, logo centre, button right
 *   stacked_centered      Stacked: logo on top, links centred underneath
 *   floating_capsule      Capsule: a floating pill that sits off the page edge
 *   plain_minimal         Plain: no bar at all, just type on the page
 *   transparent_over_hero Over hero: glass bar laid over the hero image
 *
 * Keep this file identical in frontend/ and share/.
 */
import { useEffect, useRef, useState } from "react";
import { ArrowRight, Menu, X } from "lucide-react";

import { cn } from "@/lib/utils";
import { openExternalUrlIfValid } from "@/lib/safeRedirect";
import { useLandingPreviewCtx } from "./landing-editor-section-preview";
import { resolveLayoutId } from "./block-catalog";
import { resolveNavLogoUrl } from "./landing-nav-logo";
import { contrastFill, isHexColor } from "./landing-section-surface";
import { LandingCopyInline } from "./landing-rich-text";

function str(v: unknown): string {
  return v == null ? "" : String(v);
}

/** Height a fixed (sticky) nav needs reserved above the next block on the published page. */
export function navReservedHeightClass(layoutId: string): string {
  // Phones collapse every layout to one row (logo + menu button).
  if (layoutId === "floating_capsule") return "h-[76px] sm:h-[84px]";
  if (layoutId === "stacked_centered") return "h-16 sm:h-[112px]";
  return "h-16";
}

/**
 * Nav floats over the hero instead of pushing it down: the "Over hero" layout, or any
 * layout with "Overlay hero" switched on. Only applies when a hero comes right after it.
 */
export function navOverlapsHero(p: Record<string, unknown> | null | undefined): boolean {
  if (!p) return false;
  return resolveLayoutId("site_navigation", p) === "transparent_over_hero" || p.overlay_hero === true;
}

const DARK_BG = "#0a1220";
const BOOTH_GREEN = "#0d2818";

/** Track whether the page (or the editor canvas) has scrolled past the top. */
function useScrolled(enabled: boolean, ref: React.RefObject<HTMLElement>) {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    if (!enabled) {
      setScrolled(false);
      return;
    }
    const el = ref.current;
    if (!el || typeof window === "undefined") return;
    let parent: HTMLElement | null = el.parentElement;
    while (parent && parent !== document.body) {
      const { overflowY } = window.getComputedStyle(parent);
      if (overflowY === "auto" || overflowY === "scroll" || overflowY === "overlay") break;
      parent = parent.parentElement;
    }
    const scrollParent = parent && parent !== document.body ? parent : null;
    const read = () => setScrolled((scrollParent ? scrollParent.scrollTop : window.scrollY || 0) > 8);
    read();
    const target = scrollParent || window;
    target.addEventListener("scroll", read, { passive: true });
    return () => target.removeEventListener("scroll", read);
  }, [enabled, ref]);
  return scrolled;
}

export function SiteNavPreview({
  p,
  accentHex,
  className,
}: {
  p: Record<string, unknown>;
  accentHex: string;
  className?: string;
}) {
  const { previewLayout, scrollToAnchor, live } = useLandingPreviewCtx();
  const ev = live?.event;
  const layoutId = resolveLayoutId("site_navigation", p);
  const isOverHero = layoutId === "transparent_over_hero";
  const isCapsule = layoutId === "floating_capsule";
  const isPlain = layoutId === "plain_minimal";
  const isCentered = layoutId === "logo_centered";
  const isStacked = layoutId === "stacked_centered";
  const isRightGroup = layoutId === "logo_left_links_right";
  const isMobile = previewLayout === "mobile";
  const sticky = p.sticky !== false;
  const navRef = useRef<HTMLElement>(null);
  const scrolled = useScrolled(sticky, navRef);
  const [menuOpen, setMenuOpen] = useState(false);
  useEffect(() => setMenuOpen(false), [previewLayout, layoutId]);

  // ---- Colours ---------------------------------------------------------
  const isBoothGreen = str(p.nav_theme).trim() === "booth_green";
  const customBg = str(p.backgroundColor).trim();
  const customText = str(p.text_color).trim();
  const lightTheme = !isOverHero && str(p.variant) === "light";
  const solidBg = isHexColor(customBg) ? customBg : !isOverHero && isBoothGreen ? BOOTH_GREEN : "";
  const ctaBg = isHexColor(str(p.cta_color)) ? str(p.cta_color).trim() : accentHex;
  const textColor = isHexColor(customText) ? customText : undefined;
  // Light theme → dark type. Plain switches to the light theme when picked (see block-catalog).
  const onLight = lightTheme;

  const companyLogoUrl = str(ev?.company_logo_url) || str(live?.workspaceLogoUrl) || "";
  const logoUrl = resolveNavLogoUrl({
    sectionLogoUrl: p.logo_url,
    companyLogoUrl,
    navVariant: onLight ? "light" : "dark",
  });
  const logoText =
    live && !live.preferSavedCopy ? str(ev?.name).trim() || str(p.logo_text).trim() : str(p.logo_text).trim() || str(ev?.name).trim();
  const ctaLabel = str(p.cta_label).trim();
  const links = (Array.isArray(p.links) ? p.links : [])
    .map((l) => (typeof l === "object" && l ? l : {}))
    .filter((row) => str(row.label).trim());

  // ---- Actions ---------------------------------------------------------
  const go = (e: React.MouseEvent, ext: string, anchor: string) => {
    e.preventDefault();
    e.stopPropagation();
    if (ext.trim()) {
      if (openExternalUrlIfValid(ext.trim())) setMenuOpen(false);
      return;
    }
    if (anchor.trim() && scrollToAnchor) scrollToAnchor(anchor.trim());
    setMenuOpen(false);
  };
  const onLink = (row) => (e) => go(e, str(row.external_url), str(row.anchor_id));
  const onCta = (e) => go(e, str(p.cta_external_url), str(p.cta_anchor_id));

  // ---- Pieces ----------------------------------------------------------
  const textStyle = textColor ? { color: textColor } : undefined;

  const logo = logoUrl ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={logoUrl}
      alt={logoText || "Logo"}
      className={cn("w-auto object-contain", isStacked && !isMobile ? "h-10 max-w-[220px]" : "h-8 max-w-[180px]")}
    />
  ) : logoText ? (
    <span
      className={cn(
        "truncate font-semibold tracking-[-0.01em]",
        isStacked && !isMobile ? "text-xl" : "text-[15px]",
        !textColor && (onLight ? "text-zinc-900" : "text-white"),
      )}
      style={textStyle}
    >
      <LandingCopyInline value={logoText} />
    </span>
  ) : null;

  const linkClass = cn(
    "relative whitespace-nowrap text-[13.5px] font-medium tracking-[-0.005em] transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40",
    isPlain
      ? cn(
          "px-1 py-1.5 after:absolute after:inset-x-1 after:-bottom-0.5 after:h-px after:origin-left after:scale-x-0 after:transition-transform after:duration-300 hover:after:scale-x-100",
          onLight ? "after:bg-zinc-900" : "after:bg-white",
        )
      : "rounded-full px-3.5 py-2",
    !textColor &&
      (onLight
        ? cn("text-zinc-600 hover:text-zinc-950", !isPlain && "hover:bg-zinc-900/[0.05]")
        : cn("text-white/75 hover:text-white", !isPlain && "hover:bg-white/[0.08]")),
  );

  const renderLink = (row, i: number, inMenu = false) => {
    const label = str(row.label).trim();
    if (str(row.style) === "button") {
      return (
        <button
          key={i}
          type="button"
          onClick={onLink(row)}
          className={cn(
            "inline-flex h-9 shrink-0 items-center justify-center rounded-full px-4 text-[13px] font-semibold transition hover:brightness-110",
            inMenu && "h-11 w-full",
          )}
          style={contrastFill(ctaBg)}
        >
          {label}
        </button>
      );
    }
    return (
      <button
        key={i}
        type="button"
        onClick={onLink(row)}
        className={cn(linkClass, inMenu && "w-full rounded-lg px-3 py-3 text-left text-[15px] after:hidden")}
        style={textStyle}
      >
        {label}
      </button>
    );
  };

  const cta = ctaLabel ? (
    isPlain ? (
      <button
        type="button"
        onClick={onCta}
        className={cn(
          "group inline-flex shrink-0 items-center gap-1.5 text-[13.5px] font-semibold transition-colors",
          !textColor && (onLight ? "text-zinc-950" : "text-white"),
        )}
        style={textColor ? { color: textColor } : { color: ctaBg }}
      >
        {ctaLabel}
        <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden />
      </button>
    ) : (
      <button
        type="button"
        onClick={onCta}
        className={cn(
          "inline-flex shrink-0 items-center justify-center rounded-full font-semibold shadow-sm transition hover:brightness-110",
          isCapsule ? "h-10 px-5 text-[13px]" : "h-10 px-5 text-[13px]",
        )}
        style={contrastFill(ctaBg)}
      >
        {ctaLabel}
      </button>
    )
  ) : null;

  const burger = (
    <button
      type="button"
      onClick={() => setMenuOpen((o) => !o)}
      className={cn(
        "inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-colors",
        !textColor && (onLight ? "text-zinc-900 hover:bg-zinc-900/[0.06]" : "text-white hover:bg-white/10"),
      )}
      style={textStyle}
      aria-expanded={menuOpen}
      aria-label={menuOpen ? "Close menu" : "Open menu"}
    >
      {menuOpen ? <X className="h-5 w-5" aria-hidden /> : <Menu className="h-5 w-5" aria-hidden />}
    </button>
  );

  // ---- Surface ---------------------------------------------------------
  const shadow = scrolled && sticky;
  // Overlay hero: see-through at the top of the page, the normal bar once scrolled.
  const clearOverHero = p.overlay_hero === true && !isOverHero && !shadow;
  let barClass = "";
  let barStyle: React.CSSProperties | undefined;
  if (clearOverHero) {
    barClass = "bg-transparent";
  } else if (solidBg) {
    barStyle = { backgroundColor: solidBg };
    barClass = cn(shadow && "shadow-[0_8px_24px_-12px_rgba(0,0,0,0.35)]");
  } else if (isOverHero) {
    barClass = cn(
      "border-b border-white/[0.08] backdrop-blur-xl",
      shadow ? "bg-[#0a1220]/85 shadow-[0_8px_24px_-12px_rgba(0,0,0,0.45)]" : "bg-[#0a1220]/35",
    );
  } else if (isPlain) {
    barClass = shadow
      ? onLight
        ? "bg-white/80 backdrop-blur-xl shadow-[0_1px_0_rgba(0,0,0,0.06)]"
        : "bg-[#0a1220]/80 backdrop-blur-xl"
      : "bg-transparent";
  } else if (lightTheme) {
    barClass = cn(
      "border-b border-zinc-200/70 bg-white/90 backdrop-blur-xl",
      shadow && "shadow-[0_8px_24px_-16px_rgba(16,24,40,0.25)]",
    );
  } else {
    barStyle = { backgroundColor: DARK_BG };
    barClass = cn("border-b border-white/[0.06]", shadow && "shadow-[0_8px_24px_-12px_rgba(0,0,0,0.45)]");
  }

  // Capsule: the outer strip is transparent; the pill carries the colour.
  let pillClass = "";
  let pillStyle: React.CSSProperties | undefined;
  if (isCapsule) {
    if (solidBg) pillStyle = { backgroundColor: solidBg };
    pillClass = cn(
      "rounded-full ring-1 backdrop-blur-xl transition-shadow duration-300",
      solidBg
        ? "ring-black/5"
        : lightTheme
          ? "bg-white/85 ring-zinc-900/[0.08]"
          : "bg-[#0a1220]/95 ring-white/10",
      shadow ? "shadow-[0_18px_40px_-18px_rgba(0,0,0,0.45)]" : "shadow-[0_10px_30px_-18px_rgba(0,0,0,0.35)]",
    );
  }

  const menuSurface = solidBg
    ? { style: { backgroundColor: solidBg }, className: "" }
    : onLight
      ? { className: "bg-white", style: undefined }
      : { className: isBoothGreen ? "bg-[#0d2818]" : "bg-[#0a1220]", style: undefined };

  // ---- Rows ------------------------------------------------------------
  const half = Math.ceil(links.length / 2);
  let row: React.ReactNode;
  if (isMobile) {
    row = (
      <div className="flex min-h-[60px] items-center justify-between gap-3 px-5 py-2">
        <div className="flex min-w-0 items-center">{logo}</div>
        {burger}
      </div>
    );
  } else if (isCentered) {
    row = (
      <div className="mx-auto grid min-h-[64px] max-w-6xl grid-cols-[1fr_auto_1fr] items-center gap-6 px-8 py-2.5 lg:px-10">
        <div className="flex min-w-0 flex-wrap items-center gap-1 justify-self-start">
          {links.slice(0, half).map((r, i) => renderLink(r, i))}
        </div>
        <div className="flex items-center justify-self-center">{logo}</div>
        <div className="flex min-w-0 flex-wrap items-center justify-end gap-1 justify-self-end">
          {links.slice(half).map((r, i) => renderLink(r, half + i))}
          {cta ? <span className="ml-2">{cta}</span> : null}
        </div>
      </div>
    );
  } else if (isStacked) {
    row = (
      <div className="mx-auto max-w-6xl px-8 lg:px-10">
        <div className="relative flex min-h-[60px] items-center justify-center pt-2">
          {logo}
          {cta ? <div className="absolute right-0 top-1/2 -translate-y-1/2 pt-2">{cta}</div> : null}
        </div>
        {links.length ? (
          <div
            className={cn(
              "flex flex-wrap items-center justify-center gap-1 border-t py-1.5",
              onLight ? "border-zinc-900/[0.07]" : "border-white/[0.08]",
            )}
          >
            {links.map((r, i) => renderLink(r, i))}
          </div>
        ) : (
          <div className="h-2" />
        )}
      </div>
    );
  } else if (isRightGroup || isPlain) {
    row = (
      <div className="mx-auto flex min-h-[64px] max-w-6xl items-center justify-between gap-6 px-8 py-2.5 lg:px-10">
        <div className="flex min-w-0 items-center">{logo}</div>
        <div className={cn("flex items-center", isPlain ? "gap-6" : "gap-1")}>
          {links.map((r, i) => renderLink(r, i))}
          {cta ? (
            <span className={cn(!isPlain && "ml-3 border-l pl-4", onLight ? "border-zinc-200" : "border-white/10")}>{cta}</span>
          ) : null}
        </div>
      </div>
    );
  } else {
    // Classic, Over hero and Capsule share the three-column row.
    row = (
      <div
        className={cn(
          "mx-auto grid items-center gap-4",
          isCapsule ? "min-h-[56px] grid-cols-[1fr_auto_1fr] py-1.5 pl-6 pr-2" : "min-h-[64px] max-w-6xl grid-cols-[1fr_auto_1fr] px-8 py-2.5 lg:px-10",
        )}
      >
        <div className="flex min-w-0 items-center justify-self-start">{logo}</div>
        <div className="flex flex-wrap items-center justify-center gap-0.5 justify-self-center">
          {links.map((r, i) => renderLink(r, i))}
        </div>
        <div className="flex items-center justify-self-end">{cta}</div>
      </div>
    );
  }

  const mobileMenu =
    isMobile && menuOpen ? (
      <div
        className={cn(
          "px-4 pb-4 pt-2",
          isCapsule ? "mt-2 rounded-3xl ring-1 ring-black/5" : "border-t",
          onLight ? "border-zinc-200" : "border-white/10",
          menuSurface.className,
        )}
        style={menuSurface.style}
      >
        <div className="flex flex-col gap-0.5">{links.map((r, i) => renderLink(r, i, true))}</div>
        {ctaLabel ? (
          <button
            type="button"
            onClick={onCta}
            className="mt-3 inline-flex h-11 w-full items-center justify-center rounded-full text-sm font-semibold"
            style={contrastFill(ctaBg)}
          >
            {ctaLabel}
          </button>
        ) : null}
      </div>
    ) : null;

  if (isCapsule) {
    return (
      <nav
        ref={navRef}
        className={cn("relative z-30 w-full bg-transparent px-4 pt-3 sm:px-6", className)}
        data-lp-sticky={sticky ? "true" : "false"}
      >
        <div className="mx-auto max-w-5xl">
          <div className={pillClass} style={pillStyle}>
            {row}
          </div>
          {mobileMenu}
        </div>
      </nav>
    );
  }

  return (
    <nav
      ref={navRef}
      className={cn("relative z-30 w-full transition-[background-color,box-shadow] duration-300", barClass, className)}
      style={barStyle}
      data-lp-sticky={sticky ? "true" : "false"}
    >
      {row}
      {mobileMenu}
    </nav>
  );
}
