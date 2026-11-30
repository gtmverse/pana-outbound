// @ts-nocheck
import { useEffect, useState } from "react";
import {
  Calendar,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  Mail,
  Phone,
  Gift,
  MapPin,
  Users,
  Target,
  BarChart3,
  TrendingUp,
  Building2,
  Zap,
  ArrowRight,
  QrCode,
  Smartphone,
  Share2,
  Check,
  Linkedin,
  Play,
  FileText,
  ClipboardList,
  Layers,
  Award,
  Quote,
  type LucideIcon,
} from "lucide-react";
import { QRCodeCanvas } from "qrcode.react";

import { cn } from "@/lib/utils";
import { openExternalUrlIfValid } from "@/lib/safeRedirect";
import { resolveLayoutId } from "./block-catalog";
import {
  landingSectionPad,
  resolveRegistrationFormId,
  normalizeAgendaDays,
} from "./landing-live-helpers";
import { LandingLiveForm } from "./LandingLiveForm";
import { safeEmbedSrc } from "@/components/forms/field-utils";
import { useLandingPreviewCtx } from "./landing-editor-section-preview";
import {
  lpBtnPrimary,
  lpBtnSecondary,
  lpCard,
  lpCardSurface,
  lpCardInteractive,
  lpEyebrow,
  lpFormSkeleton,
  lpImageFrame,
  lpAvatarFallback,
  lpFadeIn,
  lpSectionIntroMb,
} from "./landing-section-design";
import { buttonTextColor, contrastFill, foregroundOnHex, readableForeground } from "./landing-hero-helpers";
import { contrastTextStyle, mixHex, normalizeHex, resolveSectionBackgroundHex, resolveSectionSurface, chosenBlockFill } from "./landing-section-surface";
import {
  normalizeWhyMeetUsItems,
  resolveWhyIconTileAppearance,
  whyMeetUsGridCols,
  whyMeetUsIconFor,
  type WhyMeetUsHighlight,
} from "./landing-why-meet-us-section";
import { editorImageUrl, placeholderImage, resolvePrizeImageUrl } from "./landing-placeholder-images";
import { landingFontStack } from "./landing-google-fonts";
import { resolveBodyTypography, resolveTitleTypography, withTypographySize } from "./landing-section-typography";
import { LandingCopyInline } from "./landing-rich-text";

function str(v: unknown): string {
  return v == null ? "" : String(v);
}

function propText(v: unknown): string {
  return str(v).trim();
}

const METRIC_ICON_MAP: Record<string, LucideIcon> = {
  building: Building2,
  trending: TrendingUp,
  users: Users,
  zap: Zap,
  target: Target,
};

function resolveMetricIcon(name: unknown): LucideIcon {
  const key = str(name).toLowerCase();
  return METRIC_ICON_MAP[key] ?? whyMeetUsIconFor(name);
}

const DELIVERABLE_ICON_MAP: Record<string, LucideIcon> = {
  workbook: FileText,
  presentation: FileText,
  templates: ClipboardList,
  check: ClipboardList,
  tools: Layers,
  layers: Layers,
  certificate: Award,
  award: Award,
};

function deliverableIconFor(name: unknown): LucideIcon {
  const key = str(name).toLowerCase();
  return DELIVERABLE_ICON_MAP[key] ?? whyMeetUsIconFor(name);
}

function LandingQrPanel({
  shareUrl,
  caption,
  accent,
  size = 128,
}: {
  shareUrl: string;
  caption: string;
  accent: string;
  size?: number;
}) {
  return (
    <div className="flex flex-col items-center">
      <div className="relative mx-auto w-[min(100%,220px)] rounded-[2rem] border-[6px] border-zinc-900 bg-zinc-900 p-2 shadow-xl">
        <div className="overflow-hidden rounded-[1.35rem] bg-white px-3 pb-4 pt-6">
          <div className="mx-auto mb-3 h-1.5 w-12 rounded-full bg-zinc-200" />
          {shareUrl ? (
            <QRCodeCanvas value={shareUrl} size={size} level="H" includeMargin={false} />
          ) : (
            <div className="mx-auto flex h-[128px] w-[128px] items-center justify-center rounded-xl bg-zinc-50">
              <QrCode className="h-12 w-12 text-zinc-300" />
            </div>
          )}
        </div>
      </div>
      {caption ? (
        <p className="mt-4 max-w-[220px] text-center text-sm font-medium text-zinc-600"><LandingCopyInline value={caption} /></p>
      ) : null}
      {!shareUrl ? (
        <p className="mt-1 text-center text-[11px] text-zinc-400">QR appears when the page is published</p>
      ) : null}
      <Smartphone className="sr-only" style={{ color: accent }} aria-hidden />
    </div>
  );
}

function SectionShell({
  children,
  className,
  p,
  defaultBg = "white",
}: {
  children: React.ReactNode;
  className?: string;
  p: Record<string, unknown>;
  defaultBg?: string;
}) {
  const { previewLayout } = useLandingPreviewCtx();
  const surface = resolveSectionSurface(p, { white: "bg-white", mist: "bg-[#fafafa]", muted: "bg-zinc-50" }, defaultBg);
  const fontFamily = landingFontStack(str(p.fontFamily).trim());
  const align = str(p.textAlign).trim();
  const style = {
    ...surface.style,
    ...(fontFamily ? { fontFamily } : {}),
    ...(align === "left" || align === "center" || align === "right" ? { textAlign: align as "left" | "center" | "right" } : {}),
  };
  return (
    <div className={cn(surface.className, landingSectionPad(previewLayout), lpFadeIn, className)} style={style}>
      <div className="mx-auto max-w-5xl">{children}</div>
    </div>
  );
}

function SectionHeader({
  p,
  titleKey = "title",
  subtitleKey = "subheadline",
  align,
}: {
  p: Record<string, unknown>;
  titleKey?: string;
  subtitleKey?: string;
  align?: "center" | "left";
}) {
  const title = propText(p[titleKey]) || propText(p.headline) || propText(p.heading);
  const subtitle = propText(p[subtitleKey]) || propText(p.subtitle);
  const titleTypo = resolveTitleTypography(p);
  const bodyTypo = resolveBodyTypography(p, { defaultColorClass: "text-zinc-500" });
  const uppercase = p.titleStyle === "uppercase";
  const centered = align === "center" || (align == null && uppercase);
  if (!title && !subtitle) return null;
  return (
    <div className={cn(lpSectionIntroMb, centered ? "text-center" : "text-center sm:text-left")}>
      {title ? (
        <h3
          className={cn(
            titleTypo.className,
            uppercase &&
              "!text-sm !font-bold uppercase tracking-[0.18em] text-[#0a2540] sm:!text-base",
            !uppercase && "text-2xl font-semibold tracking-tight text-zinc-900 sm:text-[1.75rem]",
          )}
          style={titleTypo.style}
        >
          <LandingCopyInline value={title} />
        </h3>
      ) : null}
      {subtitle ? (
        <p
          className={cn(
            bodyTypo.className,
            title ? "mt-3" : "",
            "mx-auto max-w-2xl text-[15px] leading-relaxed text-zinc-500 sm:text-base",
            !centered && !uppercase && "sm:mx-0",
          )}
          style={bodyTypo.style}
        >
          <LandingCopyInline value={subtitle} />
        </p>
      ) : null}
    </div>
  );
}

function BulletList({
  items,
  accentHex,
}: {
  items: string[];
  accentHex: string;
}) {
  const accent = normalizeHex(accentHex, "#4f46e5");
  if (!items.length) return null;
  return (
    <ul className="space-y-3">
      {items.map((line, i) => (
        <li key={i} className="flex gap-3 text-sm leading-relaxed text-zinc-600">
          <span
            className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-white shadow-sm"
            style={contrastFill(accent)}
          >
            <span className="text-[10px] font-bold">✓</span>
          </span>
          <span className="min-w-0 pt-0.5"><LandingCopyInline value={line} /></span>
        </li>
      ))}
    </ul>
  );
}

function parseCountdownEnd(raw: unknown): Date | null {
  const s = str(raw).trim();
  if (!s) return null;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}

function defaultCountdownEnd(): Date {
  const d = new Date();
  d.setDate(d.getDate() + 14);
  d.setSeconds(0, 0);
  return d;
}

function countdownPartsFromEnd(end: Date, nowMs: number) {
  const totalSecs = Math.max(0, Math.floor((end.getTime() - nowMs) / 1000));
  const days = Math.floor(totalSecs / 86400);
  const hrs = Math.floor((totalSecs % 86400) / 3600);
  const mins = Math.floor((totalSecs % 3600) / 60);
  const secs = totalSecs % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return [
    { label: "Days", value: pad(days) },
    { label: "Hrs", value: pad(hrs) },
    { label: "Mins", value: pad(mins) },
    { label: "Secs", value: pad(secs) },
  ];
}

function useLiveCountdown(endRaw: unknown) {
  const [fallbackEnd] = useState(() => defaultCountdownEnd());
  const end = parseCountdownEnd(endRaw) ?? fallbackEnd;
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);
  return countdownPartsFromEnd(end, nowMs);
}

export function CtaBannerPreview({
  p,
  accentHex,
  className,
}: {
  p: Record<string, unknown>;
  accentHex: string;
  className?: string;
}) {
  const { previewLayout, scrollToAnchor, live } = useLandingPreviewCtx();
  const layoutId = resolveLayoutId("cta_banner", p);
  const headline = propText(p.headline);
  const sub = propText(p.subheadline);
  const btn = propText(p.buttonText);
  const stack = previewLayout === "mobile" || layoutId === "split_image";
  const isMinimal = layoutId === "minimal_centered";
  const isBand = layoutId === "full_width_band" || layoutId === "limited_seats_band";
  const imgUrl = editorImageUrl(p.imageUrl, "ctaBanner", { live });
  const bandColor = normalizeHex(propText(p.bandColor) || accentHex, "#6366F1");
  const buttonBg = propText(p.buttonBg);
  const buttonColor = propText(p.buttonColor);
  const titleTypo = resolveTitleTypography(p);
  const bodyTypo = resolveBodyTypography(p, {
    defaultColorClass:
      isBand || layoutId === "countdown_register" ? "text-white/80" : "text-zinc-600",
  });
  const countdownParts = useLiveCountdown(p.countdownEndsAt);

  const onCta = (e: React.MouseEvent, anchor?: string, url?: string) => {
    if (url && openExternalUrlIfValid(url)) return;
    e.preventDefault();
    const target = anchor || propText(p.buttonAnchor);
    if (target) scrollToAnchor?.(target);
  };

  if (layoutId === "countdown_register") {
    const btnLabel = btn || "Register now";
    const btnAnchor = str(p.buttonAnchor).trim() || "registration";
    const btnUrl = propText(p.buttonUrl);
    const ctaBg = buttonBg || "#ffffff";
    const ctaFg = buttonTextColor(buttonColor, ctaBg, accentHex);

    return (
      <div
        className={cn("text-white", landingSectionPad(previewLayout), lpFadeIn, className)}
        style={{ backgroundColor: bandColor }}
      >
        <div
          className={cn(
            "mx-auto flex max-w-6xl items-center gap-8",
            stack || previewLayout === "mobile" ? "flex-col text-center" : "flex-row justify-between",
          )}
        >
          <div className={stack || previewLayout === "mobile" ? "w-full" : "max-w-xl"}>
            {headline ? (
              <h3
                className={cn("text-2xl font-semibold tracking-tight sm:text-3xl", titleTypo.className)}
                style={titleTypo.style}
              >
                <LandingCopyInline value={headline} />
              </h3>
            ) : null}
            {sub ? (
              <p
                className={cn("mt-2 text-[15px] leading-relaxed text-white/80 sm:text-base", bodyTypo.className)}
                style={bodyTypo.style}
              >
                <LandingCopyInline value={sub} />
              </p>
            ) : null}
            <div
              className={cn(
                "mt-6 flex gap-4 sm:gap-6",
                stack || previewLayout === "mobile" ? "justify-center" : "justify-start",
              )}
            >
              {countdownParts.map(({ label, value }) => (
                <div key={label} className="text-center">
                  <p className="text-2xl font-bold tabular-nums sm:text-3xl">{value}</p>
                  <p className="mt-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-white/70">
                    {label}
                  </p>
                </div>
              ))}
            </div>
          </div>
          {btnLabel ? (
            live ? (
              <button
                type="button"
                onClick={(e) => onCta(e, btnAnchor, btnUrl)}
                className={cn(lpBtnPrimary, "shrink-0")}
                style={{ backgroundColor: ctaBg, color: ctaFg }}
              >
                {btnLabel}
              </button>
            ) : (
              <span
                className={cn(lpBtnPrimary, "shrink-0")}
                style={{ backgroundColor: ctaBg, color: ctaFg }}
              >
                {btnLabel}
              </span>
            )
          ) : null}
        </div>
      </div>
    );
  }

  if (layoutId === "limited_seats_band") {
    const btnLabel = btn || "Reserve your seat";
    const btnAnchor = str(p.buttonAnchor).trim() || "registration";
    const btnUrl = propText(p.buttonUrl);
    const ctaBg = buttonBg || "#ffffff";
    const ctaFg = buttonTextColor(buttonColor, ctaBg, accentHex);

    return (
      <div
        className={cn("text-white", landingSectionPad(previewLayout), lpFadeIn, className)}
        style={{ backgroundColor: bandColor }}
      >
        <div
          className={cn(
            "mx-auto flex max-w-6xl items-center gap-6 rounded-2xl px-6 py-8 sm:px-10",
            previewLayout === "mobile" ? "flex-col text-center" : "flex-row justify-between",
          )}
        >
          <div className={previewLayout === "mobile" ? "w-full" : "max-w-2xl"}>
            {headline ? (
              <h3
                className={cn("text-xl font-semibold tracking-tight sm:text-2xl", titleTypo.className)}
                style={titleTypo.style}
              >
                <LandingCopyInline value={headline} />
              </h3>
            ) : null}
            {sub ? (
              <p
                className={cn("mt-2 text-[15px] leading-relaxed text-white/85 sm:text-base", bodyTypo.className)}
                style={bodyTypo.style}
              >
                <LandingCopyInline value={sub} />
              </p>
            ) : null}
          </div>
          {btnLabel ? (
            live ? (
              <button
                type="button"
                onClick={(e) => onCta(e, btnAnchor, btnUrl)}
                className="inline-flex shrink-0 items-center justify-center rounded-xl px-6 py-2.5 text-sm font-semibold shadow-sm transition-all duration-200 hover:opacity-95 active:scale-[0.98]"
                style={{ backgroundColor: ctaBg, color: ctaFg }}
              >
                {btnLabel}
              </button>
            ) : (
              <span
                className="inline-flex shrink-0 items-center justify-center rounded-xl px-6 py-2.5 text-sm font-semibold shadow-sm"
                style={{ backgroundColor: ctaBg, color: ctaFg }}
              >
                {btnLabel}
              </span>
            )
          ) : null}
        </div>
      </div>
    );
  }

  if (layoutId === "dual_action_cards") {
    const panelTint = propText(p.panelTint) || "#F3EFFF";
    const leftHeadline = propText(p.leftHeadline);
    const leftSub = propText(p.leftSubheadline);
    const leftBtn = propText(p.leftButtonText);
    const rightHeadline = propText(p.rightHeadline);
    const rightSub = propText(p.rightSubheadline);
    const rightBtn = propText(p.rightButtonText);
    const leftBg = buttonBg || "#4f46e5";
    const leftFg = buttonTextColor(buttonColor, leftBg, "#ffffff");
    const rightBg =
      propText(p.secondaryButtonBg) === "transparent"
        ? "transparent"
        : propText(p.secondaryButtonBg) || "#ffffff";
    const rightFg = buttonTextColor(
      propText(p.secondaryButtonColor),
      rightBg === "transparent" ? "#ffffff" : rightBg,
      accentHex,
    );

    return (
      <SectionShell p={p} className={cn("!py-14 sm:!py-16", className)} defaultBg="white">
        <div className={cn("gap-5", previewLayout === "mobile" ? "flex flex-col" : "grid grid-cols-2")}>
          <div
            className="rounded-2xl border border-zinc-200/80 p-6 sm:p-8"
            style={{ backgroundColor: panelTint }}
          >
            {leftHeadline ? (
              <h3
                {...withTypographySize(
                  titleTypo,
                  "text-sm font-bold uppercase tracking-[0.14em] text-[#1A1A1A]",
                )}
              >
                <LandingCopyInline value={leftHeadline} />
              </h3>
            ) : null}
            {leftSub ? (
              <p {...withTypographySize(bodyTypo, "mt-2 text-sm text-zinc-600")}><LandingCopyInline value={leftSub} /></p>
            ) : null}
            {leftBtn ? (
              <button
                type="button"
                onClick={(e) =>
                  onCta(e, propText(p.leftButtonAnchor), propText(p.leftButtonUrl))
                }
                className={cn(lpBtnPrimary, "mt-6")}
                style={{ backgroundColor: leftBg, color: leftFg }}
              >
                {leftBtn}
              </button>
            ) : null}
          </div>
          <div
            className="rounded-2xl border border-zinc-200/80 p-6 sm:p-8"
            style={{ backgroundColor: panelTint }}
          >
            {rightHeadline ? (
              <h3
                {...withTypographySize(
                  titleTypo,
                  "text-sm font-bold uppercase tracking-[0.14em] text-[#1A1A1A]",
                )}
              >
                <LandingCopyInline value={rightHeadline} />
              </h3>
            ) : null}
            {rightSub ? (
              <p {...withTypographySize(bodyTypo, "mt-2 text-sm text-zinc-600")}><LandingCopyInline value={rightSub} /></p>
            ) : null}
            {rightBtn ? (
              <button
                type="button"
                onClick={(e) =>
                  onCta(e, propText(p.rightButtonAnchor), propText(p.rightButtonUrl))
                }
                className="mt-6 inline-flex items-center justify-center rounded-xl border-2 px-6 py-2.5 text-sm font-semibold transition-colors hover:opacity-90"
                style={{
                  backgroundColor: rightBg,
                  borderColor: rightFg,
                  color: rightFg,
                }}
              >
                {rightBtn}
              </button>
            ) : null}
          </div>
        </div>
      </SectionShell>
    );
  }

  const btnUrl = propText(p.buttonUrl);
  const primaryBg = buttonBg || (isBand ? "#ffffff" : "#4f46e5");
  const primaryFg = buttonTextColor(buttonColor, primaryBg, isBand ? accentHex : "#ffffff");

  const copy = (
    <>
      {headline ? (
        <h3
          className={cn("text-2xl font-semibold tracking-tight sm:text-3xl", titleTypo.className)}
          style={titleTypo.style}
        >
          <LandingCopyInline value={headline} />
        </h3>
      ) : null}
      {sub ? (
        <p
          className={cn("mt-3 text-[15px] leading-relaxed sm:text-base", bodyTypo.className)}
          style={bodyTypo.style}
        >
          <LandingCopyInline value={sub} />
        </p>
      ) : null}
      {btn ? (
        <div className="mt-6">
          {isMinimal ? (
            <button
              type="button"
              onClick={(e) => onCta(e, undefined, btnUrl)}
              className="text-sm font-semibold underline underline-offset-4"
              style={{ color: buttonTextColor(buttonColor, "#ffffff", accentHex) }}
            >
              {btn}
            </button>
          ) : (
            <button
              type="button"
              onClick={(e) => onCta(e, undefined, btnUrl)}
              className={lpBtnPrimary}
              style={{ backgroundColor: primaryBg, color: primaryFg }}
            >
              {btn}
            </button>
          )}
        </div>
      ) : null}
    </>
  );

  if (layoutId === "full_width_band") {
    return (
      <div
        className={cn(
          "relative overflow-hidden text-center text-white",
          landingSectionPad(previewLayout),
          lpFadeIn,
          className,
        )}
        style={{ backgroundColor: bandColor }}
      >
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-br from-white/10 via-transparent to-black/10" />
        <div className="relative mx-auto max-w-3xl">{copy}</div>
      </div>
    );
  }

  if (layoutId === "split_image") {
    return (
      <SectionShell p={p} className={cn("!py-14 sm:!py-16", className)} defaultBg="white">
        <div
          className={cn(
            "gap-10 lg:gap-16",
            stack ? "flex flex-col" : "grid grid-cols-2 items-center",
          )}
        >
          <div>{copy}</div>
          <div className={cn(lpImageFrame, "aspect-[4/3] w-full")}>
            {imgUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={imgUrl} alt="" className="h-full w-full object-cover" />
            ) : (
              <div className="flex h-full min-h-[180px] items-center justify-center bg-zinc-100 text-xs text-zinc-400">
                Image
              </div>
            )}
          </div>
        </div>
      </SectionShell>
    );
  }

  return (
    <SectionShell p={p} className={className} defaultBg="mist">
      <div className="mx-auto max-w-3xl text-center">{copy}</div>
    </SectionShell>
  );
}

function faqRows(p: Record<string, unknown>): { question: string; answer: string }[] {
  const items = Array.isArray(p.items) ? p.items : [];
  return items
    .map((it) => {
      const row = typeof it === "object" && it ? it : {};
      return { question: propText(row.question), answer: propText(row.answer) };
    })
    .filter((row) => row.question || row.answer);
}

function faqPreviewRows(p: Record<string, unknown>, live?: boolean) {
  const rows = faqRows(p);
  if (rows.length) return rows;
  if (live) return [];
  return [
    { question: "Who should attend?", answer: "Marketing, sales, and event leaders who want practical playbooks they can use right away." },
    { question: "Is there a virtual option?", answer: "Yes — select virtual registration and we will email your access link before the event." },
    { question: "What’s included in the ticket?", answer: "Sessions, lunch, and access to recordings for 30 days after the event." },
    { question: "Can I bring a colleague?", answer: "Yes. Add extra seats at checkout, or email us if you need a team invoice." },
  ];
}

function FaqAccordionRow({
  question,
  answer,
  open,
  onToggle,
  questionStyle,
  answerStyle,
}: {
  question: string;
  answer: string;
  open: boolean;
  onToggle: () => void;
  questionStyle?: { color?: string };
  answerStyle?: { color?: string };
}) {
  if (!question && !answer) return null;
  return (
    <div>
      <button
        type="button"
        className="flex w-full items-center justify-between gap-4 py-5 text-left"
        onClick={onToggle}
      >
        <span className="text-[15px] font-semibold leading-snug text-zinc-900" style={questionStyle}>
          <LandingCopyInline value={question} />
        </span>
        <ChevronDown
          className={cn("h-4 w-4 shrink-0 text-zinc-400 transition-transform duration-200", open && "rotate-180")}
        />
      </button>
      <div
        className={cn(
          "grid transition-all duration-200 ease-out",
          open ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0",
        )}
      >
        <div className="overflow-hidden">
          {answer ? (
            <p className="pb-5 text-sm leading-relaxed text-zinc-600" style={answerStyle}>
              <LandingCopyInline value={answer} />
            </p>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export function FaqPreview({ p, className, accentHex = "#5D3FD3" }: { p: Record<string, unknown>; className?: string; accentHex?: string }) {
  const layoutId = resolveLayoutId("faq", p);
  const [open, setOpen] = useState<number | null>(0);
  const { previewLayout, scrollToAnchor, live } = useLandingPreviewCtx();
  const stack = previewLayout === "mobile";
  const accent = normalizeHex(accentHex, "#5D3FD3");
  const surfaceHex = resolveSectionBackgroundHex(p, "white") || "#ffffff";
  const questionStyle = contrastTextStyle(surfaceHex, "#18181b");
  const answerStyle = contrastTextStyle(surfaceHex, "#52525b");
  const mutedStyle = contrastTextStyle(surfaceHex, "#71717a");
  const items = faqPreviewRows(p, Boolean(live));
  const pricingTiers = Array.isArray(p.pricingTiers) ? p.pricingTiers : [];
  const registerTitle = propText(p.registerTitle) || "Register now";
  const registerButtonText = propText(p.registerButtonText) || "Register now";
  const registerAnchor = str(p.registerButtonAnchor).trim() || "registration";

  const accordionList = (rows: { question: string; answer: string }[], indexOffset = 0) => (
    <div className="divide-y divide-zinc-200 border-y border-zinc-200">
      {rows.map((item, i) => {
        const idx = indexOffset + i;
        return (
          <FaqAccordionRow
            key={idx}
            question={item.question}
            answer={item.answer}
            open={open === idx}
            onToggle={() => setOpen(open === idx ? null : idx)}
            questionStyle={questionStyle}
            answerStyle={answerStyle}
          />
        );
      })}
    </div>
  );

  if (layoutId === "faq_register_split") {
    return (
      <SectionShell p={p} className={cn("!py-14 sm:!py-16", className)} defaultBg="white">
        <div className={cn("gap-10 lg:gap-14", stack ? "flex flex-col" : "grid grid-cols-2 items-start")}>
          <div>
            {propText(p.title) ? (
              <p className="mb-6 text-[11px] font-semibold uppercase tracking-[0.18em] text-zinc-500">
                <LandingCopyInline value={propText(p.title)} />
              </p>
            ) : null}
            {accordionList(items)}
          </div>
          <div className="rounded-[28px] bg-zinc-50 p-6 ring-1 ring-zinc-200/80 sm:p-8">
            <p className="text-center text-[11px] font-semibold uppercase tracking-[0.18em]" style={{ color: accent }}>
              <LandingCopyInline value={registerTitle} />
            </p>
            <div className="mt-6 space-y-3">
              {pricingTiers.map((it, i) => {
                const tier = typeof it === "object" && it ? it : {};
                const featured = tier.featured === true;
                return (
                  <div
                    key={i}
                    className={cn("rounded-2xl px-4 py-3", featured ? "" : "bg-white ring-1 ring-zinc-200/80")}
                    style={featured ? contrastFill(accent) : undefined}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <p className={cn("text-sm font-semibold", featured ? "" : "text-zinc-900")}>
                          {propText(tier.label)}
                        </p>
                        {propText(tier.note) ? (
                          <p className={cn("text-xs", featured ? "opacity-75" : "text-zinc-500")}>
                            {propText(tier.note)}
                          </p>
                        ) : null}
                      </div>
                      <p className={cn("text-lg font-semibold tabular-nums", featured ? "" : "text-zinc-900")}>
                        {propText(tier.price)}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="mt-6">
              {live ? (
                <button
                  type="button"
                  onClick={(e) => {
                    e.preventDefault();
                    scrollToAnchor?.(registerAnchor);
                  }}
                  className={cn(lpBtnPrimary, "w-full justify-center")}
                  style={contrastFill(accent)}
                >
                  {registerButtonText}
                </button>
              ) : (
                <span className={cn(lpBtnPrimary, "w-full justify-center")} style={contrastFill(accent)}>
                  {registerButtonText}
                </span>
              )}
            </div>
          </div>
        </div>
      </SectionShell>
    );
  }

  if (layoutId === "two_column") {
    const selectedIndex = open == null || !items[open] ? 0 : open;
    const selected = items[selectedIndex];
    return (
      <SectionShell p={p} className={cn("!py-14 sm:!py-16", className)} defaultBg="white">
        <SectionHeader p={p} titleKey="title" subtitleKey="subtitle" align="center" />
        <div
          className={cn(
            "gap-8 lg:gap-12",
            stack ? "flex flex-col" : "grid grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] items-start",
          )}
        >
          <div className="h-fit w-full divide-y divide-zinc-200 border-y border-zinc-200">
            {items.map((item, i) => {
              const active = i === selectedIndex;
              return (
                <button
                  key={i}
                  type="button"
                  onClick={() => setOpen(i)}
                  className={cn(
                    "flex w-full items-center justify-between gap-3 py-3.5 text-left transition-colors",
                    active ? "text-zinc-900" : "text-zinc-500 hover:text-zinc-800",
                  )}
                  style={active ? questionStyle : mutedStyle}
                >
                  <span className="text-[15px] font-semibold leading-snug"><LandingCopyInline value={item.question} /></span>
                  <span
                    className="h-1.5 w-1.5 shrink-0 rounded-full"
                    style={{ backgroundColor: active ? accent : "transparent" }}
                  />
                </button>
              );
            })}
          </div>
          {selected ? (
            <div
              className="flex min-h-[200px] flex-col justify-center rounded-[28px] p-7 sm:p-9"
              style={{ backgroundColor: `${accent}12` }}
            >
              {selected.question ? (
                <p
                  className="text-lg font-semibold leading-snug text-zinc-900"
                  style={contrastTextStyle(mixHex(surfaceHex, accent, 18 / 255), "#18181b")}
                >
                  <LandingCopyInline value={selected.question} />
                </p>
              ) : null}
              {selected.answer ? (
                <p
                  className="mt-3 text-[15px] leading-relaxed text-zinc-600"
                  style={contrastTextStyle(mixHex(surfaceHex, accent, 18 / 255), "#52525b")}
                >
                  <LandingCopyInline value={selected.answer} />
                </p>
              ) : null}
            </div>
          ) : null}
        </div>
      </SectionShell>
    );
  }

  if (layoutId === "compact_list") {
    return (
      <SectionShell p={p} className={cn("!py-14 sm:!py-16", className)} defaultBg="white">
        <SectionHeader p={p} titleKey="title" subtitleKey="subtitle" align="center" />
        <div className="mx-auto max-w-3xl divide-y divide-zinc-200 border-y border-zinc-200">
          {items.map((item, i) => (
            <div key={i} className="grid grid-cols-[3rem_minmax(0,1fr)] gap-4 py-6">
              <span className="pt-0.5 text-sm font-semibold tabular-nums text-zinc-300">
                {String(i + 1).padStart(2, "0")}
              </span>
              <div>
                {item.question ? (
                  <p className="text-[15px] font-semibold leading-snug text-zinc-900" style={questionStyle}>
                    <LandingCopyInline value={item.question} />
                  </p>
                ) : null}
                {item.answer ? (
                  <p className="mt-2 text-sm leading-relaxed text-zinc-600" style={answerStyle}>
                    <LandingCopyInline value={item.answer} />
                  </p>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      </SectionShell>
    );
  }

  return (
    <SectionShell p={p} className={cn("!py-14 sm:!py-16", className)} defaultBg="white">
      <SectionHeader p={p} titleKey="title" subtitleKey="subtitle" align="center" />
      <div className="mx-auto max-w-3xl">{accordionList(items)}</div>
    </SectionShell>
  );
}

function DemoFormPanel({
  p,
  accentHex,
  compact,
}: {
  p: Record<string, unknown>;
  accentHex: string;
  compact?: boolean;
}) {
  const { live } = useLandingPreviewCtx();
  const formId = live ? resolveRegistrationFormId(p, live.event) : p.form_id ? String(p.form_id) : "";
  const title = propText(p.title);
  const subtitle = propText(p.subtitle);

  if (live && formId) {
    return (
      <LandingLiveForm
        formId={formId}
        live={live}
        sectionTitle={title}
        sectionSubtitle={subtitle}
        showSectionCopy={Boolean(title || subtitle)}
        titleTypography={resolveTitleTypography(p)}
        bodyTypography={resolveBodyTypography(p, { defaultColorClass: "text-zinc-500" })}
        className="!mt-0"
      />
    );
  }

  return (
    <div className={cn(lpCardSurface, compact ? "p-6 sm:p-8" : "p-8 sm:p-10")}>
      {title ? (
        <h3 {...withTypographySize(resolveTitleTypography(p), "text-xl font-semibold text-zinc-900")}><LandingCopyInline value={title} /></h3>
      ) : null}
      {subtitle ? (
        <p {...withTypographySize(resolveBodyTypography(p, { defaultColorClass: "text-zinc-500" }), "mt-2 text-sm text-zinc-500")}>
          <LandingCopyInline value={subtitle} />
        </p>
      ) : null}
      <div className={cn("space-y-3", title || subtitle ? "mt-6" : "")}>
        <div className={lpFormSkeleton} />
        <div className={lpFormSkeleton} />
        <div className={cn(lpFormSkeleton, "h-20")} />
      </div>
      <div className="mt-6">
        <span className={lpBtnPrimary} style={contrastFill(accentHex)}>
          Submit
        </span>
      </div>
      {!formId ? (
        <p className="mt-3 text-xs text-zinc-400">Link a published form in the inspector</p>
      ) : null}
    </div>
  );
}


function BookDemoCapture({
  p,
  accent,
  compact,
}: {
  p: Record<string, unknown>;
  accent: string;
  compact?: boolean;
}) {
  const { live } = useLandingPreviewCtx();
  const formId = live ? resolveRegistrationFormId(p, live.event) : p.form_id ? String(p.form_id) : "";
  const embedSrc = safeEmbedSrc(propText(p.embedUrl)) || "";
  const height = compact ? 380 : 480;

  if (embedSrc) {
    return (
      <div className="overflow-hidden rounded-[28px] border border-zinc-200/80 bg-white">
        <iframe title="Book a demo" src={embedSrc} className="w-full bg-white" style={{ height }} />
      </div>
    );
  }

  if (live && formId) {
    return (
      <LandingLiveForm formId={formId} live={live} showSectionCopy={false} className="!mt-0" />
    );
  }

  return (
    <div className={cn(lpCardSurface, compact ? "p-6 sm:p-7" : "p-7 sm:p-9")}>
      <div className="space-y-3">
        <div className={lpFormSkeleton} />
        <div className={lpFormSkeleton} />
        <div className={cn(lpFormSkeleton, "h-20")} />
      </div>
      <div className="mt-6">
        <span className={cn(lpBtnPrimary, "w-full justify-center")} style={contrastFill(accent)}>
          {propText(p.submitLabel) || "Book a demo"}
        </span>
      </div>
      <p className="mt-3 text-xs text-zinc-400">
        {formId ? "Form appears on the live page" : "Link a published form or paste an embed URL"}
      </p>
    </div>
  );
}

export function BookDemoPreview({
  p,
  accentHex,
  className,
}: {
  p: Record<string, unknown>;
  accentHex: string;
  className?: string;
}) {
  const { previewLayout, live } = useLandingPreviewCtx();
  const layoutId = resolveLayoutId("book_demo", p);
  const bullets = Array.isArray(p.bullets) ? p.bullets.map((b) => propText(b)).filter(Boolean) : [];
  const stack = previewLayout === "mobile";
  const accent = normalizeHex(accentHex, "#4f46e5");

  if (layoutId === "datetime_form") {
    const panelTint = propText(p.panelTint) || `${accent}14`;
    return (
      <SectionShell p={p} className={cn("!py-14 sm:!py-16", className)} defaultBg="white">
        <div
          className="mx-auto max-w-xl overflow-hidden rounded-[32px] p-6 sm:p-10"
          style={{ backgroundColor: panelTint }}
        >
          <SectionHeader p={p} titleKey="title" subtitleKey="subtitle" />
          <BookDemoCapture p={p} accent={accent} />
        </div>
      </SectionShell>
    );
  }

  if (layoutId === "split_bullets_form") {
    return (
      <SectionShell p={p} className={cn("!py-14 sm:!py-16", className)} defaultBg="white">
        <div
          className={cn(
            "gap-10 lg:gap-16",
            stack ? "flex flex-col" : "grid grid-cols-2 items-center",
          )}
        >
          <div>
            <SectionHeader p={p} titleKey="title" subtitleKey="subtitle" />
            {bullets.length ? (
              <ol className="divide-y divide-zinc-200 border-y border-zinc-200">
                {bullets.map((line, i) => (
                  <li key={i} className="grid grid-cols-[3rem_minmax(0,1fr)] items-start gap-3 py-4">
                    <span className="text-2xl font-semibold tabular-nums text-zinc-300">
                      {String(i + 1).padStart(2, "0")}
                    </span>
                    <p
                      className="pt-1 text-[15px] leading-relaxed text-zinc-700"
                      style={contrastTextStyle(resolveSectionBackgroundHex(p, "white") || "#ffffff", "#3f3f46")}
                    >
                      <LandingCopyInline value={line} />
                    </p>
                  </li>
                ))}
              </ol>
            ) : null}
          </div>
          <div
            className="rounded-[32px] p-3 sm:p-4"
            style={{ backgroundColor: `${accent}14` }}
          >
            <BookDemoCapture p={p} accent={accent} />
          </div>
        </div>
      </SectionShell>
    );
  }

  if (layoutId === "sticky_sidebar_form") {
    return (
      <SectionShell p={p} className={cn("!py-14 sm:!py-16", className)} defaultBg="white">
        <div
          className={cn(
            "gap-10 lg:gap-12",
            stack
              ? "flex flex-col"
              : "grid grid-cols-[minmax(0,1fr)_19rem] items-start lg:grid-cols-[minmax(0,1fr)_22rem]",
          )}
        >
          <div>
            <SectionHeader p={p} titleKey="title" subtitleKey="subtitle" />
            {bullets.length ? (
              <div className="flex flex-col gap-3">
                {bullets.map((line, i) => (
                  <div key={i} className={cn(lpCardSurface, "flex items-start gap-3 p-4")}>
                    <span
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-white"
                      style={contrastFill(accent)}
                    >
                      <Check className="h-4 w-4" />
                    </span>
                    <p className="pt-1 text-sm leading-relaxed text-zinc-700"><LandingCopyInline value={line} /></p>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
          <aside className={stack ? "" : "sticky top-24"}>
            <p
              className="mb-3 text-[11px] font-semibold uppercase tracking-[0.18em]"
              style={{ color: accent }}
            >
              Book a time
            </p>
            <BookDemoCapture p={p} accent={accent} compact />
          </aside>
        </div>
      </SectionShell>
    );
  }

  if (layoutId === "rsvp_panel" || layoutId === "invitation_request") {
    const isRsvp = layoutId === "rsvp_panel";
    const panelTint = normalizeHex(p.panelTint, isRsvp ? "#FFF5F2" : `${accent}14`);
    const footerNote = propText(p.footerNote);
    const submitLabel = propText(p.submitLabel) || (isRsvp ? "RSVP now" : "Request invitation");
    const formId = live ? resolveRegistrationFormId(p, live.event) : p.form_id ? String(p.form_id) : "";

    return (
      <SectionShell p={p} className={cn("!py-14 sm:!py-16", className)} defaultBg="white">
        <div
          className="mx-auto max-w-2xl overflow-hidden rounded-[32px] px-6 py-10 sm:px-10 sm:py-12"
          style={{ backgroundColor: panelTint }}
        >
          {propText(p.title) ? (
            <p
              className={cn(
                "text-[11px] font-semibold uppercase tracking-[0.22em]",
                isRsvp ? "text-center" : "",
              )}
              style={{ color: accent }}
            >
              <LandingCopyInline value={propText(p.title)} />
            </p>
          ) : null}
          {propText(p.subtitle) ? (
            <p
              className={cn(
                "mt-3 text-[15px] text-zinc-600",
                isRsvp ? "text-center" : "",
              )}
            >
              <LandingCopyInline value={p.subtitle} />
            </p>
          ) : null}
          {live && formId ? (
            <div className={propText(p.title) || propText(p.subtitle) ? "mt-8" : ""}>
              <LandingLiveForm formId={formId} live={live} showSectionCopy={false} className="!mt-0" />
            </div>
          ) : (
            <>
              <div className={cn("grid gap-3 sm:grid-cols-2", propText(p.title) || propText(p.subtitle) ? "mt-8" : "")}>
                <div className={lpFormSkeleton} />
                <div className={lpFormSkeleton} />
                {isRsvp ? (
                  <div className={cn(lpFormSkeleton, "sm:col-span-2")} />
                ) : (
                  <>
                    <div className={lpFormSkeleton} />
                    <div className={lpFormSkeleton} />
                  </>
                )}
              </div>
              {!isRsvp ? <div className={cn(lpFormSkeleton, "mt-3 h-11")} /> : null}
              <div className="mt-6">
                <span className={cn(lpBtnPrimary, "w-full justify-center")} style={contrastFill(accent)}>
                  {submitLabel}
                </span>
              </div>
            </>
          )}
          {footerNote ? (
            <p className="mt-4 text-center text-xs text-zinc-400"><LandingCopyInline value={footerNote} /></p>
          ) : null}
          {!live && !formId ? (
            <p className="mt-3 text-center text-xs text-zinc-400">Link a published form in the inspector</p>
          ) : null}
        </div>
      </SectionShell>
    );
  }

  return (
    <SectionShell p={p} className={cn("!py-14 sm:!py-16", className)} defaultBg="white">
      <div className="mx-auto max-w-xl">
        <SectionHeader p={p} titleKey="title" subtitleKey="subtitle" />
        <BookDemoCapture p={p} accent={accent} />
      </div>
    </SectionShell>
  );
}


function ContactFormPanel({
  p,
  accent,
}: {
  p: Record<string, unknown>;
  accent: string;
}) {
  const { live } = useLandingPreviewCtx();
  const formId = live ? resolveRegistrationFormId(p, live.event) : p.form_id ? String(p.form_id) : "";

  if (live && formId) {
    return <LandingLiveForm formId={formId} live={live} showSectionCopy={false} className="!mt-0" />;
  }

  return (
    <div className={cn(lpCardSurface, "p-6 sm:p-8")}>
      <div className="space-y-3">
        <div className={lpFormSkeleton} />
        <div className={lpFormSkeleton} />
        <div className={cn(lpFormSkeleton, "h-24")} />
      </div>
      <div className="mt-6">
        <span className={cn(lpBtnPrimary, "w-full justify-center")} style={contrastFill(accent)}>
          Submit
        </span>
      </div>
      <p className="mt-3 text-xs text-zinc-400">
        {formId ? "Form appears on the live page" : "Link a published form in the inspector"}
      </p>
    </div>
  );
}

function ContactDetailRows({
  email,
  phone,
  address,
  accent,
  live,
}: {
  email: string;
  phone: string;
  address: string;
  accent: string;
  live?: boolean;
}) {
  const rows = [
    {
      icon: Mail,
      label: "Email",
      value: email || (live ? "" : "hello@yourevent.com"),
      href: live && email ? `mailto:${email}` : "",
      muted: !email,
    },
    {
      icon: Phone,
      label: "Phone",
      value: phone || (live ? "" : "+1 (555) 010-2040"),
      href: live && phone ? `tel:${phone.replace(/[^\d+]/g, "")}` : "",
      muted: !phone,
    },
    {
      icon: MapPin,
      label: "Location",
      value: address || (live ? "" : "Add an address in the inspector"),
      href: "",
      muted: !address,
    },
  ].filter((row) => row.value);
  if (!rows.length) return null;
  return (
    <div className="flex flex-col gap-3">
      {rows.map((row) => {
        const Icon = row.icon;
        const inner = (
          <>
            <span
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl text-white"
              style={contrastFill(accent)}
            >
              <Icon className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-zinc-400">{row.label}</p>
              <p className={cn("mt-0.5 text-sm font-medium", row.muted ? "text-zinc-400" : "text-zinc-800")}>
                <LandingCopyInline value={row.value} />
              </p>
            </div>
          </>
        );
        if (row.href) {
          return (
            <a
              key={row.label}
              href={row.href}
              className={cn(lpCardSurface, "flex items-center gap-3 p-4 no-underline")}
              onClick={(e) => e.stopPropagation()}
            >
              {inner}
            </a>
          );
        }
        return (
          <div key={row.label} className={cn(lpCardSurface, "flex items-center gap-3 p-4")}>
            {inner}
          </div>
        );
      })}
    </div>
  );
}

function ContactMapStage({
  mapUrl,
  accent,
  live,
}: {
  mapUrl: string;
  accent: string;
  live?: boolean;
}) {
  const src = safeEmbedSrc(mapUrl) || "";
  return (
    <div className="relative min-h-[320px] overflow-hidden rounded-[28px] bg-[#d7e2ec] sm:min-h-[380px]">
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          backgroundImage:
            "linear-gradient(rgba(255,255,255,0.55) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.55) 1px, transparent 1px)",
          backgroundSize: "32px 32px",
        }}
      />
      {src ? (
        <iframe
          title="Map"
          src={src}
          className={cn("absolute inset-0 h-full w-full border-0", !live && "pointer-events-none")}
          loading="lazy"
          referrerPolicy="no-referrer-when-downgrade"
        />
      ) : (
        <div className="absolute left-1/2 top-1/2 z-10 flex -translate-x-1/2 -translate-y-1/2 flex-col items-center">
          <span
            className="flex h-12 w-12 items-center justify-center rounded-full text-white shadow-[0_10px_24px_rgba(15,23,42,0.28)]"
            style={contrastFill(accent)}
          >
            <MapPin className="h-5 w-5" />
          </span>
          <p className="mt-3 text-xs font-medium text-zinc-500">Add a map embed URL</p>
        </div>
      )}
    </div>
  );
}

export function ContactPreview({
  p,
  accentHex = "#4f46e5",
  className,
}: {
  p: Record<string, unknown>;
  accentHex?: string;
  className?: string;
}) {
  const { previewLayout, live } = useLandingPreviewCtx();
  const layoutId = resolveLayoutId("contact", p);
  const stack = previewLayout === "mobile";
  const accent = normalizeHex(accentHex, "#4f46e5");
  const email = propText(p.email);
  const phone = propText(p.phone);
  const address = propText(p.address);

  if (layoutId === "form_only") {
    return (
      <SectionShell p={p} className={cn("!py-14 sm:!py-16", className)} defaultBg="white">
        <div className="mx-auto max-w-xl text-center">
          <p className="mb-3 text-[11px] font-semibold uppercase tracking-[0.18em]" style={{ color: accent }}>
            Contact us
          </p>
          <SectionHeader p={p} titleKey="title" subtitleKey="subtitle" align="center" />
        </div>
        <div className="mx-auto max-w-xl">
          <ContactFormPanel p={p} accent={accent} />
        </div>
      </SectionShell>
    );
  }

  if (layoutId === "map_plus_form") {
    return (
      <SectionShell p={p} className={cn("!py-14 sm:!py-16", className)} defaultBg="white">
        <SectionHeader p={p} titleKey="title" subtitleKey="subtitle" align="center" />
        <div className={cn("gap-6 lg:gap-8", stack ? "flex flex-col" : "grid grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)] items-stretch")}>
          <ContactMapStage mapUrl={propText(p.map_embed_url)} accent={accent} live={Boolean(live)} />
          <ContactFormPanel p={p} accent={accent} />
        </div>
      </SectionShell>
    );
  }

  return (
    <SectionShell p={p} className={cn("!py-14 sm:!py-16", className)} defaultBg="white">
      <div className={cn("gap-10 lg:gap-16", stack ? "flex flex-col" : "grid grid-cols-2 items-start")}>
        <div>
          <p className="mb-3 text-[11px] font-semibold uppercase tracking-[0.18em]" style={{ color: accent }}>
            Get in touch
          </p>
          <SectionHeader p={p} titleKey="title" subtitleKey="subtitle" />
          <ContactDetailRows email={email} phone={phone} address={address} accent={accent} live={Boolean(live)} />
        </div>
        <ContactFormPanel p={p} accent={accent} />
      </div>
    </SectionShell>
  );
}

function trustedByStripCols(count: number, isMobile: boolean): string {
  if (isMobile) return "grid-cols-2";
  if (count <= 3) return "grid-cols-3";
  if (count === 4) return "grid-cols-4";
  if (count === 5) return "grid-cols-5";
  return "grid-cols-3 lg:grid-cols-6";
}

function trustedByGridCols(isMobile: boolean): string {
  return isMobile ? "grid-cols-2" : "grid-cols-2 sm:grid-cols-3";
}

function TrustedByLogoMark({
  row,
  i,
  size = "md",
}: {
  row: Record<string, unknown>;
  i: number;
  size?: "sm" | "md";
}) {
  const name = propText(row.name);
  const url = propText(row.url);
  const imgClass = size === "sm" ? "max-h-8" : "max-h-10";

  if (url) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={url}
        alt={name || `Partner logo ${i + 1}`}
        className={cn("h-auto w-auto max-w-full object-contain object-center", imgClass)}
        loading="lazy"
      />
    );
  }

  return (
    <span className="line-clamp-2 max-w-full px-1 text-center text-[13px] font-semibold tracking-[-0.03em] text-zinc-400 sm:text-sm">
      {name || "Logo"}
    </span>
  );
}

export function TrustedByPreview({
  p,
  accentHex = "#6366F1",
  className,
}: {
  p: Record<string, unknown>;
  accentHex?: string;
  className?: string;
}) {
  const { previewLayout, scrollToAnchor, live } = useLandingPreviewCtx();
  const layoutId = resolveLayoutId("trusted_by", p);
  const logos = Array.isArray(p.logos) ? p.logos : [];
  const quote = propText(p.quote);
  const title = propText(p.title);
  const subtitle = propText(p.subtitle) || propText(p.subheadline);
  const isMobile = previewLayout === "mobile";
  const titleTypo = resolveTitleTypography(p);
  const bodyTypo = resolveBodyTypography(p, { defaultColorClass: "text-zinc-500" });
  const uppercase = p.titleStyle === "uppercase";
  const accent = normalizeHex(accentHex, "#6366F1");

  const header = title || subtitle ? (
    <div className={cn(lpSectionIntroMb, "text-center")}>
      {title ? (
        <p
          className={cn(
            uppercase
              ? lpEyebrow
              : cn(titleTypo.className, "text-2xl font-semibold tracking-tight text-zinc-900 sm:text-[1.75rem]"),
          )}
          style={titleTypo.style}
        >
          <LandingCopyInline value={title} />
        </p>
      ) : null}
      {subtitle ? (
        <p
          className={cn(
            "mx-auto max-w-xl text-[15px] leading-relaxed sm:text-base",
            title ? "mt-3" : "",
            bodyTypo.className,
          )}
          style={bodyTypo.style}
        >
          <LandingCopyInline value={subtitle} />
        </p>
      ) : null}
    </div>
  ) : null;

  const footerCta = propText(p.footerCtaLabel) ? (
    <div className="mt-10 text-center">
      {live ? (
        <button
          type="button"
          onClick={(e) => {
            e.preventDefault();
            const url = propText(p.footerCtaUrl);
            if (url && openExternalUrlIfValid(url)) return;
            scrollToAnchor?.(str(p.footerCtaAnchor).trim() || "sponsors");
          }}
          className="inline-flex items-center gap-1.5 text-sm font-semibold transition-opacity hover:opacity-80"
          style={{ color: accent }}
        >
          {propText(p.footerCtaLabel)}
          <ArrowRight className="h-4 w-4" aria-hidden />
        </button>
      ) : (
        <span className="inline-flex items-center gap-1.5 text-sm font-semibold" style={{ color: accent }}>
          {propText(p.footerCtaLabel)}
          <ArrowRight className="h-4 w-4" aria-hidden />
        </span>
      )}
    </div>
  ) : null;

  const usesLoop =
    layoutId === "logo_loop" ||
    ((layoutId === "logo_strip" || layoutId === "quote_plus_logos") && p.logoLoop === true);

  const logoCell = (it: unknown, i: number, variant: "strip" | "card" | "loop") => {
    const row = typeof it === "object" && it ? it : {};
    return (
      <div
        key={i}
        className={cn(
          "flex min-h-0 min-w-0 items-center justify-center overflow-hidden",
          variant === "card"
            ? "h-[88px] w-full rounded-2xl border border-zinc-100/90 bg-white px-4"
            : variant === "loop"
              ? "h-14 w-[148px] shrink-0 px-3"
              : "h-14 w-full px-2",
        )}
      >
        <TrustedByLogoMark row={row} i={i} size={variant === "card" ? "md" : "sm"} />
      </div>
    );
  };

  const loopTrack = (() => {
    const items = logos.length ? logos : [{ name: "Logo" }];
    const copies = Math.max(2, Math.ceil(8 / items.length));
    const group = Array.from({ length: copies }, (_, copy) =>
      items.map((it, i) => logoCell(it, copy * items.length + i, "loop")),
    ).flat();
    const speed = str(p.loopSpeed);
    const duration = speed === "slow" ? "42s" : speed === "fast" ? "16s" : "28s";
    const reverse = str(p.loopDirection) === "right";
    const pauseOnHover = p.loopPauseOnHover !== false;
    return (
      <div className="overflow-hidden">
        <div
          className="lp-logo-loop-track"
          style={{
            ["--lp-logo-loop-duration"]: duration,
            ["--lp-logo-loop-direction"]: reverse ? "reverse" : "normal",
            ["--lp-logo-loop-hover"]: pauseOnHover ? "paused" : "running",
          }}
        >
          <div className="flex items-center gap-x-10 pr-10 sm:gap-x-14 sm:pr-14">{group}</div>
          <div className="flex items-center gap-x-10 pr-10 sm:gap-x-14 sm:pr-14" aria-hidden>
            {group}
          </div>
        </div>
      </div>
    );
  })();

  if (layoutId === "quote_plus_logos") {
    return (
      <SectionShell p={p} className={cn("!py-14 sm:!py-16", className)} defaultBg="white">
        <div className="mb-12 text-center">
          {title ? (
            <p
              className={cn(
                uppercase
                  ? lpEyebrow
                  : cn(titleTypo.className, "text-2xl font-semibold tracking-tight text-zinc-900 sm:text-[1.75rem]"),
              )}
              style={titleTypo.style}
            >
              <LandingCopyInline value={title} />
            </p>
          ) : null}
          {quote ? (
            <blockquote className={cn("mx-auto max-w-2xl", title ? "mt-5" : "")}>
              <p className="text-xl font-medium leading-relaxed text-zinc-800 sm:text-2xl" style={titleTypo.style}>
                “<LandingCopyInline value={quote} />”
              </p>
            </blockquote>
          ) : null}
          {subtitle ? (
            <p
              className={cn(
                "mx-auto max-w-xl text-[15px] leading-relaxed sm:text-base",
                title || quote ? "mt-4" : "",
                bodyTypo.className,
              )}
              style={bodyTypo.style}
            >
              <LandingCopyInline value={subtitle} />
            </p>
          ) : null}
        </div>
        {usesLoop ? (
          loopTrack
        ) : (
          <div
            className={cn(
              "mx-auto grid w-full items-center justify-items-center gap-x-8 gap-y-8",
              trustedByStripCols(logos.length, isMobile),
            )}
          >
            {logos.map((it, i) => logoCell(it, i, "strip"))}
          </div>
        )}
      </SectionShell>
    );
  }

  if (layoutId === "sponsor_grid") {
    return (
      <SectionShell p={p} className={cn("!py-14 sm:!py-16", className)} defaultBg="white">
        {header}
        <div className={cn("grid gap-4", isMobile ? "grid-cols-2" : "grid-cols-4")}>
          {logos.map((it, i) => logoCell(it, i, "card"))}
        </div>
        {footerCta}
      </SectionShell>
    );
  }

  if (layoutId === "sponsor_tiers") {
    const tiers = Array.isArray(p.tiers) ? p.tiers : [];
    return (
      <SectionShell p={p} className={cn("!py-14 sm:!py-16", className)} defaultBg="white">
        {header}
        <div className="space-y-10">
          {tiers.map((tier, ti) => {
            const row = typeof tier === "object" && tier ? tier : {};
            const tierLogos = Array.isArray(row.logos) ? row.logos : [];
            return (
              <div key={ti}>
                {propText(row.label) ? (
                  <p className="mb-5 text-center text-[11px] font-semibold uppercase tracking-[0.18em] text-zinc-500">
                    {propText(row.label)}
                  </p>
                ) : null}
                <div
                  className={cn(
                    "grid items-center justify-items-center gap-4",
                    isMobile ? "grid-cols-2" : tierLogos.length <= 3 ? "grid-cols-3" : "grid-cols-4",
                  )}
                >
                  {tierLogos.map((logo, i) => logoCell(logo, i, "card"))}
                </div>
              </div>
            );
          })}
        </div>
      </SectionShell>
    );
  }

  if (layoutId === "logo_grid") {
    return (
      <SectionShell p={p} className={cn("!py-14 sm:!py-16", className)} defaultBg="white">
        {header}
        <div className={cn("grid gap-4 sm:gap-5", trustedByGridCols(isMobile))}>
          {logos.map((it, i) => logoCell(it, i, "card"))}
        </div>
        {footerCta}
      </SectionShell>
    );
  }

  return (
    <SectionShell p={p} className={cn("!py-14 sm:!py-16", className)} defaultBg="white">
      {header}
      {usesLoop ? (
        loopTrack
      ) : (
        <div
          className={cn(
            "mx-auto grid w-full items-center justify-items-center gap-x-8 gap-y-8",
            trustedByStripCols(logos.length, isMobile),
          )}
        >
          {logos.map((it, i) => logoCell(it, i, "strip"))}
        </div>
      )}
      {footerCta}
    </SectionShell>
  );
}

function testimonialRows(p: Record<string, unknown>): Record<string, unknown>[] {
  return (Array.isArray(p.items) ? p.items : []).map((it) =>
    typeof it === "object" && it ? (it as Record<string, unknown>) : {},
  );
}

function TestimonialAvatar({
  row,
  size = "md",
}: {
  row: Record<string, unknown>;
  size?: "md" | "lg" | "xl";
}) {
  const author = propText(row.author);
  const url = propText(row.avatar_url) || propText(row.photo_url);
  const dim = size === "xl" ? "h-24 w-24" : size === "lg" ? "h-16 w-16" : "h-12 w-12";
  return (
    <div
      className={cn(
        "shrink-0 overflow-hidden rounded-full bg-gradient-to-br from-zinc-200 to-zinc-300 shadow-sm ring-2 ring-white",
        dim,
      )}
    >
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt="" className="h-full w-full object-cover" />
      ) : (
        <div className={lpAvatarFallback}>{author ? author[0].toUpperCase() : "?"}</div>
      )}
    </div>
  );
}

function TestimonialCard({
  row,
  accent,
  showCompanyMark = false,
}: {
  row: Record<string, unknown>;
  accent: string;
  showCompanyMark?: boolean;
}) {
  const quote = propText(row.quote);
  const author = propText(row.author);
  const role = propText(row.role);
  const company = propText(row.company);
  const logo = propText(row.company_logo_url);
  const roleLine = [role, !showCompanyMark ? company : ""].filter(Boolean).join(" · ");

  return (
    <blockquote className="relative flex h-full min-h-[240px] flex-col overflow-hidden rounded-3xl border border-zinc-100/80 bg-white p-7 shadow-[0_12px_40px_-16px_rgba(15,23,42,0.18)] sm:p-8">
      <div
        className="mb-5 flex h-10 w-10 items-center justify-center rounded-2xl"
        style={{ backgroundColor: `${accent}14`, color: accent }}
      >
        <Quote className="h-5 w-5" aria-hidden />
      </div>
      {showCompanyMark ? (
        <div className="mb-4 flex h-8 items-center">
          {logo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={logo} alt={company || ""} className="max-h-7 max-w-[120px] object-contain" />
          ) : company ? (
            <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-zinc-400"><LandingCopyInline value={company} /></p>
          ) : null}
        </div>
      ) : null}
      {quote ? (
        <p className="flex-1 text-[16px] font-medium leading-relaxed tracking-[-0.01em] text-zinc-800">
          “<LandingCopyInline value={quote} />”
        </p>
      ) : (
        <p className="flex-1 text-[16px] leading-relaxed text-zinc-300">“Add a quote”</p>
      )}
      {author || roleLine ? (
        <footer className="mt-7 flex items-center gap-3">
          <TestimonialAvatar row={row} />
          <div className="min-w-0">
            {author ? (
              <cite className="block truncate not-italic text-sm font-semibold text-zinc-900"><LandingCopyInline value={author} /></cite>
            ) : null}
            {roleLine ? <p className="truncate text-xs text-zinc-500">{roleLine}</p> : null}
          </div>
        </footer>
      ) : null}
    </blockquote>
  );
}

function testimonialStop(e: React.MouseEvent | React.PointerEvent) {
  e.stopPropagation();
  e.preventDefault();
}

function TestimonialArrowButton({
  direction,
  onClick,
}: {
  direction: "prev" | "next";
  onClick: () => void;
}) {
  const Icon = direction === "prev" ? ChevronLeft : ChevronRight;
  return (
    <button
      type="button"
      aria-label={direction === "prev" ? "Previous quote" : "Next quote"}
      onClick={(e) => {
        testimonialStop(e);
        onClick();
      }}
      onPointerDown={testimonialStop}
      className={cn(
        "absolute top-1/2 z-10 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-zinc-200 bg-white text-zinc-700 shadow-md transition hover:border-zinc-300 hover:bg-zinc-50",
        direction === "prev" ? "left-0" : "right-0",
      )}
    >
      <Icon className="h-5 w-5" strokeWidth={2.25} aria-hidden />
    </button>
  );
}

function TestimonialDots({
  count,
  index,
  accent,
  onChange,
}: {
  count: number;
  index: number;
  accent: string;
  onChange: (i: number) => void;
}) {
  if (count <= 1) return null;
  return (
    <div className="mt-7 flex items-center justify-center gap-2">
      {Array.from({ length: count }, (_, i) => (
        <button
          key={i}
          type="button"
          aria-label={`Quote ${i + 1}`}
          aria-current={i === index}
          onClick={(e) => {
            testimonialStop(e);
            onChange(i);
          }}
          onPointerDown={testimonialStop}
          className="h-1.5 rounded-full transition-all"
          style={{
            width: i === index ? 22 : 6,
            backgroundColor: i === index ? accent : "#d4d4d8",
          }}
        />
      ))}
    </div>
  );
}

function TestimonialSlider({
  items,
  accent,
  mode,
  isMobile,
  showCompanyMark = false,
  surfaceHex = "#ffffff",
}: {
  items: Record<string, unknown>[];
  accent: string;
  mode: "featured" | "row";
  isMobile: boolean;
  showCompanyMark?: boolean;
  surfaceHex?: string;
}) {
  const visible = mode === "featured" ? 1 : isMobile ? 1 : 2;
  const n = items.length;
  const maxIndex = mode === "featured" ? Math.max(0, n - 1) : Math.max(0, n - visible);
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    setIndex(0);
  }, [n, visible, mode]);

  useEffect(() => {
    if (n <= visible || paused) return;
    if (typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      return;
    }
    const timer = window.setInterval(() => {
      setIndex((i) => (i >= maxIndex ? 0 : i + 1));
    }, 5200);
    return () => window.clearInterval(timer);
  }, [n, visible, maxIndex, paused]);

  const go = (dir: -1 | 1) => {
    setIndex((i) => {
      const next = i + dir;
      if (next < 0) return maxIndex;
      if (next > maxIndex) return 0;
      return next;
    });
  };

  const showArrows = n > visible;

  if (mode === "featured") {
    const row = items[index] ?? items[0] ?? {};
    const quote = propText(row.quote);
    const author = propText(row.author);
    const role = propText(row.role);
    const company = propText(row.company);
    const roleLine = [role, company].filter(Boolean).join(" · ");

    return (
      <div
        className="relative"
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={() => setPaused(false)}
      >
        <div className={cn("mx-auto max-w-3xl text-center", showArrows && "px-12 sm:px-14")}>
          <div
            className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl"
            style={{ backgroundColor: `${accent}14`, color: accent }}
          >
            <Quote className="h-6 w-6" aria-hidden />
          </div>
          {quote ? (
            <p
              key={index}
              className="mt-7 text-2xl font-semibold leading-snug tracking-[-0.03em] text-zinc-900 motion-safe:animate-in motion-safe:fade-in sm:text-[2rem] sm:leading-snug"
              style={contrastTextStyle(surfaceHex, "#18181b")}
            >
              “<LandingCopyInline value={quote} />”
            </p>
          ) : null}
          {author || roleLine ? (
            <div className="mt-8 flex flex-col items-center gap-3">
              <TestimonialAvatar row={row} size="lg" />
              <div>
                {author ? (
                  <p className="text-sm font-semibold text-zinc-900" style={contrastTextStyle(surfaceHex, "#18181b")}>
                    <LandingCopyInline value={author} />
                  </p>
                ) : null}
                {roleLine ? (
                  <p className="mt-0.5 text-xs text-zinc-500" style={contrastTextStyle(surfaceHex, "#71717a")}>
                    {roleLine}
                  </p>
                ) : null}
              </div>
            </div>
          ) : null}
        </div>
        {showArrows ? (
          <>
            <TestimonialArrowButton direction="prev" onClick={() => go(-1)} />
            <TestimonialArrowButton direction="next" onClick={() => go(1)} />
          </>
        ) : null}
        <TestimonialDots count={n} index={index} accent={accent} onChange={setIndex} />
      </div>
    );
  }

  return (
    <div
      className="relative"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
    >
      <div className={cn("overflow-hidden", showArrows && "px-12 sm:px-14")}>
        <div
          className="flex transition-transform duration-500 ease-smooth"
          style={{
            width: `${n > 0 ? (n / visible) * 100 : 100}%`,
            transform: `translateX(-${n > 0 ? (index / n) * 100 : 0}%)`,
          }}
        >
          {items.map((row, i) => (
            <div key={i} className="px-2.5" style={{ width: `${n > 0 ? 100 / n : 100}%` }}>
              <TestimonialCard row={row} accent={accent} showCompanyMark={showCompanyMark} />
            </div>
          ))}
        </div>
      </div>
      {showArrows ? (
        <>
          <TestimonialArrowButton direction="prev" onClick={() => go(-1)} />
          <TestimonialArrowButton direction="next" onClick={() => go(1)} />
        </>
      ) : null}
      <TestimonialDots
        count={maxIndex + 1}
        index={index}
        accent={accent}
        onChange={(i) => setIndex(Math.min(i, maxIndex))}
      />
    </div>
  );
}

export function TestimonialsPreview({
  p,
  accentHex = "#4f46e5",
  className,
}: {
  p: Record<string, unknown>;
  accentHex?: string;
  className?: string;
}) {
  const { previewLayout } = useLandingPreviewCtx();
  const layoutId = resolveLayoutId("testimonials", p);
  const items = testimonialRows(p);
  const heading = propText(p.heading);
  const subheading = propText(p.subheading);
  const isMobile = previewLayout === "mobile";
  const titleTypo = resolveTitleTypography(p);
  const bodyTypo = resolveBodyTypography(p, { defaultColorClass: "text-zinc-500" });
  const uppercase = p.titleStyle === "uppercase";
  const accent = normalizeHex(accentHex, "#FF5722");
  const first = items[0] ?? {};

  const header = heading || subheading ? (
    <div className={cn(lpSectionIntroMb, "text-center")}>
      {heading ? (
        <p
          className={cn(
            uppercase
              ? lpEyebrow
              : cn(titleTypo.className, "text-2xl font-semibold tracking-tight text-zinc-900 sm:text-[1.75rem]"),
          )}
          style={titleTypo.style}
        >
          <LandingCopyInline value={heading} />
        </p>
      ) : null}
      {subheading ? (
        <p
          className={cn(
            "mx-auto max-w-xl text-[15px] leading-relaxed sm:text-base",
            heading ? "mt-3" : "",
            bodyTypo.className,
          )}
          style={bodyTypo.style}
        >
          <LandingCopyInline value={subheading} />
        </p>
      ) : null}
    </div>
  ) : null;

  if (layoutId === "community_love") {
    const panelTint = normalizeHex(p.panelTint, "#FFF5F2");
    const quote = propText(first.quote);
    const author = propText(first.author);
    const role = propText(first.role);
    const stack = isMobile;

    return (
      <SectionShell p={p} className={cn("!py-14 sm:!py-16", className)} defaultBg="white">
        <div className="rounded-[28px] px-6 py-10 sm:px-12 sm:py-12" style={{ backgroundColor: panelTint }}>
          {heading ? (
            <p
              {...withTypographySize(
                titleTypo,
                "text-center text-[11px] font-semibold uppercase tracking-[0.22em]",
                { color: accent },
              )}
            >
              <LandingCopyInline value={heading} />
            </p>
          ) : null}
          <div
            className={cn(
              "gap-8",
              heading ? "mt-8" : "",
              stack ? "flex flex-col items-center text-center" : "grid grid-cols-[auto_1fr] items-center",
            )}
          >
            <div className="mx-auto shrink-0">
              <TestimonialAvatar row={first} size="xl" />
            </div>
            <div className={stack ? "text-center" : "text-left"}>
              <Quote className="mb-3 h-6 w-6 opacity-50" style={{ color: accent }} aria-hidden />
              {quote ? (
                <p
                  className="text-xl font-medium leading-relaxed tracking-[-0.02em] text-zinc-800 sm:text-2xl"
                  style={contrastTextStyle(panelTint, "#27272a")}
                >
                  “<LandingCopyInline value={quote} />”
                </p>
              ) : null}
              {author || role ? (
                <p className="mt-5 text-sm font-medium text-zinc-600" style={contrastTextStyle(panelTint, "#52525b")}>
                  — {[author, role].filter(Boolean).join(", ")}
                </p>
              ) : null}
            </div>
          </div>
        </div>
      </SectionShell>
    );
  }

  if (layoutId === "single_quote") {
    return (
      <SectionShell p={p} className={cn("!py-16 sm:!py-20", className)} defaultBg="white">
        {header}
        <TestimonialSlider
          items={items.length ? items : [{}]}
          accent={accent}
          mode="featured"
          isMobile={isMobile}
          surfaceHex={resolveSectionBackgroundHex(p, "white") || "#ffffff"}
        />
      </SectionShell>
    );
  }

  if (layoutId === "carousel") {
    return (
      <SectionShell p={p} className={cn("!py-14 sm:!py-16", className)} defaultBg="white">
        {header}
        <TestimonialSlider
          items={items.length ? items : [{}]}
          accent={accent}
          mode="row"
          isMobile={isMobile}
        />
      </SectionShell>
    );
  }

  const showCompanyMark = layoutId === "logo_quote_grid";
  const cols =
    isMobile
      ? "grid-cols-1"
      : showCompanyMark || items.length <= 2
        ? "grid-cols-2"
        : items.length === 4
          ? "grid-cols-2"
          : "grid-cols-2 lg:grid-cols-3";

  return (
    <SectionShell p={p} className={cn("!py-14 sm:!py-16", className)} defaultBg="white">
      {header}
      <div className={cn("grid items-stretch gap-5 sm:gap-6", cols)}>
        {items.map((row, i) => (
          <TestimonialCard key={i} row={row} accent={accent} showCompanyMark={showCompanyMark} />
        ))}
      </div>
    </SectionShell>
  );
}

function WhyMeetUsIconTile({
  row,
  p,
  accentHex,
  align = "center",
  size = "md",
}: {
  row: { icon: string; icon_url: string };
  p: Record<string, unknown>;
  accentHex: string;
  align?: "center" | "left";
  size?: "md" | "lg";
}) {
  const iconUrl = propText(row.icon_url);
  const Icon = whyMeetUsIconFor(row.icon);
  const appearance = resolveWhyIconTileAppearance(p, accentHex);
  const box = size === "lg" ? "h-14 w-14" : align === "center" ? "h-12 w-12" : "h-11 w-11";
  const glyph = size === "lg" ? "h-6 w-6" : "h-5 w-5";

  return (
    <div
      className={cn(appearance.className, box, align === "center" && "mx-auto")}
      style={appearance.style}
    >
      {iconUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={iconUrl} alt="" className={cn(glyph, "object-contain")} />
      ) : (
        <Icon className={glyph} aria-hidden />
      )}
    </div>
  );
}

function WhyMeetUsHighlightCard({
  row,
  p,
  accent,
}: {
  row: WhyMeetUsHighlight;
  p: Record<string, unknown>;
  accent: string;
}) {
  return (
    <div className="flex h-full min-h-[220px] flex-col items-center rounded-3xl border border-zinc-100/80 bg-white p-7 text-center shadow-[0_12px_40px_-16px_rgba(15,23,42,0.18)] sm:p-8">
      <WhyMeetUsIconTile row={row} p={p} accentHex={accent} align="center" size="lg" />
      {row.title ? (
        <p className="mt-5 text-[16px] font-semibold tracking-tight text-zinc-900"><LandingCopyInline value={row.title} /></p>
      ) : null}
      {row.body ? (
        <p className="mt-2 flex-1 text-sm leading-relaxed text-zinc-500"><LandingCopyInline value={row.body} /></p>
      ) : null}
    </div>
  );
}

export function WhyMeetUsPreview({
  p,
  accentHex = "#4f46e5",
  className,
}: {
  p: Record<string, unknown>;
  accentHex?: string;
  className?: string;
}) {
  const { previewLayout, scrollToAnchor, live } = useLandingPreviewCtx();
  const layoutId = resolveLayoutId("why_meet_us", p);
  const items = normalizeWhyMeetUsItems(p);
  const stack = previewLayout === "mobile";
  const accent = normalizeHex(accentHex, "#4f46e5");
  const titleTypo = resolveTitleTypography(p);
  const bodyTypo = resolveBodyTypography(p, { defaultColorClass: "text-zinc-600" });

  const sectionIntro = (
    <>
      {propText(p.title) ? (
        <h3
          className={cn(
            "text-center text-2xl font-semibold tracking-tight text-zinc-900 sm:text-[1.75rem]",
            titleTypo.className,
            layoutId === "two_column" && !stack && "text-left",
          )}
          style={titleTypo.style}
        >
          <LandingCopyInline value={propText(p.title)} />
        </h3>
      ) : null}
      {propText(p.subtitle) ? (
        <p
          {...withTypographySize(
            bodyTypo,
            cn(
              "mt-3 text-center text-[15px] leading-relaxed text-zinc-500 sm:text-base",
              layoutId !== "two_column" && "mx-auto max-w-2xl",
              layoutId === "two_column" && !stack && "text-left",
            ),
          )}
        >
          <LandingCopyInline value={p.subtitle} />
        </p>
      ) : null}
    </>
  );

  if (layoutId === "how_to_win") {
    const visible = items.filter((row) => row.title || row.body);
    const panelTint = propText(p.panelTint) || "#FFF0F5";
    const cols =
      visible.length <= 1
        ? "grid-cols-1"
        : visible.length === 2
          ? "grid-cols-1 sm:grid-cols-2"
          : visible.length === 4
            ? "grid-cols-1 sm:grid-cols-2"
            : "grid-cols-1 sm:grid-cols-3";

    return (
      <SectionShell p={p} className={cn("!py-14 sm:!py-16", className)} defaultBg="white">
        {propText(p.title) || propText(p.subtitle) ? (
          <div className={lpSectionIntroMb}>{sectionIntro}</div>
        ) : null}
        <div
          className="overflow-hidden rounded-[28px] px-6 py-10 sm:px-10 sm:py-12"
          style={{ backgroundColor: panelTint }}
        >
          <div className={cn("mx-auto grid max-w-4xl gap-10", stack ? "grid-cols-1" : cols)}>
            {visible.map((row, i) => (
              <div key={i} className="flex flex-col items-center text-center">
                <div
                  className="flex h-16 w-16 items-center justify-center rounded-full text-2xl font-bold shadow-sm"
                  style={{ backgroundColor: "#ffffff", color: readableForeground("#ffffff", accent) }}
                >
                  {i + 1}
                </div>
                {row.title ? (
                  <p className="mt-4 text-base font-semibold tracking-tight text-zinc-900"><LandingCopyInline value={row.title} /></p>
                ) : null}
                {row.body ? (
                  <p className="mt-2 text-sm leading-relaxed text-zinc-600"><LandingCopyInline value={row.body} /></p>
                ) : null}
              </div>
            ))}
          </div>
        </div>
      </SectionShell>
    );
  }

  if (layoutId === "problem_grid") {
    const visible = items.filter((row) => row.title || row.body || row.icon_url);
    const eyebrow = propText(p.eyebrow) || "The problem";

    return (
      <SectionShell p={p} className={cn("!py-14 sm:!py-16", className)} defaultBg="white">
        <div className="mx-auto max-w-4xl text-center">
          <p className="text-xs font-bold uppercase tracking-[0.16em]" style={{ color: accent }}>
            <LandingCopyInline value={eyebrow} />
          </p>
          {propText(p.title) ? (
            <h3
              {...withTypographySize(
                titleTypo,
                "mt-3 text-2xl font-semibold leading-snug tracking-tight text-[#1A1A1A] sm:text-[1.75rem]",
              )}
            >
              <LandingCopyInline value={propText(p.title)} />
            </h3>
          ) : null}
        </div>
        <div className={cn("mx-auto mt-10 grid max-w-5xl gap-8", stack ? "grid-cols-1" : "grid-cols-3")}>
          {visible.map((row, i) => (
            <div key={i} className="flex flex-col items-center text-center">
              <WhyMeetUsIconTile row={row} p={p} accentHex={accent} align="center" />
              {row.title ? (
                <p className="mt-4 text-sm leading-relaxed text-zinc-600"><LandingCopyInline value={row.title} /></p>
              ) : null}
            </div>
          ))}
        </div>
      </SectionShell>
    );
  }

  if (layoutId === "solution_features") {
    const visible = items.filter((row) => row.title || row.body || row.icon_url);
    const eyebrow = propText(p.eyebrow) || "The solution";

    return (
      <SectionShell p={p} className={cn("!py-14 sm:!py-16", className)} defaultBg="white">
        <div className="mx-auto max-w-3xl text-center">
          <p className="text-xs font-bold uppercase tracking-[0.16em]" style={{ color: accent }}>
            <LandingCopyInline value={eyebrow} />
          </p>
          {propText(p.title) ? (
            <h3
              {...withTypographySize(
                titleTypo,
                "mt-3 text-2xl font-semibold tracking-tight text-[#1A1A1A] sm:text-[1.85rem]",
              )}
            >
              <LandingCopyInline value={propText(p.title)} />
            </h3>
          ) : null}
          {propText(p.subtitle) ? (
            <p {...withTypographySize(bodyTypo, "mt-3 text-[15px] leading-relaxed text-zinc-600 sm:text-base")}>
              <LandingCopyInline value={p.subtitle} />
            </p>
          ) : null}
        </div>
        <div className={cn("mx-auto mt-10 grid max-w-5xl gap-8", stack ? "grid-cols-2" : "grid-cols-4")}>
          {visible.map((row, i) => (
            <div key={i} className="flex flex-col items-center text-center">
              <WhyMeetUsIconTile row={row} p={p} accentHex={accent} align="center" />
              {row.title ? (
                <p className="mt-4 text-sm font-medium leading-snug text-zinc-800"><LandingCopyInline value={row.title} /></p>
              ) : null}
            </div>
          ))}
        </div>
      </SectionShell>
    );
  }

  if (layoutId === "session_about") {
    const sideImage = editorImageUrl(p.sideImageUrl, "sessionStage", { live });
    const bullets = items.filter((row) => row.title || row.body);
    const sectionTitle = propText(p.title) || "About the session";

    return (
      <SectionShell p={p} className={cn("!py-14 sm:!py-16", className)} defaultBg="white">
        <div className={cn("gap-10 lg:gap-14", stack ? "flex flex-col" : "grid grid-cols-2 items-center")}>
          <div>
            <h3
              {...withTypographySize(
                titleTypo,
                "text-sm font-bold uppercase tracking-[0.16em] text-[#1A1A1A]",
              )}
            >
              {sectionTitle}
            </h3>
            {propText(p.body) ? (
              <p {...withTypographySize(bodyTypo, "mt-4 text-[15px] leading-relaxed text-zinc-600 sm:text-base")}>
                <LandingCopyInline value={p.body} />
              </p>
            ) : null}
            {bullets.length ? (
              <ul className="mt-6 space-y-3">
                {bullets.map((row, i) => (
                  <li key={i} className="flex gap-3 text-sm text-zinc-700">
                    <span
                      className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-white"
                      style={contrastFill(accent)}
                    >
                      <Check className="h-3 w-3" aria-hidden />
                    </span>
                    <span><LandingCopyInline value={row.title || row.body} /></span>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
          <div className={cn(lpImageFrame, "aspect-[4/3] w-full")}>
            {sideImage ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={sideImage}
                alt=""
                className="h-full w-full object-cover"
                onError={(e) => {
                  const fallback = placeholderImage("sessionStage");
                  if (e.currentTarget.src !== fallback) e.currentTarget.src = fallback;
                }}
              />
            ) : (
              <div className="flex h-full min-h-[220px] items-center justify-center bg-zinc-100 text-xs text-zinc-400">
                Session photo
              </div>
            )}
          </div>
        </div>
      </SectionShell>
    );
  }

  if (layoutId === "icon_grid") {
    const visible = items.filter((row) => row.title || row.body || row.icon_url);
    if (!visible.length && !propText(p.title)) return null;

    return (
      <SectionShell p={p} className={cn("!py-14 sm:!py-16", className)} defaultBg="white">
        {propText(p.title) || propText(p.subtitle) ? (
          <div className={lpSectionIntroMb}>{sectionIntro}</div>
        ) : null}
        <div className={cn("grid items-stretch gap-5 sm:gap-6", whyMeetUsGridCols(visible.length || 1, stack))}>
          {visible.map((row, i) => (
            <WhyMeetUsHighlightCard key={i} row={row} p={p} accent={accent} />
          ))}
        </div>
      </SectionShell>
    );
  }

  if (layoutId === "benefit_cards_row") {
    const visible = items.filter((row) => row.title || row.body || row.icon || row.icon_url);
    const iconBg = normalizeHex(p.panelTint, "#F3EFFF");

    return (
      <SectionShell p={p} className={cn("!py-14 sm:!py-16", className)} defaultBg="transparent">
        {propText(p.title) ? (
          <h3
            {...withTypographySize(
              titleTypo,
              "mb-10 text-center text-2xl font-semibold tracking-tight text-zinc-900 sm:text-[1.75rem]",
            )}
          >
            <LandingCopyInline value={propText(p.title)} />
          </h3>
        ) : null}
        <div
          className={cn(
            "mx-auto grid max-w-6xl gap-4",
            stack ? "grid-cols-1 sm:grid-cols-2" : "grid-cols-2 lg:grid-cols-5",
          )}
        >
          {visible.map((row, i) => {
            const Icon = whyMeetUsIconFor(row.icon);
            const iconUrl = propText(row.icon_url);
            return (
              <div
                key={i}
                className="flex flex-col items-center rounded-2xl border border-zinc-100/90 bg-white px-4 py-6 text-center shadow-[0_1px_3px_rgba(0,0,0,0.04)]"
              >
                <div
                  className="flex h-12 w-12 items-center justify-center rounded-full"
                  style={{ backgroundColor: iconBg, color: readableForeground(iconBg, accent) }}
                >
                  {iconUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={iconUrl} alt="" className="h-5 w-5 object-contain" />
                  ) : (
                    <Icon className="h-5 w-5" strokeWidth={1.75} aria-hidden />
                  )}
                </div>
                {row.title ? (
                  <p className="mt-4 text-sm font-semibold leading-snug text-zinc-900"><LandingCopyInline value={row.title} /></p>
                ) : null}
                {row.body ? (
                  <p className="mt-2 text-xs leading-relaxed text-zinc-500"><LandingCopyInline value={row.body} /></p>
                ) : null}
              </div>
            );
          })}
        </div>
      </SectionShell>
    );
  }

  if (layoutId === "audience_row") {
    const visible = items.filter((row) => row.title || row.icon || row.icon_url);
    const iconBg = normalizeHex(p.panelTint, "#FFF0E8");

    return (
      <SectionShell p={p} className={cn("!py-14 sm:!py-16", className)} defaultBg="white">
        {propText(p.title) ? (
          <p className="mb-8 text-center text-[11px] font-semibold uppercase tracking-[0.22em]" style={{ color: accent }}>
            <LandingCopyInline value={propText(p.title)} />
          </p>
        ) : null}
        <div className="mx-auto max-w-5xl rounded-2xl border border-orange-100/90 bg-white px-6 py-8 shadow-[0_1px_3px_rgba(255,87,34,0.06)] sm:px-10 sm:py-10">
          <div
            className={cn(
              "grid gap-8",
              stack ? "grid-cols-2 sm:grid-cols-3" : "grid-cols-5",
            )}
          >
            {visible.map((row, i) => {
              const Icon = whyMeetUsIconFor(row.icon);
              const iconUrl = propText(row.icon_url);
              return (
                <div key={i} className="flex flex-col items-center text-center">
                  <div
                    className="flex h-14 w-14 items-center justify-center rounded-full sm:h-[60px] sm:w-[60px]"
                    style={{ backgroundColor: iconBg, color: readableForeground(iconBg, accent) }}
                  >
                    {iconUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={iconUrl} alt="" className="h-6 w-6 object-contain" />
                    ) : (
                      <Icon className="h-6 w-6" strokeWidth={1.75} aria-hidden />
                    )}
                  </div>
                  {row.title ? (
                    <p className="mt-4 text-sm font-semibold leading-snug text-zinc-800"><LandingCopyInline value={row.title} /></p>
                  ) : null}
                </div>
              );
            })}
          </div>
        </div>
      </SectionShell>
    );
  }

  if (layoutId === "two_column") {
    const bullets = items.filter((row) => row.title || row.body);
    return (
      <SectionShell p={p} className={cn("!py-14 sm:!py-16", className)}>
        <div className={cn("gap-10 lg:gap-16", stack ? "flex flex-col" : "grid grid-cols-2 items-center")}>
          <div>
            {propText(p.title) ? (
              <h3
                className={cn("text-2xl font-semibold tracking-tight text-zinc-900 sm:text-3xl", titleTypo.className)}
                style={titleTypo.style}
              >
                <LandingCopyInline value={propText(p.title)} />
              </h3>
            ) : null}
            {propText(p.subtitle) ? (
              <p
                {...withTypographySize(
                  bodyTypo,
                  "mt-4 max-w-md text-[15px] leading-relaxed text-zinc-500 sm:text-base",
                )}
              >
                <LandingCopyInline value={p.subtitle} />
              </p>
            ) : null}
            {propText(p.body) ? (
              <p
                className={cn("mt-5 max-w-md text-[15px] leading-relaxed sm:text-base", bodyTypo.className)}
                style={bodyTypo.style}
              >
                <LandingCopyInline value={p.body} />
              </p>
            ) : null}
          </div>
          {bullets.length ? (
            <ul className="overflow-hidden rounded-3xl border border-zinc-100/80 bg-white shadow-[0_12px_40px_-16px_rgba(15,23,42,0.18)]">
              {bullets.map((row, i) => (
                <li
                  key={i}
                  className={cn("flex gap-4 px-5 py-5 sm:px-6", i > 0 && "border-t border-zinc-100")}
                >
                  <WhyMeetUsIconTile row={row} p={p} accentHex={accent} align="left" size="lg" />
                  <div className="min-w-0 pt-0.5">
                    {row.title ? <p className="font-semibold tracking-tight text-zinc-900"><LandingCopyInline value={row.title} /></p> : null}
                    {row.body ? <p className="mt-1 text-sm leading-relaxed text-zinc-500"><LandingCopyInline value={row.body} /></p> : null}
                  </div>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      </SectionShell>
    );
  }

  if (layoutId === "experience_panels") {
    const activities = Array.isArray(p.activities) ? p.activities : [];
    const panelTint = propText(p.panelTint) || "#F0F9F4";
    const leftTitle = propText(p.leftPanelTitle) || propText(p.title) || "What you'll experience";
    const rightTitle = propText(p.rightPanelTitle) || "Booth activities";
    const experienceItems = items.filter((row) => row.title || row.body || row.icon_url);
    const activityRows = activities.filter(
      (row) => typeof row === "object" && row && (propText(row.time) || propText(row.title)),
    );

    return (
      <div
        className={cn(landingSectionPad(previewLayout), lpFadeIn, className)}
        style={{ backgroundColor: panelTint }}
      >
        <div className="mx-auto max-w-5xl">
          <div className={cn("gap-6", stack ? "flex flex-col" : "grid grid-cols-2")}>
            <div className={cn(lpCardSurface, "p-6 sm:p-8")}>
              <h3 className="text-sm font-bold uppercase tracking-[0.16em] text-[#1A202C]"><LandingCopyInline value={leftTitle} /></h3>
              <ul className="mt-6 space-y-4">
                {experienceItems.map((row, i) => (
                  <li key={i} className="flex gap-3">
                    <WhyMeetUsIconTile row={row} p={p} accentHex={accent} align="left" />
                    <div className="min-w-0 pt-0.5">
                      {row.title ? <p className="font-semibold text-zinc-900"><LandingCopyInline value={row.title} /></p> : null}
                      {row.body ? <p className="mt-0.5 text-sm text-zinc-500"><LandingCopyInline value={row.body} /></p> : null}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
            <div className={cn(lpCardSurface, "flex flex-col p-6 sm:p-8")}>
              <h3 className="text-sm font-bold uppercase tracking-[0.16em] text-[#1A202C]"><LandingCopyInline value={rightTitle} /></h3>
              <ul className="mt-6 flex-1 space-y-3">
                {activityRows.map((row, i) => {
                  const r = typeof row === "object" && row ? row : {};
                  return (
                    <li key={i} className="flex items-center gap-3 text-sm">
                      <span
                        className="shrink-0 rounded-md px-2 py-1 text-xs font-semibold text-white"
                        style={contrastFill(accent)}
                      >
                        {propText(r.time)}
                      </span>
                      <span className="text-zinc-400">—</span>
                      <span className="font-medium text-zinc-800">{propText(r.title)}</span>
                    </li>
                  );
                })}
              </ul>
              {propText(p.activitiesCtaLabel) ? (
                <button
                  type="button"
                  className={cn(lpBtnPrimary, "mt-6 w-full")}
                  style={contrastFill(accent)}
                >
                  {propText(p.activitiesCtaLabel)}
                </button>
              ) : null}
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (layoutId === "stats_plus_copy") {
    const stats = items.filter((row) => row.stat || row.title || row.body).slice(0, 4);
    return (
      <SectionShell p={p} className={cn("!py-14 sm:!py-16", className)}>
        {propText(p.title) || propText(p.subtitle) ? (
          <div className={lpSectionIntroMb}>{sectionIntro}</div>
        ) : null}
        <div
          className={cn(
            "items-stretch gap-4 sm:gap-5",
            stack
              ? "flex flex-col"
              : cn("grid", stats.length >= 4 ? "grid-cols-2 lg:grid-cols-4" : stats.length === 1 ? "grid-cols-1" : "grid-cols-3"),
          )}
        >
          {stats.map((row, i) => (
            <div
              key={i}
              className="flex min-h-[160px] flex-col items-center justify-center rounded-3xl border border-zinc-100/80 bg-white px-5 py-7 text-center shadow-[0_12px_40px_-16px_rgba(15,23,42,0.18)]"
            >
              <p className="text-3xl font-bold tracking-tight sm:text-4xl" style={{ color: accent }}>
                {row.stat || "—"}
              </p>
              {row.title ? <p className="mt-3 text-sm font-semibold text-zinc-900"><LandingCopyInline value={row.title} /></p> : null}
              {row.body ? <p className="mt-1 text-sm leading-relaxed text-zinc-500"><LandingCopyInline value={row.body} /></p> : null}
            </div>
          ))}
        </div>
        {propText(p.body) ? (
          <p className="mx-auto mt-10 max-w-2xl text-center text-[15px] leading-relaxed text-zinc-600">
            <LandingCopyInline value={p.body} />
          </p>
        ) : null}
      </SectionShell>
    );
  }

  if (layoutId === "community_stats") {
    const stats = items.filter((row) => row.stat || row.title);
    return (
      <SectionShell p={p} className={cn("!py-12 sm:!py-14", className)} defaultBg="muted">
        {propText(p.title) ? (
          <p className="mb-10 text-center text-[11px] font-semibold uppercase tracking-[0.22em] text-zinc-500">
            <LandingCopyInline value={propText(p.title)} />
          </p>
        ) : null}
        <div
          className={cn(
            "mx-auto max-w-5xl gap-6",
            stack ? "flex flex-col items-center" : "grid grid-cols-5",
          )}
        >
          {stats.map((row, i) => (
            <div key={i} className="text-center">
              <p
                className="text-2xl font-bold tracking-tight sm:text-3xl"
                style={{ color: readableForeground(resolveSectionBackgroundHex(p, "muted") || "#f4f4f5", accent) }}
              >
                {row.stat}
              </p>
              <p
                className="mt-1.5 text-xs font-medium text-zinc-600"
                style={contrastTextStyle(resolveSectionBackgroundHex(p, "muted") || "#f4f4f5", "#52525b")}
              >
                <LandingCopyInline value={row.title} />
              </p>
            </div>
          ))}
        </div>
      </SectionShell>
    );
  }

  if (layoutId === "impact_stats") {
    const stats = items.filter((row) => row.stat || row.title);
    const footerLabel = propText(p.footerCtaLabel);
    const footerAnchor = str(p.footerCtaAnchor).trim() || "impact";

    return (
      <SectionShell p={p} className={cn("!py-14 sm:!py-16", className)} defaultBg="white">
        {propText(p.title) ? (
          <p className="text-center text-[11px] font-semibold uppercase tracking-[0.22em]" style={{ color: accent }}>
            <LandingCopyInline value={propText(p.title)} />
          </p>
        ) : null}
        {propText(p.subtitle) ? (
          <p className="mx-auto mt-3 max-w-xl text-center text-sm text-zinc-600"><LandingCopyInline value={p.subtitle} /></p>
        ) : null}
        <div
          className={cn(
            "mx-auto mt-10 max-w-4xl gap-8",
            stack ? "flex flex-col items-center" : "grid grid-cols-3",
          )}
        >
          {stats.map((row, i) => (
            <div key={i} className="text-center">
              <p
                className="text-3xl font-bold tracking-tight sm:text-4xl"
                style={{ color: readableForeground(resolveSectionBackgroundHex(p, "white") || "#ffffff", accent) }}
              >
                {row.stat}
              </p>
              <p
                className="mt-2 text-sm font-medium text-zinc-600"
                style={contrastTextStyle(resolveSectionBackgroundHex(p, "white") || "#ffffff", "#52525b")}
              >
                <LandingCopyInline value={row.title} />
              </p>
            </div>
          ))}
        </div>
        {footerLabel ? (
          <div className="mt-10 text-center">
            {live ? (
              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  scrollToAnchor?.(footerAnchor);
                }}
                className="inline-flex items-center gap-1.5 text-sm font-semibold transition-opacity hover:opacity-80"
                style={{ color: accent }}
              >
                {footerLabel}
                <ArrowRight className="h-4 w-4" aria-hidden />
              </button>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-sm font-semibold" style={{ color: accent }}>
                {footerLabel}
                <ArrowRight className="h-4 w-4" aria-hidden />
              </span>
            )}
          </div>
        ) : null}
      </SectionShell>
    );
  }

  if (layoutId === "awards_grid") {
    const visible = items.filter((row) => row.title || row.icon || row.icon_url);
    return (
      <SectionShell p={p} className={cn("!py-12 sm:!py-14", className)} defaultBg="muted">
        {propText(p.title) ? (
          <p className="mb-10 text-center text-[11px] font-semibold uppercase tracking-[0.22em] text-zinc-500">
            <LandingCopyInline value={propText(p.title)} />
          </p>
        ) : null}
        <div className={cn("mx-auto max-w-5xl gap-4", stack ? "flex flex-col" : "grid grid-cols-4")}>
          {visible.map((row, i) => (
            <div
              key={i}
              className="flex flex-col items-center rounded-2xl border border-zinc-100/90 bg-white p-5 text-center shadow-[0_1px_3px_rgba(0,0,0,0.04)]"
            >
              <WhyMeetUsIconTile row={row} p={p} accentHex={accent} align="center" />
              {row.title ? (
                <p className="mt-4 text-sm font-medium leading-snug text-zinc-700"><LandingCopyInline value={row.title} /></p>
              ) : null}
            </div>
          ))}
        </div>
      </SectionShell>
    );
  }

  if (layoutId === "topic_checklist") {
    const topics = items.filter((row) => row.title || row.body);
    return (
      <SectionShell p={p} className={cn("!py-14 sm:!py-16", className)} defaultBg="white">
        {propText(p.title) ? (
          <p className="mb-10 text-center text-[11px] font-semibold uppercase tracking-[0.22em]" style={{ color: accent }}>
            <LandingCopyInline value={propText(p.title)} />
          </p>
        ) : null}
        <div className={cn("mx-auto grid max-w-4xl gap-4", stack ? "grid-cols-1" : "grid-cols-2")}>
          {topics.map((row, i) => (
            <div key={i} className="flex items-start gap-3 rounded-xl border border-zinc-100/90 bg-white px-4 py-3.5">
              <span
                className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-white"
                style={contrastFill(accent)}
              >
                <Check className="h-3 w-3" aria-hidden />
              </span>
              <p className="text-sm leading-relaxed text-zinc-700"><LandingCopyInline value={row.title || row.body} /></p>
            </div>
          ))}
        </div>
      </SectionShell>
    );
  }

  if (layoutId === "learn_cards") {
    const cards = items.filter((row) => row.title || row.body);
    const panelTint = normalizeHex(p.panelTint, "#F0F7FF");

    return (
      <SectionShell p={p} className={cn("!py-14 sm:!py-16", className)} defaultBg="white">
        {propText(p.title) ? (
          <p className="mb-10 text-center text-[11px] font-semibold uppercase tracking-[0.22em]" style={{ color: accent }}>
            <LandingCopyInline value={propText(p.title)} />
          </p>
        ) : null}
        <div className={cn("mx-auto grid max-w-4xl gap-4", stack ? "grid-cols-1" : "grid-cols-2")}>
          {cards.map((row, i) => (
            <div
              key={i}
              className="flex items-start gap-3 rounded-2xl px-5 py-4"
              style={{ backgroundColor: panelTint }}
            >
              <span
                className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-white"
                style={contrastFill(accent)}
              >
                <Check className="h-3 w-3" aria-hidden />
              </span>
              <p
                className="text-sm font-medium leading-relaxed text-zinc-800"
                style={contrastTextStyle(panelTint, "#27272a")}
              >
                <LandingCopyInline value={row.title || row.body} />
              </p>
            </div>
          ))}
        </div>
      </SectionShell>
    );
  }

  if (layoutId === "benefits_panel") {
    const benefits = items.filter((row) => row.title || row.body);
    const panelTint = normalizeHex(p.panelTint, "#1B4332");
    const panelImage = editorImageUrl(p.backgroundImageUrl, "executiveDinnerPanel", { live });

    return (
      <div className={cn(landingSectionPad(previewLayout), lpFadeIn, className, "bg-white")}>
        <div className="mx-auto max-w-5xl overflow-hidden rounded-3xl">
          <div className="relative min-h-[320px]">
            {panelImage ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={panelImage} alt="" className="absolute inset-0 h-full w-full object-cover" />
            ) : (
              <div className="absolute inset-0 bg-[#1B4332]" />
            )}
            <div
              className="absolute inset-0"
              style={{
                background: `linear-gradient(90deg, ${panelTint}f2 0%, ${panelTint}d9 55%, ${panelTint}99 100%)`,
              }}
            />
            <div className="relative z-[1] px-8 py-12 sm:px-12 sm:py-14">
              {propText(p.title) ? (
                <h3
                  {...withTypographySize(
                    titleTypo,
                    "text-lg font-semibold uppercase tracking-[0.16em] text-white",
                  )}
                >
                  <LandingCopyInline value={propText(p.title)} />
                </h3>
              ) : null}
              <ul className="mt-8 space-y-4">
                {benefits.map((row, i) => (
                  <li key={i} className="flex items-start gap-3 text-white">
                    <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-white/15">
                      <Check className="h-3 w-3" aria-hidden />
                    </span>
                    <span
                      className="text-[15px] leading-relaxed text-white/90"
                      style={contrastTextStyle(panelTint, "#ffffff")}
                    >
                      <LandingCopyInline value={row.title || row.body} />
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const fallbackItems = items.filter((row) => row.title || row.body || row.icon_url);
  return (
    <SectionShell p={p} className={cn("!py-14 sm:!py-16", className)} defaultBg="white">
      {propText(p.title) || propText(p.subtitle) ? (
        <div className={lpSectionIntroMb}>{sectionIntro}</div>
      ) : null}
      <div className={cn("grid items-stretch gap-5 sm:gap-6", whyMeetUsGridCols(fallbackItems.length || 1, stack))}>
        {fallbackItems.map((row, i) => (
          <WhyMeetUsHighlightCard key={i} row={row} p={p} accent={accent} />
        ))}
      </div>
    </SectionShell>
  );
}

function PersonAvatar({
  row,
  size = "md",
  placeholderKey = "team",
  index = 0,
}: {
  row: Record<string, unknown>;
  size?: "sm" | "md" | "lg";
  placeholderKey?: "team" | "speaker";
  index?: number;
}) {
  const { live } = useLandingPreviewCtx();
  const photo = editorImageUrl(row.photo_url, placeholderKey, { live, index });
  const name = propText(row.name);
  const initials = name
    .split(/\s+/)
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
  const sizeClass =
    size === "sm" ? "h-10 w-10" : size === "lg" ? "aspect-[16/10] w-full" : "mx-auto mb-4 h-20 w-20";
  const roundClass = size === "lg" ? "rounded-xl" : "rounded-full";
  return (
    <div className={cn("overflow-hidden bg-gradient-to-br from-zinc-200 to-zinc-100 ring-2 ring-white", sizeClass, roundClass)}>
      {photo ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={photo} alt="" className="h-full w-full object-cover" />
      ) : initials ? (
        <div className={lpAvatarFallback}>{initials}</div>
      ) : null}
    </div>
  );
}

function PersonCard({
  row,
  large,
  placeholderKey = "team",
  index = 0,
}: {
  row: Record<string, unknown>;
  large?: boolean;
  placeholderKey?: "team" | "speaker";
  index?: number;
}) {
  const name = propText(row.name);
  const role = propText(row.role) || propText(row.title);
  const company = propText(row.company);
  return (
    <div className={cn(lpCardSurface, "overflow-hidden", large ? "p-0" : "p-5 text-center")}>
      <PersonAvatar row={row} size={large ? "lg" : "md"} placeholderKey={placeholderKey} index={index} />
      <div className={large ? "p-6" : ""}>
        {name ? <p className="font-semibold text-zinc-900"><LandingCopyInline value={name} /></p> : null}
        {role ? <p className="mt-1 text-sm text-zinc-500"><LandingCopyInline value={role} /></p> : null}
        {company ? <p className="text-xs text-zinc-400"><LandingCopyInline value={company} /></p> : null}
      </div>
    </div>
  );
}

function teamMemberRows(p: Record<string, unknown>): Record<string, unknown>[] {
  return (Array.isArray(p.members) ? p.members : [])
    .map((it) => (typeof it === "object" && it ? (it as Record<string, unknown>) : {}))
    .filter((row) => propText(row.name) || propText(row.role) || propText(row.photo_url));
}

function teamGridCols(count: number, stack: boolean, mode: "cards" | "row"): string {
  if (mode === "row") {
    if (stack) return count <= 1 ? "grid-cols-1" : "grid-cols-2";
    if (count <= 1) return "grid-cols-1";
    if (count === 2) return "grid-cols-2";
    if (count === 3) return "grid-cols-3";
    return "grid-cols-4";
  }
  if (stack) return "grid-cols-1";
  if (count <= 1) return "grid-cols-1";
  if (count === 2) return "grid-cols-2";
  if (count === 4) return "grid-cols-2";
  return "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3";
}

function TeamPhoto({
  row,
  index = 0,
  size = "md",
}: {
  row: Record<string, unknown>;
  index?: number;
  size?: "sm" | "md" | "lg";
}) {
  const { live } = useLandingPreviewCtx();
  const photo = editorImageUrl(row.photo_url, "team", { live, index });
  const name = propText(row.name);
  const initials = name
    .split(/\s+/)
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
  const dim = size === "sm" ? "h-12 w-12" : size === "lg" ? "h-28 w-28 sm:h-32 sm:w-32" : "h-24 w-24";
  const ring = size === "sm" ? "ring-2" : "ring-4";

  return (
    <div
      className={cn(
        "shrink-0 overflow-hidden rounded-full bg-gradient-to-br from-zinc-200 to-zinc-300 shadow-sm ring-white",
        ring,
        dim,
      )}
    >
      {photo ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={photo} alt="" className="h-full w-full object-cover" />
      ) : initials ? (
        <div className={lpAvatarFallback}>{initials}</div>
      ) : null}
    </div>
  );
}

function TeamCoverPhoto({
  row,
  index = 0,
  className,
}: {
  row: Record<string, unknown>;
  index?: number;
  className?: string;
}) {
  const { live } = useLandingPreviewCtx();
  const photo = editorImageUrl(row.photo_url, "team", { live, index });
  const name = propText(row.name);
  const initials = name
    .split(/\s+/)
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  return (
    <div className={cn("overflow-hidden bg-gradient-to-br from-zinc-200 to-zinc-100", className)}>
      {photo ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={photo} alt="" className="h-full w-full object-cover" />
      ) : initials ? (
        <div className={cn(lpAvatarFallback, "text-2xl")}>{initials}</div>
      ) : null}
    </div>
  );
}

function TeamLinkedInButton({ url, accent }: { url: string; accent: string }) {
  const { live } = useLandingPreviewCtx();
  if (!url) return null;
  const className =
    "inline-flex h-9 w-9 items-center justify-center rounded-full border bg-white shadow-sm transition hover:border-zinc-300";
  const style = { borderColor: `${accent}33`, color: accent };
  if (!live) {
    return (
      <span className={className} style={style} aria-hidden>
        <Linkedin className="h-4 w-4" />
      </span>
    );
  }
  return (
    <a
      href={url}
      aria-label="LinkedIn"
      className={className}
      style={style}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        openExternalUrlIfValid(url);
      }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <Linkedin className="h-4 w-4" aria-hidden />
    </a>
  );
}

function TeamPhotoCard({
  row,
  index,
  accent,
}: {
  row: Record<string, unknown>;
  index: number;
  accent: string;
}) {
  const name = propText(row.name);
  const role = propText(row.role) || propText(row.title);
  const linkedin = propText(row.linkedin_url);

  return (
    <div className="flex h-full flex-col overflow-hidden rounded-3xl border border-zinc-100/80 bg-white text-center shadow-[0_12px_40px_-16px_rgba(15,23,42,0.18)]">
      <TeamCoverPhoto row={row} index={index} className="aspect-[4/5] w-full" />
      <div className="flex flex-1 flex-col items-center px-5 py-5">
        {name ? <p className="text-[15px] font-semibold tracking-tight text-zinc-900"><LandingCopyInline value={name} /></p> : null}
        {role ? <p className="mt-1 text-sm leading-relaxed text-zinc-500"><LandingCopyInline value={role} /></p> : null}
        {linkedin ? (
          <div className="mt-3">
            <TeamLinkedInButton url={linkedin} accent={accent} />
          </div>
        ) : null}
      </div>
    </div>
  );
}

function TeamPortrait({
  row,
  index,
  accent,
}: {
  row: Record<string, unknown>;
  index: number;
  accent: string;
}) {
  const name = propText(row.name);
  const role = propText(row.role) || propText(row.title);
  const linkedin = propText(row.linkedin_url);

  return (
    <div className="flex flex-col items-center text-center">
      <TeamPhoto row={row} index={index} size="md" />
      {name ? <p className="mt-3 text-sm font-semibold tracking-tight text-zinc-900"><LandingCopyInline value={name} /></p> : null}
      {role ? <p className="mt-0.5 text-xs leading-relaxed text-zinc-500"><LandingCopyInline value={role} /></p> : null}
      {linkedin ? (
        <div className="mt-3">
          <TeamLinkedInButton url={linkedin} accent={accent} />
        </div>
      ) : null}
    </div>
  );
}

function TeamPersonRow({
  row,
  index,
  accent,
}: {
  row: Record<string, unknown>;
  index: number;
  accent: string;
}) {
  const name = propText(row.name);
  const role = propText(row.role) || propText(row.title);
  const linkedin = propText(row.linkedin_url);

  return (
    <div className="flex items-center gap-4">
      <TeamPhoto row={row} index={index} size="sm" />
      <div className="min-w-0 flex-1">
        {name ? <p className="text-sm font-semibold tracking-tight text-zinc-900"><LandingCopyInline value={name} /></p> : null}
        {role ? <p className="mt-0.5 text-sm text-zinc-500"><LandingCopyInline value={role} /></p> : null}
      </div>
      <TeamLinkedInButton url={linkedin} accent={accent} />
    </div>
  );
}

export function TeamPreview({
  p,
  accentHex = "#4f46e5",
  className,
}: {
  p: Record<string, unknown>;
  accentHex?: string;
  className?: string;
}) {
  const { previewLayout } = useLandingPreviewCtx();
  const layoutId = resolveLayoutId("team", p);
  const members = teamMemberRows(p);
  const stack = previewLayout === "mobile";
  const accent = normalizeHex(accentHex, "#4f46e5");
  const titleTypo = resolveTitleTypography(p);
  const bodyTypo = resolveBodyTypography(p, { defaultColorClass: "text-zinc-500" });

  const header =
    propText(p.title) || propText(p.subtitle) ? (
      <div className={cn(lpSectionIntroMb, "text-center")}>
        {propText(p.title) ? (
          <h3
            className={cn(
              "text-2xl font-semibold tracking-tight text-zinc-900 sm:text-[1.75rem]",
              titleTypo.className,
            )}
            style={titleTypo.style}
          >
            <LandingCopyInline value={propText(p.title)} />
          </h3>
        ) : null}
        {propText(p.subtitle) ? (
          <p
            className={cn(
              "mx-auto mt-3 max-w-xl text-[15px] leading-relaxed sm:text-base",
              bodyTypo.className,
            )}
            style={bodyTypo.style}
          >
            <LandingCopyInline value={p.subtitle} />
          </p>
        ) : null}
      </div>
    ) : null;

  if (layoutId === "compact_list") {
    return (
      <SectionShell p={p} className={cn("!py-14 sm:!py-16", className)} defaultBg="white">
        {header}
        <div className="overflow-hidden rounded-3xl border border-zinc-100/80 bg-white shadow-[0_12px_40px_-16px_rgba(15,23,42,0.18)]">
          {members.map((row, i) => (
            <div key={i} className={cn("px-5 py-4 sm:px-6", i > 0 && "border-t border-zinc-100")}>
              <TeamPersonRow row={row} index={i} accent={accent} />
            </div>
          ))}
        </div>
      </SectionShell>
    );
  }

  if (layoutId === "four_column") {
    return (
      <SectionShell p={p} className={cn("!py-14 sm:!py-16", className)} defaultBg="white">
        {header}
        <div className={cn("grid justify-items-center gap-x-6 gap-y-8", teamGridCols(members.length || 1, stack, "row"))}>
          {members.map((row, i) => (
            <TeamPortrait key={i} row={row} index={i} accent={accent} />
          ))}
        </div>
      </SectionShell>
    );
  }

  if (layoutId === "featured_plus_grid") {
    const [first, ...rest] = members;
    return (
      <SectionShell p={p} className={cn("!py-14 sm:!py-16", className)} defaultBg="white">
        {header}
        <div className={cn("items-start gap-6 lg:gap-8", stack ? "flex flex-col" : "grid grid-cols-[minmax(240px,0.85fr)_1.15fr]")}>
          {first ? (
            <div className="overflow-hidden rounded-3xl border border-zinc-100/80 bg-white text-center shadow-[0_12px_40px_-16px_rgba(15,23,42,0.18)]">
              <TeamCoverPhoto row={first} index={0} className="aspect-[4/5] w-full" />
              <div className="px-6 py-5">
                {propText(first.name) ? (
                  <p className="text-lg font-semibold tracking-tight text-zinc-900">{propText(first.name)}</p>
                ) : null}
                {propText(first.role) ? (
                  <p className="mt-1 text-sm text-zinc-500">{propText(first.role)}</p>
                ) : null}
                {propText(first.linkedin_url) ? (
                  <div className="mt-3 flex justify-center">
                    <TeamLinkedInButton url={propText(first.linkedin_url)} accent={accent} />
                  </div>
                ) : null}
              </div>
            </div>
          ) : null}
          {rest.length ? (
            <div className="overflow-hidden rounded-3xl border border-zinc-100/80 bg-white shadow-[0_12px_40px_-16px_rgba(15,23,42,0.18)]">
              {rest.map((row, i) => (
                <div key={i} className={cn("px-5 py-4 sm:px-6", i > 0 && "border-t border-zinc-100")}>
                  <TeamPersonRow row={row} index={i + 1} accent={accent} />
                </div>
              ))}
            </div>
          ) : null}
        </div>
      </SectionShell>
    );
  }

  return (
    <SectionShell p={p} className={cn("!py-14 sm:!py-16", className)} defaultBg="white">
      {header}
      <div className={cn("grid items-stretch gap-5 sm:gap-6", teamGridCols(members.length || 1, stack, "cards"))}>
        {members.map((row, i) => (
          <TeamPhotoCard key={i} row={row} index={i} accent={accent} />
        ))}
      </div>
    </SectionShell>
  );
}

function speakerRows(p: Record<string, unknown>): Record<string, unknown>[] {
  return (Array.isArray(p.items) ? p.items : [])
    .map((it) => (typeof it === "object" && it ? (it as Record<string, unknown>) : {}))
    .filter(
      (row) =>
        propText(row.name) ||
        propText(row.title) ||
        propText(row.company) ||
        propText(row.photo_url) ||
        propText(row.bio),
    );
}

function speakerIndexLabel(index: number): string {
  return String(index + 1).padStart(2, "0");
}

function SpeakerStagePhoto({
  row,
  index = 0,
  className,
}: {
  row: Record<string, unknown>;
  index?: number;
  className?: string;
}) {
  const { live } = useLandingPreviewCtx();
  const photo = editorImageUrl(row.photo_url, "speaker", { live, index });
  const name = propText(row.name);
  const initials = name
    .split(/\s+/)
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  return (
    <div className={cn("overflow-hidden bg-gradient-to-br from-zinc-700 to-zinc-900", className)}>
      {photo ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={photo} alt="" className="h-full w-full object-cover" />
      ) : initials ? (
        <div className={cn(lpAvatarFallback, "h-full min-h-[inherit] bg-zinc-800 text-lg text-white/70")}>{initials}</div>
      ) : (
        <div className={cn(lpAvatarFallback, "h-full min-h-[inherit] bg-zinc-800 text-white/50")}>?</div>
      )}
    </div>
  );
}

function SpeakerSocials({
  row,
  accent,
  align = "left",
  tone = "light",
}: {
  row: Record<string, unknown>;
  accent: string;
  align?: "center" | "left";
  tone?: "light" | "dark";
}) {
  const { live } = useLandingPreviewCtx();
  const linkedin = propText(row.linkedin_url);
  const twitter = propText(row.twitter_url);
  if (!linkedin && !twitter) return null;

  const stop = (e: React.MouseEvent | React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
  };
  const className =
    tone === "dark"
      ? "inline-flex h-9 w-9 items-center justify-center rounded-full border border-white/20 bg-white/10 text-white transition hover:bg-white/20"
      : "inline-flex h-9 w-9 items-center justify-center rounded-full border bg-white shadow-sm transition hover:border-zinc-300";
  const style = tone === "dark" ? undefined : { borderColor: `${accent}33`, color: accent };

  const chip = (href: string, label: string, inner: React.ReactNode) =>
    live ? (
      <a
        href={href}
        aria-label={label}
        className={className}
        style={style}
        onClick={(e) => {
          stop(e);
          openExternalUrlIfValid(href);
        }}
        onPointerDown={(e) => e.stopPropagation()}
      >
        {inner}
      </a>
    ) : (
      <span className={className} style={style} aria-hidden>
        {inner}
      </span>
    );

  return (
    <div className={cn("flex items-center gap-2", align === "center" ? "justify-center" : "justify-start")}>
      {linkedin ? chip(linkedin, "LinkedIn", <Linkedin className="h-4 w-4" aria-hidden />) : null}
      {twitter ? chip(twitter, "X", <span className="text-xs font-bold">𝕏</span>) : null}
    </div>
  );
}

function SpeakerTalkCard({
  row,
  index,
  accent,
}: {
  row: Record<string, unknown>;
  index: number;
  accent: string;
}) {
  const name = propText(row.name);
  const role = propText(row.title) || propText(row.role);
  const company = propText(row.company);
  const bio = propText(row.bio);

  return (
    <article className="flex gap-4 overflow-hidden rounded-2xl border border-zinc-200/80 bg-white p-4 sm:gap-5 sm:p-5">
      <SpeakerStagePhoto row={row} index={index} className="h-[7.5rem] w-[7.5rem] shrink-0 rounded-2xl sm:h-36 sm:w-36" />
      <div className="min-w-0 flex-1 py-0.5">
        <p className="text-[11px] font-semibold uppercase tracking-[0.18em]" style={{ color: accent }}>
          Session {speakerIndexLabel(index)}
        </p>
        {name ? <h4 className="mt-1.5 text-lg font-semibold tracking-tight text-zinc-900 sm:text-xl"><LandingCopyInline value={name} /></h4> : null}
        {role || company ? (
          <p className="mt-1 text-sm text-zinc-500">
            <LandingCopyInline value={role} />
            {role && company ? " · " : ""}
            {company ? <span className="font-medium text-zinc-700"><LandingCopyInline value={company} /></span> : null}
          </p>
        ) : null}
        {bio ? <p className="mt-2 line-clamp-2 text-sm leading-relaxed text-zinc-600"><LandingCopyInline value={bio} /></p> : null}
        <div className="mt-3">
          <SpeakerSocials row={row} accent={accent} />
        </div>
      </div>
    </article>
  );
}

function SpeakerSpotlight({
  items,
  accent,
  stack,
}: {
  items: Record<string, unknown>[];
  accent: string;
  stack: boolean;
}) {
  const count = Math.max(items.length, 1);
  const cols = stack || count === 1 ? "grid-cols-1" : count === 2 ? "grid-cols-2" : "grid-cols-2 lg:grid-cols-3";

  return (
    <div className={cn("grid gap-5 sm:gap-6", cols)}>
      {items.map((row, i) => {
        const name = propText(row.name);
        const role = propText(row.title) || propText(row.role);
        const company = propText(row.company);
        const bio = propText(row.bio);
        return (
          <article key={i} className="overflow-hidden rounded-[28px] border border-zinc-200/80 bg-white">
            <SpeakerStagePhoto row={row} index={i} className="aspect-[4/5] w-full" />
            <div className="p-5 sm:p-6">
              <p className="text-[11px] font-semibold uppercase tracking-[0.18em]" style={{ color: accent }}>
                Speaker {speakerIndexLabel(i)}
              </p>
              {name ? <h4 className="mt-2 text-xl font-semibold tracking-tight text-zinc-900"><LandingCopyInline value={name} /></h4> : null}
              {role || company ? (
                <p className="mt-1 text-sm text-zinc-500">
                  <LandingCopyInline value={role} />
                  {role && company ? " · " : ""}
                  {company ? <span className="font-medium text-zinc-700"><LandingCopyInline value={company} /></span> : null}
                </p>
              ) : null}
              {bio ? <p className="mt-3 text-sm leading-relaxed text-zinc-600"><LandingCopyInline value={bio} /></p> : null}
              <div className="mt-4">
                <SpeakerSocials row={row} accent={accent} />
              </div>
            </div>
          </article>
        );
      })}
    </div>
  );
}

function SpeakerKeynoteStage({
  items,
  accent,
  stack,
}: {
  items: Record<string, unknown>[];
  accent: string;
  stack: boolean;
}) {
  const [selected, setSelected] = useState(0);
  const index = items.length ? Math.min(selected, items.length - 1) : 0;
  const speaker = items[index] ?? {};
  const name = propText(speaker.name);
  const role = propText(speaker.title) || propText(speaker.role);
  const company = propText(speaker.company);
  const bio = propText(speaker.bio);
  const isKeynote = index === 0;

  const selectSpeaker = (next: number) => (e: React.MouseEvent | React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setSelected(next);
  };

  return (
    <div
      className="overflow-hidden rounded-[32px]"
      style={{ backgroundColor: "#111118", color: "#f8f8f8" }}
    >
      <div
        className={cn(
          "items-stretch gap-8 p-6 sm:p-9",
          stack ? "flex flex-col" : "grid grid-cols-[minmax(0,1.05fr)_minmax(220px,0.95fr)]",
        )}
      >
        <div className={cn("flex min-w-0 flex-col justify-center", stack && "text-center")}>
          <span
            className="inline-flex w-fit rounded-full px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.2em]"
            style={{
              ...contrastFill(accent),
              marginInline: stack ? "auto" : undefined,
            }}
          >
            {isKeynote ? "Keynote" : `Session ${speakerIndexLabel(index)}`}
          </span>
          {name ? (
            <h4 className="mt-5 text-3xl font-semibold tracking-tight sm:text-4xl lg:text-[2.7rem]" style={{ color: "#fff" }}>
              <LandingCopyInline value={name} />
            </h4>
          ) : (
            <h4 className="mt-5 text-3xl font-semibold tracking-tight text-white/50">Speaker</h4>
          )}
          {role || company ? (
            <p className="mt-3 text-base" style={{ color: "rgba(255,255,255,0.72)" }}>
              <LandingCopyInline value={role} />
              {role && company ? " · " : ""}
              <LandingCopyInline value={company} />
            </p>
          ) : null}
          {bio ? (
            <p className="mt-5 max-w-xl text-[15px] leading-relaxed" style={{ color: "rgba(255,255,255,0.82)" }}>
              <LandingCopyInline value={bio} />
            </p>
          ) : null}
          <div className={cn("mt-6", stack && "flex justify-center")}>
            <SpeakerSocials row={speaker} accent={accent} align={stack ? "center" : "left"} tone="dark" />
          </div>
          {items.length > 1 ? (
            <div className={cn("mt-8 flex flex-wrap gap-2", stack && "justify-center")}>
              {items.map((row, i) => {
                const active = i === index;
                return (
                  <button
                    key={i}
                    type="button"
                    aria-label={`Show ${propText(row.name) || `speaker ${i + 1}`}`}
                    className="flex items-center gap-2 rounded-full border px-2 py-1.5 text-left transition"
                    style={{
                      borderColor: active ? accent : "rgba(255,255,255,0.18)",
                      backgroundColor: active ? "rgba(255,255,255,0.12)" : "transparent",
                    }}
                    onClick={selectSpeaker(i)}
                    onPointerDown={(e) => e.stopPropagation()}
                  >
                    <SpeakerStagePhoto row={row} index={i} className="h-8 w-8 rounded-full" />
                    <span className="max-w-[9rem] truncate text-xs font-medium" style={{ color: "#fff" }}>
                      {propText(row.name) || `Speaker ${speakerIndexLabel(i)}`}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : null}
        </div>
        <SpeakerStagePhoto
          row={speaker}
          index={index}
          className={cn(
            "min-h-[280px] w-full rounded-[24px] sm:min-h-[340px]",
            stack ? "aspect-[4/5] max-w-sm self-center" : "h-full min-h-[360px] aspect-auto",
          )}
        />
      </div>
    </div>
  );
}

export function SpeakersPreview({
  p,
  accentHex = "#4f46e5",
  className,
}: {
  p: Record<string, unknown>;
  accentHex?: string;
  className?: string;
}) {
  const layoutId = resolveLayoutId("speakers", p);
  const items = speakerRows(p);
  const accent = normalizeHex(accentHex, "#4f46e5");
  const { previewLayout } = useLandingPreviewCtx();
  const stack = previewLayout === "mobile";
  const titleTypo = resolveTitleTypography(p);
  const bodyTypo = resolveBodyTypography(p, { defaultColorClass: "text-zinc-500" });

  const header =
    propText(p.title) || propText(p.subtitle) ? (
      <div className={cn(lpSectionIntroMb, "text-center")}>
        {propText(p.title) ? (
          <h3
            className={cn(
              "text-2xl font-semibold tracking-tight text-zinc-900 sm:text-[1.75rem]",
              titleTypo.className,
            )}
            style={titleTypo.style}
          >
            <LandingCopyInline value={propText(p.title)} />
          </h3>
        ) : null}
        {propText(p.subtitle) ? (
          <p
            className={cn("mx-auto mt-3 max-w-xl text-[15px] leading-relaxed sm:text-base", bodyTypo.className)}
            style={bodyTypo.style}
          >
            <LandingCopyInline value={p.subtitle} />
          </p>
        ) : null}
      </div>
    ) : null;

  if (layoutId === "speaker_row") {
    return (
      <SectionShell p={p} className={cn("!py-14 sm:!py-16", className)} defaultBg="white">
        {header}
        <ol className="divide-y divide-zinc-200 border-y border-zinc-200">
          {items.map((row, i) => {
            const name = propText(row.name);
            const role = propText(row.title) || propText(row.role);
            const company = propText(row.company);
            const bio = propText(row.bio);
            const identity = (
              <div className="min-w-0">
                {name ? <p className="text-base font-semibold tracking-tight text-zinc-900"><LandingCopyInline value={name} /></p> : null}
                {role || company ? (
                  <p className="mt-0.5 text-sm text-zinc-500">
                    <LandingCopyInline value={role} />
                    {role && company ? " · " : ""}
                    {company ? <span className="font-medium text-zinc-700"><LandingCopyInline value={company} /></span> : null}
                  </p>
                ) : null}
              </div>
            );
            const description = bio ? (
              <p className="text-sm leading-relaxed text-zinc-600 sm:text-[15px]"><LandingCopyInline value={bio} /></p>
            ) : (
              <p className="text-sm text-zinc-400">Add a talk description for this speaker.</p>
            );
            return (
              <li
                key={i}
                className={cn(
                  "grid items-start gap-x-4 gap-y-3 py-6 sm:items-center sm:gap-6",
                  stack
                    ? "grid-cols-[2.75rem_4.25rem_minmax(0,1fr)]"
                    : "grid-cols-[3rem_5.25rem_minmax(12rem,0.8fr)_minmax(14rem,1.2fr)]",
                )}
              >
                <span className="text-2xl font-semibold tabular-nums tracking-tight text-zinc-300 sm:text-3xl">
                  {speakerIndexLabel(i)}
                </span>
                <SpeakerStagePhoto row={row} index={i} className="h-16 w-16 rounded-xl sm:h-[4.5rem] sm:w-[4.5rem]" />
                {identity}
                <div className={stack ? "col-span-3 sm:col-span-3" : "min-w-0"}>{description}</div>
              </li>
            );
          })}
        </ol>
      </SectionShell>
    );
  }

  if (layoutId === "speaker_profile") {
    const speaker = items[0] ?? {};
    const panelTint = propText(p.panelTint) || "#F3EFFF";
    const chosen = chosenBlockFill(p, "#F3EFFF");
    const panelFill = chosen || (panelTint.toLowerCase() !== "#f3efff" ? panelTint : "");
    const name = propText(speaker.name);
    const role = propText(speaker.title);
    const company = propText(speaker.company);
    const bio = propText(speaker.bio) || propText(speaker.description);
    const sectionTitle = propText(p.title) || "Meet the speaker";

    return (
      <div
        className={cn(landingSectionPad(previewLayout), lpFadeIn, className, !chosen && "bg-white")}
        style={chosen ? { backgroundColor: chosen } : undefined}
      >
        <div
          className="mx-auto max-w-5xl rounded-3xl border border-violet-100/70 p-6 sm:p-10"
          style={
            panelFill
              ? { backgroundColor: panelFill }
              : { background: `linear-gradient(135deg, #FAF8FF 0%, ${panelTint} 48%, #EDE5FF 100%)` }
          }
        >
          <div className={cn("gap-8", stack ? "flex flex-col" : "grid grid-cols-[180px_1fr] items-center")}>
            <SpeakerStagePhoto row={speaker} index={0} className="mx-auto h-40 w-40 rounded-[28px]" />
            <div>
              <h3
                {...withTypographySize(
                  titleTypo,
                  "text-sm font-bold uppercase tracking-[0.16em] text-[#1A1A1A]",
                )}
              >
                {sectionTitle}
              </h3>
              {name ? <p className="mt-4 text-xl font-semibold text-zinc-900"><LandingCopyInline value={name} /></p> : null}
              {role || company ? (
                <p className="mt-1 text-sm text-zinc-600">{[role, company].filter(Boolean).join(" · ")}</p>
              ) : null}
              {bio ? <p className="mt-4 text-[15px] leading-relaxed text-zinc-700"><LandingCopyInline value={bio} /></p> : null}
              <div className="mt-5">
                <SpeakerSocials row={speaker} accent={accent} />
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (layoutId === "trainer_profile") {
    const speaker = items[0] ?? {};
    const panelTint = propText(p.panelTint) || "#F0F7FF";
    const name = propText(speaker.name);
    const role = propText(speaker.title);
    const company = propText(speaker.company);
    const bio = propText(speaker.bio) || propText(speaker.description);
    const sectionTitle = propText(p.title) || "Trainer";

    return (
      <div className={cn(landingSectionPad(previewLayout), lpFadeIn, className, "bg-white")}>
        <div
          className="mx-auto max-w-5xl rounded-3xl border border-blue-100/80 p-6 sm:p-10"
          style={{
            background: `linear-gradient(135deg, #FFFFFF 0%, ${panelTint} 48%, #E8F2FF 100%)`,
          }}
        >
          <div className={cn("gap-8", stack ? "flex flex-col" : "grid grid-cols-[180px_1fr] items-center")}>
            <SpeakerStagePhoto row={speaker} index={0} className="mx-auto h-40 w-40 rounded-[28px]" />
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.22em]" style={{ color: accent }}>
                {sectionTitle}
              </p>
              {name ? <p className="mt-4 text-xl font-semibold text-zinc-900"><LandingCopyInline value={name} /></p> : null}
              {role || company ? (
                <p className="mt-1 text-sm text-zinc-600">{[role, company].filter(Boolean).join(" · ")}</p>
              ) : null}
              {bio ? <p className="mt-4 text-[15px] leading-relaxed text-zinc-700"><LandingCopyInline value={bio} /></p> : null}
              <div className="mt-5">
                <SpeakerSocials row={speaker} accent={accent} />
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (layoutId === "featured_keynote") {
    return (
      <SectionShell p={p} className={cn("!py-14 sm:!py-16", className)} defaultBg="white">
        {header}
        <SpeakerKeynoteStage items={items.length ? items : [{}]} accent={accent} stack={stack} />
      </SectionShell>
    );
  }

  if (layoutId === "horizontal_scroll") {
    return (
      <SectionShell p={p} className={cn("!py-14 sm:!py-16", className)} defaultBg="white">
        {header}
        <SpeakerSpotlight items={items.length ? items : [{}]} accent={accent} stack={stack} />
      </SectionShell>
    );
  }

  return (
    <SectionShell p={p} className={cn("!py-14 sm:!py-16", className)} defaultBg="white">
      {header}
      <div className={cn("grid gap-4", stack || items.length === 1 ? "grid-cols-1" : "grid-cols-1 lg:grid-cols-2")}>
        {items.map((row, i) => (
          <SpeakerTalkCard key={i} row={row} index={i} accent={accent} />
        ))}
      </div>
    </SectionShell>
  );
}

export function MeetingBookingPreview({
  p,
  accentHex,
  className,
}: {
  p: Record<string, unknown>;
  accentHex: string;
  className?: string;
}) {
  const { previewLayout, scrollToAnchor, live } = useLandingPreviewCtx();
  const layoutId = resolveLayoutId("meeting_booking", p);
  const embedUrl = propText(p.embedUrl);
  const ctaUrl = propText(p.ctaUrl);
  const ctaLabel = propText(p.ctaLabel) || "Schedule";
  const formId = live ? resolveRegistrationFormId(p, live.event) : p.form_id ? String(p.form_id) : "";
  const accent = normalizeHex(accentHex, "#4f46e5");
  const panelTint = propText(p.panelTint) || `${accent}14`;
  const submitLabel = propText(p.submitLabel) || "Schedule Meeting";
  const stack = previewLayout === "mobile";

  if (layoutId === "scheduler_panel") {
    const handleSubmit = (e: React.MouseEvent) => {
      e.preventDefault();
      if (embedUrl && openExternalUrlIfValid(embedUrl)) return;
      if (ctaUrl && openExternalUrlIfValid(ctaUrl)) return;
      if (formId && scrollToAnchor) scrollToAnchor("meeting-booking");
    };

    return (
      <SectionShell p={p} className={cn("!py-14 sm:!py-16", className)} defaultBg="white">
        <div
          className="rounded-2xl border px-6 py-8 sm:px-10 sm:py-10"
          style={{ backgroundColor: panelTint, borderColor: `${accent}22` }}
        >
          <SectionHeader p={p} titleKey="title" subtitleKey="subtitle" />
          {embedUrl && live ? (
            <iframe
              title="Scheduler"
              src={embedUrl}
              className="mb-6 h-[420px] w-full rounded-xl border border-white/80 bg-white"
            />
          ) : null}
          {!embedUrl ? (
            <div className={cn("mb-6 gap-4", stack ? "flex flex-col" : "grid grid-cols-3")}>
              {["Meet with", "Date", "Time"].map((label) => (
                <div key={label}>
                  <p className="mb-1.5 text-xs font-medium text-zinc-600">{label}</p>
                  <div className="flex h-11 items-center rounded-xl border border-zinc-200/80 bg-white px-3 text-sm text-zinc-400">
                    Select {label.toLowerCase()}
                  </div>
                </div>
              ))}
            </div>
          ) : null}
          {live && formId && !embedUrl ? (
            <LandingLiveForm
              formId={formId}
              live={live}
              showSectionCopy={false}
              className="!mt-0"
            />
          ) : (
            <button
              type="button"
              onClick={handleSubmit}
              className={cn(lpBtnPrimary, "w-full justify-center sm:w-auto")}
              style={contrastFill(accentHex)}
            >
              {submitLabel}
              <ArrowRight className="ml-2 h-4 w-4" />
            </button>
          )}
        </div>
      </SectionShell>
    );
  }

  return (
    <SectionShell p={p} className={className} defaultBg="mist">
      {layoutId !== "inline_form" ? <SectionHeader p={p} /> : null}
      {layoutId === "embed_calendly" ? (
        embedUrl ? (
          <iframe title="Scheduler" src={embedUrl} className="h-[480px] w-full rounded-2xl border border-zinc-200/80 bg-white" />
        ) : (
          <div className="flex h-[320px] items-center justify-center rounded-2xl border border-dashed border-zinc-300 bg-white text-sm text-zinc-400">
            Calendar embed URL
          </div>
        )
      ) : layoutId === "inline_form" ? (
        <div className="mx-auto max-w-xl">
          <DemoFormPanel p={p} accentHex={accentHex} />
        </div>
      ) : (
        <div className="mx-auto max-w-lg text-center">
          <a
            href={ctaUrl || "#"}
            className={cn(lpBtnPrimary, "inline-flex")}
            style={contrastFill(accentHex)}
          >
            {ctaLabel}
          </a>
          {!ctaUrl ? (
            <p className="mt-3 text-xs text-zinc-400">Add an external scheduler URL in the inspector</p>
          ) : null}
        </div>
      )}
    </SectionShell>
  );
}

function boothChecklistRows(p: Record<string, unknown>): Record<string, unknown>[] {
  const rows = (Array.isArray(p.checklist) ? p.checklist : [])
    .map((it) => (typeof it === "object" && it ? (it as Record<string, unknown>) : {}))
    .filter((row) => propText(row.label) || propText(row.value));
  if (rows.length) return rows;
  const fallback: Record<string, unknown>[] = [];
  if (propText(p.boothNumber)) fallback.push({ label: "Booth", value: propText(p.boothNumber) });
  if (propText(p.hall)) fallback.push({ label: "Hall", value: propText(p.hall) });
  if (propText(p.directions)) fallback.push({ label: "How to find us", value: propText(p.directions) });
  return fallback;
}

function BoothMapCanvas({
  mapUrl,
  live,
  accent,
  boothNumber,
  className,
}: {
  mapUrl: string;
  live?: boolean;
  accent: string;
  boothNumber?: string;
  className?: string;
}) {
  return (
    <div className={cn("relative overflow-hidden bg-[#d7e2ec]", className)}>
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          backgroundImage:
            "linear-gradient(rgba(255,255,255,0.55) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.55) 1px, transparent 1px)",
          backgroundSize: "32px 32px",
        }}
      />
      <div className="pointer-events-none absolute left-[8%] top-[28%] h-2 w-[46%] rounded-full bg-white/75" />
      <div className="pointer-events-none absolute left-[22%] top-[28%] h-[46%] w-2 rounded-full bg-white/70" />
      <div className="pointer-events-none absolute bottom-[24%] left-[10%] right-[16%] h-2 rounded-full bg-white/80" />
      <div className="pointer-events-none absolute right-[18%] top-[18%] h-20 w-28 rounded-[28px] bg-emerald-200/50" />
      {mapUrl ? (
        <iframe
          title="Booth location"
          src={mapUrl}
          className={cn("absolute inset-0 h-full w-full border-0", !live && "pointer-events-none")}
          loading="lazy"
          referrerPolicy="no-referrer-when-downgrade"
        />
      ) : (
        <div className="absolute left-1/2 top-[44%] z-10 flex -translate-x-1/2 -translate-y-full flex-col items-center">
          <span
            className="flex h-12 w-12 items-center justify-center rounded-full text-white shadow-[0_10px_24px_rgba(15,23,42,0.28)]"
            style={contrastFill(accent)}
          >
            <MapPin className="h-5 w-5" aria-hidden />
          </span>
          {boothNumber ? (
            <span className="mt-2 rounded-full bg-white px-2.5 py-1 text-xs font-semibold text-zinc-900 shadow-sm">
              Booth {boothNumber}
            </span>
          ) : null}
        </div>
      )}
    </div>
  );
}

function BoothMapVisual({
  mapUrl,
  floorPlan,
  live,
  minHeightClass = "min-h-[280px]",
}: {
  mapUrl: string;
  floorPlan: string;
  live?: boolean;
  minHeightClass?: string;
}) {
  if (mapUrl) {
    return (
      <iframe
        title="Booth location"
        src={mapUrl}
        className={cn("h-full w-full rounded-[28px] border-0 bg-zinc-100", minHeightClass, !live && "pointer-events-none")}
        loading="lazy"
        referrerPolicy="no-referrer-when-downgrade"
      />
    );
  }
  if (floorPlan) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={floorPlan} alt="" className={cn("h-full w-full rounded-[28px] object-cover", minHeightClass)} />
    );
  }
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center gap-2 rounded-[28px] bg-zinc-100 text-sm text-zinc-400",
        minHeightClass,
      )}
    >
      <MapPin className="h-6 w-6" aria-hidden />
      Add a map embed or floor plan
    </div>
  );
}

export function BoothPreview({
  p,
  accentHex = "#4f46e5",
  className,
}: {
  p: Record<string, unknown>;
  accentHex?: string;
  className?: string;
}) {
  const { previewLayout, live } = useLandingPreviewCtx();
  const layoutId = resolveLayoutId("booth", p);
  const stack = previewLayout === "mobile";
  const accent = normalizeHex(accentHex, "#4f46e5");
  const mapUrl = propText(p.map_embed_url);
  const floorPlan = editorImageUrl(p.floor_plan_url, "boothFloorPlan", { live });
  const boothNumber = propText(p.boothNumber);
  const hall = propText(p.hall);
  const directions = propText(p.directions);
  const checklist = boothChecklistRows(p);

  if (layoutId === "map_hero") {
    return (
      <SectionShell p={p} className={cn("!py-14 sm:!py-16", className)} defaultBg="white">
        <SectionHeader p={p} />
        <div className="relative overflow-hidden rounded-[32px] bg-[#d7e2ec]">
          <BoothMapCanvas
            mapUrl={mapUrl}
            live={Boolean(live)}
            accent={accent}
            boothNumber={boothNumber}
            className="aspect-[16/10] min-h-[320px] w-full sm:aspect-[2/1] sm:min-h-[380px]"
          />
          <div
            className={cn(
              "absolute z-20 max-w-sm rounded-2xl bg-white p-5 shadow-[0_16px_40px_-18px_rgba(15,23,42,0.4)]",
              stack ? "inset-x-4 bottom-4" : "bottom-6 left-6",
            )}
          >
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em]" style={{ color: accent }}>
              On the map
            </p>
            {boothNumber ? (
              <p className="mt-2 text-3xl font-semibold tracking-tight text-zinc-900">Booth {boothNumber}</p>
            ) : (
              <p className="mt-2 text-3xl font-semibold tracking-tight text-zinc-900">Find us</p>
            )}
            {hall ? <p className="mt-1 text-sm font-medium text-zinc-600">{hall}</p> : null}
            {directions ? <p className="mt-2 text-sm leading-relaxed text-zinc-500"><LandingCopyInline value={directions} /></p> : null}
            {!mapUrl ? (
              <p className="mt-3 text-xs text-zinc-400">Add a map embed URL to show the live map.</p>
            ) : null}
          </div>
        </div>
      </SectionShell>
    );
  }

  if (layoutId === "floor_plan_image") {
    return (
      <SectionShell p={p} className={cn("!py-14 sm:!py-16", className)} defaultBg="white">
        <SectionHeader p={p} />
        <div className="relative overflow-hidden rounded-[32px] bg-zinc-100">
          {floorPlan ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={floorPlan} alt="" className="aspect-[16/10] w-full object-cover sm:aspect-[2/1]" />
          ) : (
            <div className="flex aspect-[16/10] w-full flex-col items-center justify-center gap-2 text-sm text-zinc-400 sm:aspect-[2/1]">
              <MapPin className="h-6 w-6" aria-hidden />
              Add a floor plan image
            </div>
          )}
          <div
            className={cn(
              "absolute z-10 max-w-sm rounded-2xl bg-white/95 p-5 shadow-[0_16px_40px_-18px_rgba(15,23,42,0.35)] backdrop-blur",
              stack ? "inset-x-4 bottom-4" : "bottom-6 left-6",
            )}
          >
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em]" style={{ color: accent }}>
              Find us
            </p>
            {boothNumber ? (
              <p className="mt-2 text-3xl font-semibold tracking-tight text-zinc-900">Booth {boothNumber}</p>
            ) : null}
            {hall ? <p className="mt-1 text-sm font-medium text-zinc-600">{hall}</p> : null}
            {directions ? <p className="mt-2 text-sm leading-relaxed text-zinc-500"><LandingCopyInline value={directions} /></p> : null}
          </div>
        </div>
      </SectionShell>
    );
  }

  if (layoutId === "checklist_cards") {
    return (
      <SectionShell p={p} className={cn("!py-14 sm:!py-16", className)} defaultBg="white">
        <SectionHeader p={p} />
        <div
          className={cn(
            "grid gap-4",
            stack || checklist.length <= 1
              ? "grid-cols-1"
              : checklist.length === 2
                ? "grid-cols-2"
                : "grid-cols-1 sm:grid-cols-3",
          )}
        >
          {checklist.map((row, i) => (
            <article key={i} className="rounded-[28px] border border-zinc-200/80 bg-white p-6">
              <p className="text-[11px] font-semibold uppercase tracking-[0.18em]" style={{ color: accent }}>
                {String(i + 1).padStart(2, "0")}
              </p>
              {propText(row.label) ? (
                <p className="mt-3 text-xs font-semibold uppercase tracking-[0.14em] text-zinc-400">
                  {propText(row.label)}
                </p>
              ) : null}
              {propText(row.value) ? (
                <p className="mt-2 text-xl font-semibold tracking-tight text-zinc-900">{propText(row.value)}</p>
              ) : null}
            </article>
          ))}
        </div>
        {boothNumber || hall ? (
          <p className="mt-8 text-center text-sm text-zinc-500">
            {boothNumber ? `Booth ${boothNumber}` : ""}
            {boothNumber && hall ? " · " : ""}
            {hall}
          </p>
        ) : null}
      </SectionShell>
    );
  }

  return (
    <SectionShell p={p} className={cn("!py-14 sm:!py-16", className)} defaultBg="white">
      <SectionHeader p={p} />
      <div className={cn("items-stretch gap-8 lg:gap-10", stack ? "flex flex-col" : "grid grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)]")}>
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em]" style={{ color: accent }}>
            Find us
          </p>
          {boothNumber ? (
            <p className="mt-3 text-5xl font-semibold tracking-tight text-zinc-900 sm:text-6xl">{boothNumber}</p>
          ) : null}
          {hall ? <p className="mt-2 text-lg font-medium text-zinc-700">{hall}</p> : null}
          {directions ? <p className="mt-4 max-w-md text-[15px] leading-relaxed text-zinc-600"><LandingCopyInline value={directions} /></p> : null}
          {checklist.length ? (
            <ul className="mt-6 space-y-3">
              {checklist.map((row, i) => (
                <li key={i} className="flex items-start gap-3 text-sm">
                  <span
                    className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold text-white"
                    style={contrastFill(accent)}
                  >
                    {String(i + 1)}
                  </span>
                  <div className="min-w-0">
                    {propText(row.label) ? (
                      <p className="font-semibold text-zinc-900">{propText(row.label)}</p>
                    ) : null}
                    {propText(row.value) ? <p className="text-zinc-500">{propText(row.value)}</p> : null}
                  </div>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
        <BoothMapVisual mapUrl={mapUrl} floorPlan={floorPlan} live={Boolean(live)} minHeightClass="min-h-[320px]" />
      </div>
    </SectionShell>
  );
}

function scheduleSessionRows(raw: unknown): Record<string, unknown>[] {
  return (Array.isArray(raw) ? raw : [])
    .map((it) => (typeof it === "object" && it ? (it as Record<string, unknown>) : {}))
    .filter(
      (row) =>
        propText(row.time) ||
        propText(row.title) ||
        propText(row.speaker) ||
        propText(row.location) ||
        propText(row.description),
    );
}

function schedulePreviewDays(
  p: Record<string, unknown>,
  items: Record<string, unknown>[],
): { key: string; label: string }[] {
  if (Array.isArray(p.days) && p.days.length) return normalizeAgendaDays(p);
  const seen: { key: string; label: string }[] = [];
  for (const row of items) {
    const key = propText(row.day);
    if (!key || seen.some((d) => d.key === key)) continue;
    seen.push({ key, label: /^day\s/i.test(key) ? key : `Day ${key}` });
  }
  return seen.length ? seen : [{ key: "1", label: "Day 1" }];
}

function scheduleSessionsForDay(items: Record<string, unknown>[], dayKey: string): Record<string, unknown>[] {
  const keyed = items.some((row) => propText(row.day));
  if (!keyed) return items;
  return items.filter((row) => (propText(row.day) || "1") === dayKey);
}

function ScheduleDayPills({
  days,
  activeIndex,
  accent,
  onChange,
}: {
  days: { key: string; label: string }[];
  activeIndex: number;
  accent: string;
  onChange: (index: number) => void;
}) {
  if (days.length <= 1) return null;
  return (
    <div className="mb-6 flex gap-2 overflow-x-auto pb-1">
      {days.map((d, i) => (
        <button
          key={`${d.key}-${i}`}
          type="button"
          onClick={(e) => {
            testimonialStop(e);
            onChange(i);
          }}
          onPointerDown={testimonialStop}
          className={cn(
            "shrink-0 rounded-full px-4 py-2 text-sm font-medium transition-colors",
            activeIndex === i ? "text-white shadow-sm" : "bg-zinc-100 text-zinc-600 hover:bg-zinc-200",
          )}
          style={activeIndex === i ? contrastFill(accent) : undefined}
        >
          {d.label}
        </button>
      ))}
    </div>
  );
}

export function SchedulePreview({
  p,
  accentHex = "#4f46e5",
  className,
}: {
  p: Record<string, unknown>;
  accentHex?: string;
  className?: string;
}) {
  const layoutId = resolveLayoutId("schedule", p);
  const items = scheduleSessionRows(p.items);
  const [day, setDay] = useState(0);
  const agendaDays = schedulePreviewDays(p, items);
  const accent = normalizeHex(accentHex, "#4f46e5");
  const { previewLayout, scrollToAnchor, live } = useLandingPreviewCtx();
  const stack = previewLayout === "mobile";
  const activeDayIndex = Math.min(day, Math.max(agendaDays.length - 1, 0));
  const activeDayKey = agendaDays[activeDayIndex]?.key || "1";
  const dayItems = scheduleSessionsForDay(items, activeDayKey);

  if (layoutId === "curriculum_list") {
    return (
      <SectionShell p={p} className={cn("!py-14 sm:!py-16", className)} defaultBg="white">
        {propText(p.title) ? (
          <p className="mb-10 text-center text-[11px] font-semibold uppercase tracking-[0.22em]" style={{ color: accent }}>
            <LandingCopyInline value={propText(p.title)} />
          </p>
        ) : null}
        <div className="mx-auto flex max-w-2xl flex-col">
          {items.map((row, i) => (
            <div
              key={i}
              className="flex gap-4 border-b border-zinc-200/90 py-4 last:border-0 sm:gap-6"
            >
              <span className="w-20 shrink-0 text-sm font-semibold tabular-nums text-zinc-900 sm:w-24">
                {propText(row.time)}
              </span>
              <p className="min-w-0 text-sm font-medium text-zinc-700"><LandingCopyInline value={propText(row.title)} /></p>
            </div>
          ))}
        </div>
      </SectionShell>
    );
  }

  if (layoutId === "meetup_agenda") {
    const sessionColor = "#1E3A5F";

    return (
      <SectionShell p={p} className={cn("!py-14 sm:!py-16", className)} defaultBg="white">
        {propText(p.title) ? (
          <p className="mb-8 text-center text-[11px] font-semibold uppercase tracking-[0.22em]" style={{ color: accent }}>
            <LandingCopyInline value={propText(p.title)} />
          </p>
        ) : null}
        <div className="mx-auto max-w-3xl overflow-hidden rounded-2xl border border-orange-100/90 bg-white px-5 py-2 shadow-[0_1px_3px_rgba(255,87,34,0.06)] sm:px-8 sm:py-3">
          {items.map((row, i) => (
            <div
              key={i}
              className="flex items-center gap-4 border-b border-zinc-100 py-4 last:border-0 sm:gap-8"
            >
              <span className="w-20 shrink-0 text-sm font-semibold tabular-nums text-zinc-900 sm:w-28">
                {propText(row.time)}
              </span>
              <p className="min-w-0 text-sm font-medium sm:text-[15px]" style={{ color: sessionColor }}>
                <LandingCopyInline value={propText(row.title)} />
              </p>
            </div>
          ))}
        </div>
      </SectionShell>
    );
  }

  if (layoutId === "agenda_overview") {
    return (
      <SectionShell p={p} className={cn("!py-14 sm:!py-16", className)} defaultBg="white">
        {propText(p.title) ? (
          <p className="mb-8 text-center text-[11px] font-semibold uppercase tracking-[0.22em] text-zinc-500">
            <LandingCopyInline value={propText(p.title)} />
          </p>
        ) : null}
        <ScheduleDayPills days={agendaDays} activeIndex={activeDayIndex} accent={accent} onChange={setDay} />
        <div className="mx-auto flex max-w-3xl flex-col gap-4">
          {dayItems.map((row, i) => (
            <div key={i} className="flex gap-4 border-b border-zinc-100 pb-4 last:border-0 sm:gap-5">
              <span className="w-20 shrink-0 text-sm font-semibold tabular-nums" style={{ color: accent }}>
                {propText(row.time)}
              </span>
              <div className="min-w-0">
                <p className="font-semibold text-zinc-900"><LandingCopyInline value={propText(row.title)} /></p>
                {propText(row.description) ? (
                  <p className="mt-1 text-sm leading-relaxed text-zinc-500"><LandingCopyInline value={row.description} /></p>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      </SectionShell>
    );
  }

  if (layoutId === "agenda_highlights_split") {
    const highlights = Array.isArray(p.highlights) ? p.highlights : [];
    const sideImage = editorImageUrl(p.sideImageUrl, "sessionStage", { live });
    const highlightsTitle = propText(p.highlightsTitle) || "Special highlights";

    return (
      <SectionShell p={p} className={cn("!py-14 sm:!py-16", className)} defaultBg="transparent">
        <div className={cn("mx-auto max-w-6xl gap-10", stack ? "flex flex-col" : "grid grid-cols-2 items-start")}>
          <div className="min-w-0 overflow-hidden rounded-2xl border border-zinc-100/80 bg-white p-6 shadow-[0_1px_3px_rgba(93,63,211,0.06)] sm:p-8">
            {propText(p.title) ? (
              <p className="mb-6 text-[11px] font-semibold uppercase tracking-[0.22em] text-zinc-500">
                <LandingCopyInline value={propText(p.title)} />
              </p>
            ) : null}
            <ScheduleDayPills days={agendaDays} activeIndex={activeDayIndex} accent={accent} onChange={setDay} />
            <div className={cn("gap-6", stack ? "flex flex-col" : "flex")}>
              <div className="min-w-0 flex-1 space-y-4">
                {dayItems.map((row, i) => (
                  <div key={i} className="flex gap-4 border-b border-zinc-100 pb-3 last:border-0">
                    <span className="w-20 shrink-0 text-sm font-semibold tabular-nums" style={{ color: accent }}>
                      {propText(row.time)}
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-zinc-900"><LandingCopyInline value={propText(row.title)} /></p>
                      {propText(row.description) ? (
                        <p className="mt-0.5 text-xs leading-relaxed text-zinc-500"><LandingCopyInline value={row.description} /></p>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
              {!stack && sideImage ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={sideImage}
                  alt=""
                  className="hidden h-36 w-28 shrink-0 rounded-xl object-cover lg:block"
                />
              ) : null}
            </div>
          </div>
          <div className="min-w-0 overflow-hidden rounded-2xl border border-zinc-100/80 bg-white p-6 shadow-[0_1px_3px_rgba(93,63,211,0.06)] sm:p-8">
            <p className="mb-5 text-[11px] font-semibold uppercase tracking-[0.22em] text-zinc-500">
              <LandingCopyInline value={highlightsTitle} />
            </p>
            <div className="grid grid-cols-2 gap-3">
              {highlights.map((it, i) => {
                const row = typeof it === "object" && it ? it : {};
                const Icon = whyMeetUsIconFor(row.icon);
                return (
                  <div
                    key={i}
                    className="flex min-w-0 items-start gap-3 rounded-xl border border-zinc-100/90 bg-zinc-50/40 p-3.5"
                  >
                    <div
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-white"
                      style={contrastFill(accent)}
                    >
                      <Icon className="h-4 w-4" aria-hidden />
                    </div>
                    <p className="min-w-0 text-sm font-medium leading-snug text-zinc-800"><LandingCopyInline value={propText(row.title)} /></p>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </SectionShell>
    );
  }

  if (layoutId === "demo_slot_cards") {
    const footerLabel = propText(p.footerCtaLabel);
    const footerAnchor = str(p.footerCtaAnchor).trim() || "schedule";

    return (
      <SectionShell p={p} className={cn("!py-14 sm:!py-16", className)} defaultBg="white">
        <div className="mx-auto max-w-3xl text-center">
          <p className="text-xs font-bold uppercase tracking-[0.16em]" style={{ color: accent }}>
            {propText(p.title) || "Live demo schedule"}
          </p>
          {propText(p.subtitle) ? (
            <p className="mt-3 text-[15px] leading-relaxed text-zinc-600 sm:text-base"><LandingCopyInline value={p.subtitle} /></p>
          ) : null}
        </div>
        <div
          className={cn(
            "mx-auto mt-10 grid max-w-5xl gap-4",
            stack || items.length <= 1
              ? "grid-cols-1"
              : items.length === 2
                ? "grid-cols-2"
                : items.length === 3
                  ? "grid-cols-1 sm:grid-cols-3"
                  : "grid-cols-2 lg:grid-cols-4",
          )}
        >
          {items.map((row, i) => {
            const ctaLabel = propText(row.ctaLabel) || "Reserve";
            const ctaAnchor = str(row.ctaAnchor).trim() || "schedule";
            return (
              <div
                key={i}
                className="flex flex-col rounded-2xl border border-zinc-100 bg-white p-5 shadow-[0_1px_3px_rgba(0,0,0,0.04)]"
              >
                <p className="text-lg font-semibold text-zinc-900">{propText(row.time)}</p>
                {propText(row.title) ? (
                  <p className="mt-1 text-sm text-zinc-500"><LandingCopyInline value={propText(row.title)} /></p>
                ) : null}
                {live ? (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.preventDefault();
                      scrollToAnchor?.(ctaAnchor);
                    }}
                    className="mt-4 self-start text-sm font-semibold transition-opacity hover:opacity-80"
                    style={{ color: accent }}
                  >
                    {ctaLabel}
                  </button>
                ) : (
                  <span className="mt-4 self-start text-sm font-semibold" style={{ color: accent }}>
                    {ctaLabel}
                  </span>
                )}
              </div>
            );
          })}
        </div>
        {footerLabel ? (
          <div className="mt-8 text-center">
            {live ? (
              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  scrollToAnchor?.(footerAnchor);
                }}
                className="inline-flex items-center gap-1.5 text-sm font-semibold transition-opacity hover:opacity-80"
                style={{ color: accent }}
              >
                {footerLabel}
                <ArrowRight className="h-4 w-4" aria-hidden />
              </button>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-sm font-semibold" style={{ color: accent }}>
                {footerLabel}
                <ArrowRight className="h-4 w-4" aria-hidden />
              </span>
            )}
          </div>
        ) : null}
      </SectionShell>
    );
  }

  if (layoutId === "simple_table") {
    return (
      <SectionShell p={p} className={cn("!py-14 sm:!py-16", className)}>
        <SectionHeader p={p} />
        <div className={cn(lpCardSurface, "overflow-x-auto p-0")}>
          <table className="w-full min-w-[560px] text-left text-sm">
            <thead>
              <tr className="border-b border-zinc-100 bg-zinc-50/80 text-xs uppercase tracking-[0.14em] text-zinc-400">
                <th className="px-5 py-3 pr-4 font-medium">Time</th>
                <th className="px-5 py-3 pr-4 font-medium">Session</th>
                <th className="px-5 py-3 pr-4 font-medium">Speaker</th>
                <th className="px-5 py-3 font-medium">Room</th>
              </tr>
            </thead>
            <tbody>
              {items.map((row, i) => (
                <tr key={i} className="border-b border-zinc-50 last:border-0">
                  <td className="whitespace-nowrap px-5 py-4 pr-4 font-medium text-zinc-900">{propText(row.time)}</td>
                  <td className="px-5 py-4 pr-4 text-zinc-700"><LandingCopyInline value={propText(row.title)} /></td>
                  <td className="px-5 py-4 pr-4 text-zinc-500">{propText(row.speaker)}</td>
                  <td className="px-5 py-4 text-zinc-500">{propText(row.location)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </SectionShell>
    );
  }

  if (layoutId === "day_tabs") {
    return (
      <SectionShell p={p} className={cn("!py-14 sm:!py-16", className)}>
        <SectionHeader p={p} />
        <ScheduleDayPills days={agendaDays} activeIndex={activeDayIndex} accent={accent} onChange={setDay} />
        <div className="flex flex-col gap-3">
          {dayItems.map((row, i) => (
            <div key={i} className={cn(lpCardSurface, "flex min-w-0 gap-4 p-5")}>
              <span className="w-20 shrink-0 text-sm font-semibold tabular-nums" style={{ color: accent }}>
                {propText(row.time)}
              </span>
              <div className="min-w-0">
                <p className="font-medium text-zinc-900"><LandingCopyInline value={propText(row.title)} /></p>
                {propText(row.speaker) ? <p className="mt-0.5 text-sm text-zinc-500">{propText(row.speaker)}</p> : null}
                {propText(row.location) ? <p className="mt-0.5 text-xs text-zinc-400">{propText(row.location)}</p> : null}
              </div>
            </div>
          ))}
        </div>
      </SectionShell>
    );
  }

  return (
    <SectionShell p={p} className={cn("!py-14 sm:!py-16", className)}>
      <SectionHeader p={p} />
      <div className="space-y-0 border-l-2 pl-6" style={{ borderColor: `${accent}33` }}>
        {items.map((row, i) => (
          <div key={i} className="relative min-w-0 pb-8 last:pb-0">
            <span
              className="absolute -left-[31px] top-1 h-3.5 w-3.5 rounded-full ring-4 ring-white"
              style={{ backgroundColor: accent, boxShadow: `0 0 0 4px ${accent}22` }}
            />
            <p className="text-xs font-semibold uppercase tracking-[0.14em]" style={{ color: accent }}>
              {propText(row.time)}
            </p>
            <p className="mt-1 font-semibold text-zinc-900"><LandingCopyInline value={propText(row.title)} /></p>
            {propText(row.speaker) ? <p className="text-sm text-zinc-500">{propText(row.speaker)}</p> : null}
            {propText(row.location) ? (
              <p className="mt-0.5 text-xs text-zinc-400">{propText(row.location)}</p>
            ) : null}
          </div>
        ))}
      </div>
    </SectionShell>
  );
}

function giveawayRows(raw: unknown): Record<string, unknown>[] {
  return (Array.isArray(raw) ? raw : [])
    .map((it) => (typeof it === "object" && it ? (it as Record<string, unknown>) : {}))
    .filter((row) => propText(row.name) || propText(row.description) || propText(row.image_url));
}

function GiveawayPrizePhoto({
  row,
  index,
  className,
}: {
  row: Record<string, unknown>;
  index: number;
  className?: string;
}) {
  const imageUrl = resolvePrizeImageUrl(row.image_url, index);
  return (
    <div className={cn("overflow-hidden bg-zinc-100", className)}>
      {imageUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={imageUrl}
          alt=""
          className="h-full w-full object-cover"
          onError={(e) => {
            const fallback = placeholderImage("prize", index);
            if (e.currentTarget.src !== fallback) e.currentTarget.src = fallback;
          }}
        />
      ) : (
        <div className="flex h-full min-h-[140px] items-center justify-center text-zinc-300">
          <Gift className="h-10 w-10" />
        </div>
      )}
    </div>
  );
}

function GiveawayCta({
  label,
  anchor,
  accent,
  live,
  scrollToAnchor,
  className,
}: {
  label: string;
  anchor: string;
  accent: string;
  live?: boolean;
  scrollToAnchor?: (id: string) => void;
  className?: string;
}) {
  if (!label) return null;
  return (
    <button
      type="button"
      className={cn(lpBtnPrimary, className)}
      style={contrastFill(accent)}
      onClick={(e) => {
        testimonialStop(e);
        if (live && anchor) scrollToAnchor?.(anchor);
      }}
      onPointerDown={testimonialStop}
    >
      {label}
    </button>
  );
}

function GiveawayCountdownClock({ endsAt, accent }: { endsAt: string; accent: string }) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);
  const end = Date.parse(endsAt);
  if (!Number.isFinite(end)) return null;
  if (now == null) {
    return <div className="mt-6 h-[4.75rem]" aria-hidden />;
  }
  const diff = Math.max(0, end - now);
  const parts = [
    { value: Math.floor(diff / 86400000), label: "Days" },
    { value: Math.floor((diff % 86400000) / 3600000), label: "Hrs" },
    { value: Math.floor((diff % 3600000) / 60000), label: "Min" },
    { value: Math.floor((diff % 60000) / 1000), label: "Sec" },
  ];
  const showDays = parts[0].value > 0;
  return (
    <div className="mt-6 flex justify-center gap-2">
      {(showDays ? parts : parts.slice(1)).map((part) => (
        <div key={part.label} className="min-w-[4.25rem] rounded-2xl bg-white/10 px-3 py-3">
          <p className="text-3xl font-semibold tabular-nums tracking-tight" style={{ color: accent }}>
            {String(part.value).padStart(2, "0")}
          </p>
          <p className="mt-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-white/50">{part.label}</p>
        </div>
      ))}
    </div>
  );
}

export function GiveawaysPreview({
  p,
  accentHex = "#4f46e5",
  className,
}: {
  p: Record<string, unknown>;
  accentHex?: string;
  className?: string;
}) {
  const { previewLayout, live, scrollToAnchor } = useLandingPreviewCtx();
  const layoutId = resolveLayoutId("giveaways", p);
  const items = giveawayRows(p.items);
  const cta = propText(p.ctaLabel);
  const ctaAnchor = propText(p.ctaAnchor) || "registration";
  const accent = normalizeHex(accentHex, "#4f46e5");
  const shareUrl = live?.shareUrl || "";
  const stack = previewLayout === "mobile";

  if (layoutId === "prize_qr_split") {
    const panelTint = propText(p.panelTint) || `${accent}14`;
    return (
      <SectionShell p={p} className={cn("!py-14 sm:!py-16", className)} defaultBg="white">
        <div className="overflow-hidden rounded-[32px] border border-zinc-200/70 bg-white p-6 sm:p-10" style={{ backgroundColor: panelTint }}>
          <div className="text-center">
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em]" style={{ color: accent }}>
              Scan to enter
            </p>
            <h3
              {...withTypographySize(
                resolveTitleTypography(p),
                "mt-3 text-2xl font-semibold tracking-tight text-zinc-900 sm:text-3xl",
              )}
            >
              {propText(p.title) || "Win exclusive rewards"}
            </h3>
            {propText(p.subtitle) ? (
              <p
                {...withTypographySize(
                  resolveBodyTypography(p, { defaultColorClass: "text-zinc-600" }),
                  "mx-auto mt-2 max-w-xl text-sm leading-relaxed text-zinc-600",
                )}
              >
                <LandingCopyInline value={p.subtitle} />
              </p>
            ) : null}
          </div>
          <div className={cn("mt-10 items-center gap-10", stack ? "flex flex-col" : "grid grid-cols-[1.2fr_0.8fr]")}>
            <div className={cn("grid gap-5", items.length <= 1 ? "grid-cols-1" : "grid-cols-2")}>
              {items.map((row, i) => (
                <div key={i} className="text-center">
                  <GiveawayPrizePhoto row={row} index={i} className="mx-auto aspect-square max-w-[160px] rounded-2xl" />
                  {propText(row.name) ? (
                    <p className="mt-3 text-sm font-semibold text-zinc-900">{propText(row.name)}</p>
                  ) : null}
                  {propText(row.winner_label) ? (
                    <p className="mt-1 text-xs font-medium" style={{ color: accent }}>
                      {propText(row.winner_label)}
                    </p>
                  ) : null}
                </div>
              ))}
            </div>
            <div className="flex flex-col items-center">
              <LandingQrPanel
                shareUrl={shareUrl}
                caption={propText(p.qrCaption) || "Scan at the booth to participate"}
                accent={accent}
              />
              <GiveawayCta
                label={cta}
                anchor={ctaAnchor}
                accent={accent}
                live={Boolean(live)}
                scrollToAnchor={scrollToAnchor}
                className="mt-6"
              />
            </div>
          </div>
        </div>
      </SectionShell>
    );
  }

  if (layoutId === "prize_gallery") {
    const colClass =
      stack || items.length <= 1
        ? "grid-cols-1"
        : items.length === 2
          ? "grid-cols-2"
          : items.length === 3
            ? "grid-cols-3"
            : "grid-cols-2 sm:grid-cols-3 lg:grid-cols-5";
    return (
      <SectionShell p={p} className={cn("!py-14 sm:!py-16", className)} defaultBg="white">
        <SectionHeader p={p} titleKey="title" subtitleKey="subtitle" />
        <div className={cn("grid gap-6", colClass)}>
          {items.map((row, i) => (
            <div key={i} className="text-center">
              <GiveawayPrizePhoto row={row} index={i} className="mx-auto aspect-square max-w-[152px] rounded-2xl" />
              {propText(row.name) ? <p className="mt-3 text-sm font-semibold text-zinc-900">{propText(row.name)}</p> : null}
              {propText(row.winner_label) ? (
                <p className="mt-1 text-xs font-medium" style={{ color: accent }}>
                  {propText(row.winner_label)}
                </p>
              ) : null}
            </div>
          ))}
        </div>
      </SectionShell>
    );
  }

  if (layoutId === "countdown_banner") {
    const endsAt = propText(p.endsAt);
    return (
      <div
        className={cn("text-center text-white", landingSectionPad(previewLayout), lpFadeIn, className)}
        style={{ backgroundColor: "#0c0c14" }}
      >
        <div className="mx-auto max-w-3xl">
          <Gift className="mx-auto h-8 w-8" style={{ color: accent }} />
          {propText(p.title) ? (
            <h3
              {...withTypographySize(
                resolveTitleTypography(p),
                "mt-4 text-2xl font-semibold tracking-tight sm:text-3xl",
              )}
            >
              <LandingCopyInline value={propText(p.title)} />
            </h3>
          ) : null}
          {propText(p.subtitle) ? (
            <p
              {...withTypographySize(
                resolveBodyTypography(p, { variant: "hero" }),
                "mt-3 text-sm leading-relaxed text-white/65 sm:text-base",
              )}
            >
              <LandingCopyInline value={p.subtitle} />
            </p>
          ) : null}
          {endsAt ? (
            <GiveawayCountdownClock endsAt={endsAt} accent={accent} />
          ) : (
            <p className="mt-5 text-sm text-white/50">Add an end date to show a live countdown.</p>
          )}
          <GiveawayCta
            label={cta}
            anchor={ctaAnchor}
            accent={accent}
            live={Boolean(live)}
            scrollToAnchor={scrollToAnchor}
            className="mt-8"
          />
        </div>
      </div>
    );
  }

  if (layoutId === "rules_plus_cta") {
    return (
      <SectionShell p={p} className={cn("!py-14 sm:!py-16", className)} defaultBg="white">
        <SectionHeader p={p} titleKey="title" subtitleKey="subtitle" />
        <ol className="mb-8 divide-y divide-zinc-200 border-y border-zinc-200">
          {items.map((row, i) => {
            const line = propText(row.name) || propText(row.description);
            if (!line) return null;
            return (
              <li key={i} className="grid grid-cols-[3rem_minmax(0,1fr)] items-start gap-4 py-5">
                <span className="text-2xl font-semibold tabular-nums text-zinc-300">{String(i + 1).padStart(2, "0")}</span>
                <div className="min-w-0">
                  {propText(row.name) ? (
                    <p className="font-semibold text-zinc-900">{propText(row.name)}</p>
                  ) : null}
                  {propText(row.description) ? (
                    <p className={cn("text-sm leading-relaxed text-zinc-600", propText(row.name) && "mt-1")}>
                      <LandingCopyInline value={row.description} />
                    </p>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ol>
        <GiveawayCta
          label={cta}
          anchor={ctaAnchor}
          accent={accent}
          live={Boolean(live)}
          scrollToAnchor={scrollToAnchor}
        />
      </SectionShell>
    );
  }

  if (layoutId === "prize_cards") {
    return (
      <SectionShell p={p} className={cn("!py-14 sm:!py-16", className)} defaultBg="white">
        <SectionHeader p={p} titleKey="title" subtitleKey="subtitle" />
        <div className={cn("grid gap-5", stack || items.length === 1 ? "grid-cols-1" : "grid-cols-2")}>
          {items.map((row, i) => (
            <div key={i} className={cn(lpCardSurface, "p-6 sm:p-7")}>
              <div
                className="flex h-11 w-11 items-center justify-center rounded-xl text-white shadow-sm"
                style={contrastFill(accent)}
              >
                <Gift className="h-5 w-5" />
              </div>
              {propText(row.name) ? <p className="mt-4 font-semibold text-zinc-900">{propText(row.name)}</p> : null}
              {propText(row.description) ? (
                <p className="mt-2 text-sm leading-relaxed text-zinc-600"><LandingCopyInline value={row.description} /></p>
              ) : null}
            </div>
          ))}
        </div>
        <GiveawayCta
          label={cta}
          anchor={ctaAnchor}
          accent={accent}
          live={Boolean(live)}
          scrollToAnchor={scrollToAnchor}
          className="mt-8"
        />
      </SectionShell>
    );
  }

  return (
    <SectionShell p={p} className={cn("!py-14 sm:!py-16", className)} defaultBg="white">
      <SectionHeader p={p} titleKey="title" subtitleKey="subtitle" />
      <div
        className={cn(
          "grid gap-5",
          stack || items.length === 1
            ? "grid-cols-1"
            : items.length === 2
              ? "grid-cols-2"
              : "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3",
        )}
      >
        {items.map((row, i) => (
          <article key={i} className="overflow-hidden rounded-[28px] border border-zinc-200/80 bg-white">
            <div className="relative">
              <GiveawayPrizePhoto row={row} index={i} className="aspect-[4/3] w-full" />
              {propText(row.winner_label) ? (
                <span
                  className="absolute bottom-3 left-3 rounded-full px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-white"
                  style={contrastFill(accent)}
                >
                  {propText(row.winner_label)}
                </span>
              ) : null}
            </div>
            <div className="p-5">
              {propText(row.name) ? (
                <p className="text-base font-semibold tracking-tight text-zinc-900">{propText(row.name)}</p>
              ) : null}
              {propText(row.description) ? (
                <p className="mt-1.5 text-sm leading-relaxed text-zinc-600"><LandingCopyInline value={row.description} /></p>
              ) : null}
            </div>
          </article>
        ))}
      </div>
      <GiveawayCta
        label={cta}
        anchor={ctaAnchor}
        accent={accent}
        live={Boolean(live)}
        scrollToAnchor={scrollToAnchor}
        className="mt-8"
      />
    </SectionShell>
  );
}


function resourceRows(raw: unknown): Record<string, unknown>[] {
  return (Array.isArray(raw) ? raw : [])
    .map((it) => (typeof it === "object" && it ? (it as Record<string, unknown>) : {}))
    .filter(
      (row) =>
        propText(row.title) ||
        propText(row.description) ||
        propText(row.url) ||
        propText(row.stat) ||
        propText(row.icon),
    );
}

function ResourceOpen({
  url,
  live,
  className,
  style,
  children,
}: {
  url: string;
  live?: boolean;
  className?: string;
  style?: React.CSSProperties;
  children: React.ReactNode;
}) {
  if (live && url) {
    return (
      <button
        type="button"
        className={className}
        style={style}
        onClick={(e) => {
          testimonialStop(e);
          openExternalUrlIfValid(url);
        }}
        onPointerDown={testimonialStop}
      >
        {children}
      </button>
    );
  }
  return (
    <span className={className} style={style}>
      {children}
    </span>
  );
}

export function ResourcesPreview({
  p,
  accentHex = "#4f46e5",
  className,
}: {
  p: Record<string, unknown>;
  accentHex?: string;
  className?: string;
}) {
  const layoutId = resolveLayoutId("resources", p);
  const items = Array.isArray(p.items) ? p.items : [];
  const resources = resourceRows(p.items);
  const accent = normalizeHex(accentHex, "#4f46e5");
  const { previewLayout, scrollToAnchor, live } = useLandingPreviewCtx();
  const stack = previewLayout === "mobile";

  if (layoutId === "recognition_past_split") {
    const awards = Array.isArray(p.awards) ? p.awards : [];
    const awardsTitle = propText(p.awardsTitle) || "Awards & recognition";
    const videoLabel = propText(p.videoLabel) || "2026 highlights";
    const sideImage = editorImageUrl(p.sideImageUrl, "conferenceHero", { live });
    const galleryImages = Array.isArray(p.galleryImages) ? p.galleryImages : [];
    const stats = items.filter((it) => {
      const row = typeof it === "object" && it ? it : {};
      return propText(row.stat) || propText(row.title);
    });

    return (
      <SectionShell p={p} className={cn("!py-14 sm:!py-16", className)} defaultBg="transparent">
        <div className={cn("mx-auto max-w-6xl gap-10", stack ? "flex flex-col" : "grid grid-cols-2 items-start")}>
          <div className="rounded-2xl border border-zinc-100/80 bg-white p-6 shadow-[0_1px_3px_rgba(93,63,211,0.06)] sm:p-8">
            <p className="mb-6 text-[11px] font-semibold uppercase tracking-[0.22em] text-zinc-500">
              <LandingCopyInline value={awardsTitle} />
            </p>
            <div className={cn("grid gap-6", stack ? "grid-cols-2" : "grid-cols-4")}>
              {awards.map((it, i) => {
                const row = typeof it === "object" && it ? it : {};
                const Icon = whyMeetUsIconFor(row.icon);
                return (
                  <div key={i} className="flex flex-col items-center text-center">
                    <div
                      className="flex h-10 w-10 items-center justify-center rounded-lg text-white"
                      style={contrastFill(accent)}
                    >
                      <Icon className="h-5 w-5" aria-hidden />
                    </div>
                    {propText(row.title) ? (
                      <p className="mt-3 text-xs font-medium leading-snug text-zinc-600"><LandingCopyInline value={propText(row.title)} /></p>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </div>
          <div className="rounded-2xl border border-zinc-100/80 bg-white p-6 shadow-[0_1px_3px_rgba(93,63,211,0.06)] sm:p-8">
            {propText(p.title) ? (
              <p className="mb-6 text-[11px] font-semibold uppercase tracking-[0.22em] text-zinc-500">
                <LandingCopyInline value={propText(p.title)} />
              </p>
            ) : null}
            <h3 className="text-lg font-semibold text-zinc-900">{videoLabel}</h3>
            <div className="mt-4 grid grid-cols-2 gap-3">
              {stats.map((it, i) => {
                const row = typeof it === "object" && it ? it : {};
                return (
                  <div key={i}>
                    <p className="text-2xl font-bold tracking-tight" style={{ color: accent }}>
                      {propText(row.stat)}
                    </p>
                    <p className="mt-1 text-xs font-medium text-zinc-600"><LandingCopyInline value={propText(row.title)} /></p>
                  </div>
                );
              })}
            </div>
            {galleryImages.length ? (
              <div className="mt-5 flex gap-2 overflow-x-auto pb-1">
                {galleryImages.slice(0, 5).map((src, i) => {
                  const url = str(src) || editorImageUrl("", "meetupGallery", { live, index: i });
                  return (
                    <div
                      key={i}
                      className="relative h-16 w-20 shrink-0 overflow-hidden rounded-lg bg-zinc-200"
                      style={i === 0 ? { boxShadow: `0 0 0 2px ${accent}` } : undefined}
                    >
                      {url ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={url} alt="" className="h-full w-full object-cover" />
                      ) : null}
                      {i === 0 ? (
                        <div className="absolute inset-0 flex items-center justify-center bg-black/25">
                          <Play className="h-4 w-4 text-white" aria-hidden />
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            ) : sideImage ? (
              <div className={cn(lpImageFrame, "relative mt-5 aspect-video overflow-hidden")}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={sideImage} alt="" className="h-full w-full object-cover" />
                <div className="absolute inset-0 flex items-center justify-center bg-black/20">
                  <span className="flex h-10 w-10 items-center justify-center rounded-full bg-white/95 text-zinc-900 shadow-lg">
                    <Play className="ml-0.5 h-4 w-4" aria-hidden />
                  </span>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </SectionShell>
    );
  }

  if (layoutId === "past_highlights") {
    const footerLabel = propText(p.footerCtaLabel);
    const footerAnchor = str(p.footerCtaAnchor).trim() || "highlights";
    const videoLabel = propText(p.videoLabel) || "2026 highlights";
    const sideImage = editorImageUrl(p.sideImageUrl, "conferenceHero", { live });
    const stats = items.filter((it) => {
      const row = typeof it === "object" && it ? it : {};
      return propText(row.stat) || propText(row.title);
    });

    return (
      <SectionShell p={p} className={cn("!py-14 sm:!py-16", className)} defaultBg="white">
        {propText(p.title) ? (
          <p className="mb-10 text-center text-[11px] font-semibold uppercase tracking-[0.22em] text-zinc-500">
            <LandingCopyInline value={propText(p.title)} />
          </p>
        ) : null}
        <div className={cn("mx-auto max-w-5xl gap-10", stack ? "flex flex-col" : "grid grid-cols-2 items-center")}>
          <div className={cn(lpImageFrame, "relative aspect-video w-full overflow-hidden")}>
            {sideImage ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={sideImage} alt="" className="h-full w-full object-cover" />
            ) : (
              <div className="flex h-full min-h-[200px] items-center justify-center bg-zinc-100 text-sm text-zinc-400">
                Video thumbnail
              </div>
            )}
            <div className="absolute inset-0 flex items-center justify-center bg-black/20">
              <span className="flex h-14 w-14 items-center justify-center rounded-full bg-white/95 text-zinc-900 shadow-lg">
                <Play className="ml-0.5 h-6 w-6" aria-hidden />
              </span>
            </div>
          </div>
          <div>
            <h3 className="text-lg font-semibold text-zinc-900">{videoLabel}</h3>
            <div className="mt-6 grid grid-cols-2 gap-4">
              {stats.map((it, i) => {
                const row = typeof it === "object" && it ? it : {};
                return (
                  <div key={i}>
                    <p className="text-2xl font-bold tracking-tight" style={{ color: accent }}>
                      {propText(row.stat)}
                    </p>
                    <p className="mt-1 text-xs font-medium text-zinc-600"><LandingCopyInline value={propText(row.title)} /></p>
                  </div>
                );
              })}
            </div>
            {footerLabel ? (
              <div className="mt-6">
                {live ? (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.preventDefault();
                      scrollToAnchor?.(footerAnchor);
                    }}
                    className="inline-flex items-center gap-1.5 text-sm font-semibold transition-opacity hover:opacity-80"
                    style={{ color: accent }}
                  >
                    {footerLabel}
                    <ArrowRight className="h-4 w-4" aria-hidden />
                  </button>
                ) : (
                  <span className="inline-flex items-center gap-1.5 text-sm font-semibold" style={{ color: accent }}>
                    {footerLabel}
                    <ArrowRight className="h-4 w-4" aria-hidden />
                  </span>
                )}
              </div>
            ) : null}
          </div>
        </div>
      </SectionShell>
    );
  }


  if (layoutId === "meetup_highlights") {
    const footerLabel = propText(p.footerCtaLabel);
    const footerAnchor = str(p.footerCtaAnchor).trim() || "highlights";
    const galleryImages = Array.isArray(p.galleryImages) ? p.galleryImages : [];
    const stats = items.filter((it) => {
      const row = typeof it === "object" && it ? it : {};
      return propText(row.stat) || propText(row.title);
    });
    const panelTint = normalizeHex(p.panelTint, "#FFFBF8");

    return (
      <SectionShell p={p} className={cn("!py-14 sm:!py-16", className)} defaultBg="white">
        {propText(p.title) ? (
          <p className="mb-8 text-center text-[11px] font-semibold uppercase tracking-[0.22em]" style={{ color: accent }}>
            <LandingCopyInline value={propText(p.title)} />
          </p>
        ) : null}
        <div
          className="overflow-hidden rounded-[28px] px-6 py-10 sm:px-10 sm:py-12"
          style={{ backgroundColor: panelTint }}
        >
          <div
            className={cn(
              "mx-auto grid max-w-4xl gap-8",
              stack || stats.length <= 1 ? "grid-cols-1" : "grid-cols-3",
            )}
          >
            {stats.map((it, i) => {
              const row = typeof it === "object" && it ? it : {};
              return (
                <div key={i} className="text-center">
                  <p className="text-3xl font-bold tracking-tight" style={{ color: accent }}>
                    {propText(row.stat)}
                  </p>
                  {propText(row.title) ? (
                    <p className="mt-2 text-sm font-medium text-zinc-600"><LandingCopyInline value={propText(row.title)} /></p>
                  ) : null}
                </div>
              );
            })}
          </div>
          {galleryImages.length ? (
            <div
              className={cn(
                "mx-auto mt-10 grid max-w-4xl gap-3",
                stack ? "grid-cols-1" : "grid-cols-3",
              )}
            >
              {galleryImages.slice(0, 3).map((src, i) => {
                const url = str(src) || editorImageUrl("", "meetupGallery", { live, index: i });
                return (
                  <div key={i} className={cn(lpImageFrame, "aspect-[4/3] overflow-hidden")}>
                    {url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={url} alt="" className="h-full w-full object-cover" />
                    ) : (
                      <div className="flex h-full min-h-[140px] items-center justify-center bg-zinc-100 text-xs text-zinc-400">
                        Photo
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : null}
          {footerLabel ? (
            <div className="mt-8 text-center">
              {live ? (
                <button
                  type="button"
                  onClick={(e) => {
                    e.preventDefault();
                    scrollToAnchor?.(footerAnchor);
                  }}
                  className="inline-flex items-center gap-1.5 text-sm font-semibold transition-opacity hover:opacity-80"
                  style={{ color: accent }}
                >
                  {footerLabel}
                  <ArrowRight className="h-4 w-4" aria-hidden />
                </button>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-sm font-semibold" style={{ color: accent }}>
                  {footerLabel}
                  <ArrowRight className="h-4 w-4" aria-hidden />
                </span>
              )}
            </div>
          ) : null}
        </div>
      </SectionShell>
    );
  }

  if (layoutId === "deliverables_grid") {
    const panelTint = propText(p.panelTint) || `${accent}14`;
    return (
      <SectionShell p={p} className={cn("!py-14 sm:!py-16", className)} defaultBg="white">
        <SectionHeader p={p} titleKey="title" subtitleKey="subtitle" />
        <div
          className="overflow-hidden rounded-[32px] border border-zinc-200/70 p-6 sm:p-10"
          style={{ backgroundColor: panelTint }}
        >
          <div className={cn("grid gap-6", stack || resources.length === 1 ? "grid-cols-1" : "grid-cols-2")}>
            {resources.map((row, i) => {
              const Icon = deliverableIconFor(row.icon || row.title);
              return (
                <div key={i} className="flex items-start gap-4">
                  <div
                    className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl text-white shadow-sm"
                    style={contrastFill(accent)}
                  >
                    <Icon className="h-5 w-5" strokeWidth={1.75} aria-hidden />
                  </div>
                  <div className="min-w-0">
                    {propText(row.title) ? (
                      <p className="font-semibold text-zinc-900"><LandingCopyInline value={propText(row.title)} /></p>
                    ) : null}
                    {propText(row.description) ? (
                      <p className="mt-1 text-sm leading-relaxed text-zinc-600"><LandingCopyInline value={row.description} /></p>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </SectionShell>
    );
  }

  if (layoutId === "link_list") {
    return (
      <SectionShell p={p} className={cn("!py-14 sm:!py-16", className)} defaultBg="white">
        <SectionHeader p={p} titleKey="title" subtitleKey="subtitle" />
        <ul className="divide-y divide-zinc-200 border-y border-zinc-200">
          {resources.map((row, i) => (
            <li key={i}>
              <ResourceOpen
                url={propText(row.url)}
                live={Boolean(live)}
                className="flex w-full items-center justify-between gap-4 py-5 text-left"
              >
                <div className="min-w-0">
                  {propText(row.title) ? (
                    <p className="font-semibold text-zinc-900"><LandingCopyInline value={propText(row.title)} /></p>
                  ) : null}
                  {propText(row.description) ? (
                    <p className="mt-1 text-sm leading-relaxed text-zinc-600"><LandingCopyInline value={row.description} /></p>
                  ) : null}
                </div>
                <ExternalLink className="h-4 w-4 shrink-0 text-zinc-400" />
              </ResourceOpen>
            </li>
          ))}
        </ul>
      </SectionShell>
    );
  }

  if (layoutId === "featured_resource") {
    const [featured, ...rest] = resources;
    const featuredRow = featured || {};
    const featuredUrl = propText(featuredRow.url);
    return (
      <SectionShell p={p} className={cn("!py-14 sm:!py-16", className)} defaultBg="white">
        <SectionHeader p={p} titleKey="title" subtitleKey="subtitle" />
        <div className={cn(lpCardSurface, "flex flex-col gap-6 p-7 sm:flex-row sm:items-center sm:p-8")}>
          <div
            className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl text-white shadow-sm"
            style={contrastFill(accent)}
          >
            <Download className="h-6 w-6" />
          </div>
          <div className="min-w-0 flex-1">
            {propText(featuredRow.title) ? (
              <p className="text-xl font-semibold tracking-tight text-zinc-900">{propText(featuredRow.title)}</p>
            ) : null}
            {propText(featuredRow.description) ? (
              <p className="mt-1.5 text-sm leading-relaxed text-zinc-600"><LandingCopyInline value={featuredRow.description} /></p>
            ) : null}
          </div>
          <ResourceOpen
            url={featuredUrl}
            live={Boolean(live)}
            className={lpBtnPrimary}
            style={contrastFill(accent)}
          >
            {propText(p.ctaLabel) || "Download"}
          </ResourceOpen>
        </div>
        {rest.length ? (
          <ul className="mt-6 divide-y divide-zinc-200 border-y border-zinc-200">
            {rest.map((row, i) => (
              <li key={i}>
                <ResourceOpen
                  url={propText(row.url)}
                  live={Boolean(live)}
                  className="flex w-full items-center justify-between gap-4 py-4 text-left"
                >
                  <div className="min-w-0">
                    {propText(row.title) ? (
                      <p className="font-medium text-zinc-900"><LandingCopyInline value={propText(row.title)} /></p>
                    ) : null}
                    {propText(row.description) ? (
                      <p className="mt-0.5 text-sm text-zinc-500"><LandingCopyInline value={row.description} /></p>
                    ) : null}
                  </div>
                  <ArrowRight className="h-4 w-4 shrink-0" style={{ color: accent }} />
                </ResourceOpen>
              </li>
            ))}
          </ul>
        ) : null}
      </SectionShell>
    );
  }

  const colClass =
    stack || resources.length <= 1
      ? "grid-cols-1"
      : resources.length === 2
        ? "grid-cols-2"
        : "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3";
  return (
    <SectionShell p={p} className={cn("!py-14 sm:!py-16", className)} defaultBg="white">
      <SectionHeader p={p} titleKey="title" subtitleKey="subtitle" />
      <div className={cn("grid gap-5", colClass)}>
        {resources.map((row, i) => {
          const Icon = deliverableIconFor(row.icon || row.title);
          return (
            <article key={i} className="flex flex-col overflow-hidden rounded-[28px] border border-zinc-200/80 bg-white p-6">
              <div
                className="flex h-11 w-11 items-center justify-center rounded-xl text-white shadow-sm"
                style={contrastFill(accent)}
              >
                <Icon className="h-5 w-5" />
              </div>
              {propText(row.title) ? (
                <p className="mt-4 text-base font-semibold tracking-tight text-zinc-900"><LandingCopyInline value={propText(row.title)} /></p>
              ) : null}
              {propText(row.description) ? (
                <p className="mt-1.5 flex-1 text-sm leading-relaxed text-zinc-600"><LandingCopyInline value={row.description} /></p>
              ) : null}
              <ResourceOpen
                url={propText(row.url)}
                live={Boolean(live)}
                className="mt-5 inline-flex items-center gap-1.5 self-start text-sm font-semibold"
                style={{ color: accent }}
              >
                Download
                <ArrowRight className="h-4 w-4" />
              </ResourceOpen>
            </article>
          );
        })}
      </div>
    </SectionShell>
  );
}

function metricRows(p: Record<string, unknown>): { icon: string; value: string; label: string }[] {
  const items = Array.isArray(p.items) ? p.items : [];
  return items
    .map((it) => {
      const row = typeof it === "object" && it ? it : {};
      return {
        icon: str(row.icon) || "building",
        value: propText(row.value),
        label: propText(row.label),
      };
    })
    .filter((row) => row.value || row.label);
}

function metricPreviewRows(p: Record<string, unknown>, live?: boolean) {
  const rows = metricRows(p);
  if (rows.length) return rows;
  if (live) return [];
  return [
    { icon: "building", value: "100+", label: "Companies" },
    { icon: "trending", value: "$2B+", label: "Pipeline influenced" },
    { icon: "users", value: "90%", label: "Customer retention" },
    { icon: "zap", value: "<60d", label: "ROI" },
  ];
}

function metricGridClass(count: number, stack: boolean) {
  if (stack) return count <= 1 ? "grid-cols-1" : "grid-cols-2";
  if (count <= 1) return "grid-cols-1";
  if (count === 2) return "grid-cols-2";
  if (count === 3) return "grid-cols-3";
  return "grid-cols-2 lg:grid-cols-4";
}

function MetricFigure({
  value,
  className,
  style,
}: {
  value: string;
  className?: string;
  style?: { color?: string };
}) {
  return (
    <p
      className={cn(
        "font-semibold tabular-nums tracking-tight whitespace-nowrap leading-none text-zinc-900",
        className,
      )}
      style={style}
    >
      {value}
    </p>
  );
}

function MetricCaption({
  label,
  className,
  style,
}: {
  label: string;
  className?: string;
  style?: { color?: string };
}) {
  return (
    <p className={cn("text-sm font-medium leading-snug text-zinc-600", className)} style={style}>
      {label}
    </p>
  );
}

export function MetricsFooterPreview({
  p,
  accentHex = "#4f46e5",
  className,
}: {
  p: Record<string, unknown>;
  accentHex?: string;
  className?: string;
}) {
  const { previewLayout, live } = useLandingPreviewCtx();
  const layoutId = resolveLayoutId("metrics_footer", p);
  const rows = metricPreviewRows(p, Boolean(live));
  const stack = previewLayout === "mobile";
  const bg = propText(p.backgroundColor) || normalizeHex(accentHex, "#5D3FD3");
  const accent = normalizeHex(accentHex, "#4f46e5");
  const shareUrl = live?.shareUrl || "";

  if (layoutId === "site_footer_bar") {
    const socialLinks = Array.isArray(p.socialLinks) ? p.socialLinks : [];
    const row = previewLayout === "mobile";
    return (
      <div
        className={cn(
          "border-t border-zinc-200/90 bg-zinc-50 text-zinc-600",
          landingSectionPad(previewLayout),
          className,
        )}
      >
        <div
          className={cn(
            "mx-auto flex max-w-6xl items-center gap-4",
            row ? "flex-col py-2 text-center" : "flex-row justify-between",
          )}
        >
          <p className="text-sm font-semibold text-zinc-800"><LandingCopyInline value={propText(p.logoText) || "SaaSBOOMi"} /></p>
          <p className="text-xs text-zinc-500"><LandingCopyInline value={propText(p.copyright) || "© 2027. All rights reserved."} /></p>
          <div className="flex items-center gap-3">
            {socialLinks.map((it, i) => {
              const link = typeof it === "object" && it ? it : {};
              const platform = str(link.platform).toLowerCase();
              const href = propText(link.url);
              const inner = (
                <span
                  className="flex h-8 w-8 items-center justify-center rounded-full bg-zinc-200/80 text-zinc-600"
                  aria-label={platform || "Social link"}
                >
                  {platform === "linkedin" ? (
                    <Linkedin className="h-4 w-4" aria-hidden />
                  ) : (
                    <Share2 className="h-4 w-4" aria-hidden />
                  )}
                </span>
              );
              if (live && href) {
                return (
                  <a key={i} href={href} className="no-underline" onClick={(e) => e.stopPropagation()}>
                    {inner}
                  </a>
                );
              }
              return <span key={i}>{inner}</span>;
            })}
          </div>
        </div>
      </div>
    );
  }

  if (layoutId === "qr_footer") {
    const row = previewLayout === "mobile";
    const qrImageUrl = propText(p.qrImageUrl);
    return (
      <div
        className={cn(landingSectionPad(previewLayout), className)}
        style={{ backgroundColor: bg, color: foregroundOnHex(bg) }}
      >
        <div
          className={cn(
            "mx-auto flex max-w-5xl items-center gap-8",
            row ? "flex-col text-center" : "flex-row justify-between",
          )}
        >
          <p className={cn("text-base font-medium leading-relaxed opacity-90 sm:text-lg", row ? "max-w-md" : "max-w-xl")}>
            {propText(p.message) ? <LandingCopyInline value={p.message} /> : "Scan QR or use the links above to connect with us!"}
          </p>
          <div className={cn("shrink-0 rounded-xl bg-white p-3", row ? "mt-2" : "")}>
            {qrImageUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={qrImageUrl} alt="QR code" className="h-[88px] w-[88px] object-contain" />
            ) : shareUrl ? (
              <QRCodeCanvas value={shareUrl} size={88} level="H" includeMargin={false} />
            ) : (
              <div className="flex h-[88px] w-[88px] items-center justify-center">
                <QrCode className="h-10 w-10 text-zinc-300" />
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (layoutId === "dark_bar") {
    const barBg = propText(p.backgroundColor) || "#000D21";
    return (
      <div
        className={cn(landingSectionPad(previewLayout), className)}
        style={{ backgroundColor: barBg, color: foregroundOnHex(barBg) }}
      >
        <div className={cn("mx-auto grid max-w-5xl gap-6 sm:gap-8", metricGridClass(rows.length, stack))}>
          {rows.map((row, i) => {
            const Icon = resolveMetricIcon(row.icon);
            return (
              <div key={i} className="rounded-2xl border border-white/10 bg-white/5 p-5 text-center sm:text-left">
                <Icon className="mx-auto mb-3 h-5 w-5 sm:mx-0" style={{ color: readableForeground(barBg, accent) }} aria-hidden />
                <p className="text-2xl font-bold tracking-tight"><LandingCopyInline value={row.value} /></p>
                <p className="mt-1 text-xs opacity-70">{row.label}</p>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  if (layoutId === "number_row") {
    return (
      <SectionShell p={p} className={cn("!py-14 sm:!py-16", className)} defaultBg="white">
        <SectionHeader p={p} titleKey="title" subtitleKey="subtitle" align="center" />
        <div
          className={cn(
            "overflow-hidden rounded-[28px] bg-zinc-50 ring-1 ring-zinc-200/80",
            stack ? "grid grid-cols-2" : "flex",
          )}
        >
          {rows.map((row, i) => (
            <div
              key={i}
              className={cn(
                "flex min-w-0 flex-1 flex-col items-center justify-center px-4 py-8 text-center sm:px-5 sm:py-9",
                stack && i % 2 === 1 && "border-l border-zinc-200/80",
                stack && i >= 2 && "border-t border-zinc-200/80",
                !stack && i > 0 && "border-l border-zinc-200/80",
              )}
            >
              <div className="flex h-10 items-end justify-center">
                <MetricFigure value={row.value} className="text-2xl sm:text-[1.75rem]" style={{ color: accent }} />
              </div>
              <MetricCaption label={row.label} className="mt-3 min-h-[2.5rem]" />
            </div>
          ))}
        </div>
      </SectionShell>
    );
  }

  if (layoutId === "split_highlight") {
    const featured = rows[0];
    const rest = rows.slice(1);
    const featuredBg = mixHex(resolveSectionBackgroundHex(p, "white") || "#ffffff", accent, 20 / 255);
    const featuredValueStyle = contrastTextStyle(featuredBg, "#18181b");
    const featuredLabelStyle = contrastTextStyle(featuredBg, "#52525b");
    return (
      <SectionShell p={p} className={cn("!py-14 sm:!py-16", className)} defaultBg="white">
        <SectionHeader p={p} titleKey="title" subtitleKey="subtitle" align="center" />
        <div
          className={cn(
            "gap-4 sm:gap-5",
            stack ? "flex flex-col" : "grid grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] items-stretch",
          )}
        >
          {featured ? (
            <div
              className="flex min-h-[220px] flex-col justify-end rounded-[28px] p-8 sm:min-h-[260px] sm:p-10"
              style={{ backgroundColor: `${accent}14` }}
            >
              <MetricFigure value={featured.value} className="text-4xl sm:text-5xl" style={featuredValueStyle} />
              <MetricCaption label={featured.label} className="mt-4 text-base" style={featuredLabelStyle} />
            </div>
          ) : null}
          {rest.length ? (
            <div className="flex flex-col justify-center divide-y divide-zinc-200/90 rounded-[28px] bg-zinc-50 px-6 sm:px-8">
              {rest.map((row, i) => (
                <div key={i} className="flex items-baseline justify-between gap-4 py-5">
                  <MetricCaption label={row.label} className="min-w-0 pr-2" />
                  <MetricFigure value={row.value} className="text-xl sm:text-[1.375rem]" style={{ color: accent }} />
                </div>
              ))}
            </div>
          ) : null}
        </div>
      </SectionShell>
    );
  }

  return (
    <SectionShell p={p} className={cn("!py-14 sm:!py-16", className)} defaultBg="mist">
      <SectionHeader p={p} titleKey="title" subtitleKey="subtitle" align="center" />
      <div className={cn("grid gap-3 sm:gap-4", metricGridClass(rows.length, stack))}>
        {rows.map((row, i) => {
          const Icon = resolveMetricIcon(row.icon);
          return (
            <article
              key={i}
              className="flex h-full min-h-[148px] flex-col justify-between rounded-[24px] bg-white p-6 ring-1 ring-zinc-200/80 sm:min-h-[168px] sm:p-7"
            >
              <div className="flex items-center gap-2.5">
                <span
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg"
                  style={{ backgroundColor: `${accent}18`, color: accent }}
                >
                  <Icon className="h-4 w-4" />
                </span>
                <MetricCaption label={row.label} className="min-w-0" />
              </div>
              <MetricFigure value={row.value} className="mt-5 text-xl sm:text-2xl" />
            </article>
          );
        })}
      </div>
    </SectionShell>
  );
}
