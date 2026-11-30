import { useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { QRCodeCanvas } from "qrcode.react";
import {
  Bell,
  Check,
  ChevronRight,
  FileText,
  LayoutTemplate,
  NotebookPen,
  Plus,
  ScanLine,
  Send,
  Share2,
  Smartphone,
  type LucideIcon,
} from "lucide-react";
import BusinessCardPreview from "@/components/business-cards/BusinessCardPreview";
import { resolveBusinessCardTemplate } from "@/components/business-cards/templates-config";
import { DEFAULT_COLORS } from "@/components/business-cards/color-palettes";
import type { BusinessCard } from "@/components/business-cards/types";
import { IndividualCardShareDialog } from "@/components/individual/IndividualCardUtilityPanels";
import { avatarPhotoSrcForDisplay } from "@/lib/avatar-photo-url";
import { getEffectiveShareUrl } from "@/lib/businessCardShareUrl";
import {
  ANDROID_PLAY_STORE_URL,
  IOS_APP_STORE_URL,
} from "@/lib/mobileAppStores";
import { usePublicSiteOrigin } from "@/lib/usePublicSiteOrigin";
import { workspacePath } from "@/lib/workspacePath";

type MobilePlatform = "ios" | "android";

const MOBILE_PLATFORMS: Record<
  MobilePlatform,
  { tab: string; store: string; url: string }
> = {
  ios: { tab: "iPhone", store: "App Store", url: IOS_APP_STORE_URL },
  android: { tab: "Android", store: "Google Play", url: ANDROID_PLAY_STORE_URL },
};

type ChecklistKey =
  | "card"
  | "mobile"
  | "share"
  | "contact"
  | "followup";

type OlaiHomeGettingStartedProps = {
  workspaceId: string;
  firstName: string;
  card: BusinessCard | null;
  onShowDashboard: () => void;
};

export default function OlaiHomeGettingStarted({
  workspaceId,
  firstName,
  card,
  onShowDashboard,
}: OlaiHomeGettingStartedProps) {
  const publicOrigin = usePublicSiteOrigin();
  const [shareOpen, setShareOpen] = useState(false);
  const [mobileStepDone, setMobileStepDone] = useState(false);
  const [platform, setPlatform] = useState<MobilePlatform>("ios");

  useEffect(() => {
    // Pre-select Android for Android browsers; everyone else starts on iPhone.
    if (/android/i.test(window.navigator.userAgent)) setPlatform("android");
  }, []);

  const w = (suffix: string) => workspacePath(workspaceId, suffix);
  const greetingName = (firstName || "").trim() || "there";

  const layout = resolveBusinessCardTemplate(card?.layout_id);
  const colors = card?.colors || DEFAULT_COLORS;
  const previewForm: BusinessCard | null = card
    ? {
        ...card,
        avatar_url:
          avatarPhotoSrcForDisplay(card.card_avatar_url) ||
          card.avatar_url ||
          undefined,
      }
    : null;

  const shareUrl = card
    ? getEffectiveShareUrl({
        cardId: card.id,
        publicSlug: card.public_slug,
        workspaceId,
        publicOrigin,
      })
    : "";

  const appStoreUrl = IOS_APP_STORE_URL || ANDROID_PLAY_STORE_URL;
  const activePlatform = MOBILE_PLATFORMS[platform];

  const completed: Record<ChecklistKey, boolean> = {
    card: Boolean(card),
    mobile: mobileStepDone,
    share: false,
    contact: false,
    followup: false,
  };
  const completedCount = Object.values(completed).filter(Boolean).length;

  const checklist = useMemo(
    () =>
      [
        {
          key: "card" as const,
          title: "Create your first card",
          href: w("/business-card"),
          cta: "Create card →",
        },
        {
          key: "mobile" as const,
          title: "Get the mobile app",
          href: appStoreUrl || "#app",
          cta: "Get the app →",
          external: Boolean(appStoreUrl),
          onClick: () => setMobileStepDone(true),
        },
        {
          key: "share" as const,
          title: "Share your card",
          href: null,
          cta: "Share →",
          onClick: () => {
            if (card) setShareOpen(true);
          },
        },
        {
          key: "contact" as const,
          title: "Capture your first contact",
          subtitle: "Scan a card or badge, or add one by hand",
          href: w("/leads"),
          cta: "Add contact →",
        },
        {
          key: "followup" as const,
          title: "Set a follow-up reminder",
          href: w("/follow-ups"),
          cta: "Set reminder →",
        },
      ] as const,
    // workspace paths are stable for a given workspaceId
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [appStoreUrl, card, workspaceId],
  );

  return (
    <div className="flex w-full flex-col gap-3.5 sm:gap-4 max-w-7xl mx-auto">
      <section className="relative overflow-hidden rounded-xl border border-emerald-100 bg-gradient-to-br from-emerald-50/90 via-white to-teal-50/60 px-4 py-3.5 sm:px-5 sm:py-4">
        <span
          aria-hidden
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_12%_20%,rgba(16,185,129,0.18),transparent_40%),radial-gradient(circle_at_88%_30%,rgba(13,148,136,0.12),transparent_42%),radial-gradient(circle_at_50%_100%,rgba(45,212,191,0.12),transparent_45%)]"
        />
        <div className="relative flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-emerald-100">
              <Check className="h-4 w-4 text-emerald-600" strokeWidth={2.5} />
            </div>
            <div>
              <h1 className="text-lg font-semibold tracking-tight text-gray-900 sm:text-xl">
                Your Olai is ready, {greetingName}!
              </h1>
              <p className="mt-0.5 text-xs text-gray-600 sm:text-sm">
                Your card is live. Share it with the next person you meet.
              </p>
            </div>
          </div>
          <div className="flex shrink-0 flex-col items-start gap-1 sm:items-end">
            <button
              type="button"
              onClick={onShowDashboard}
              className="text-xs font-medium text-primary hover:underline sm:text-sm"
            >
              Go to my dashboard →
            </button>
            <p className="text-[11px] text-gray-500">
              You can find these steps again in Settings.
            </p>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 items-stretch gap-3 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.4fr)] lg:gap-4">
        <section className="flex flex-col rounded-xl border border-gray-200/90 bg-white p-3.5 shadow-sm sm:p-4">
          <h2 className="text-sm font-semibold text-[#0A0B3B]">
            Your first business card
          </h2>
          <div className="mx-auto mt-2 w-full max-w-[180px]">
            {previewForm ? (
              <div className="relative mx-auto h-[min(280px,38vh)] w-full overflow-hidden rounded-xl shadow-sm ring-1 ring-gray-100">
                <BusinessCardPreview
                  form={previewForm}
                  template={layout}
                  colors={colors}
                  id={String(card?.id || "home-preview")}
                  requireCardActions
                />
              </div>
            ) : (
              <div className="flex aspect-[9/16] max-h-[240px] flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-gray-200 bg-slate-50 px-4 text-center">
                <p className="text-xs text-gray-500">
                  Create a card to start sharing at events.
                </p>
                <Link
                  href={w("/business-card/editor?new=1")}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Create card
                </Link>
              </div>
            )}
          </div>
          {card ? (
            <div className="mt-3 flex flex-col items-stretch gap-1.5">
              <button
                type="button"
                onClick={() => setShareOpen(true)}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground shadow-sm transition hover:opacity-95"
              >
                <Share2 className="h-3.5 w-3.5" />
                Share my card
              </button>
              <Link
                href={w(
                  `/business-card/editor?card=${encodeURIComponent(String(card.id))}`,
                )}
                className="text-center text-xs font-medium text-primary hover:underline"
              >
                Edit card
              </Link>
            </div>
          ) : null}
        </section>

        <section className="flex min-w-0 flex-col rounded-xl border border-[#E5E7EB] bg-white p-3.5 shadow-sm sm:p-4">
          <div className="text-center">
            <h2 className="text-sm font-bold tracking-tight text-[#0A0B3B] sm:text-base">
              Take Olai with you
            </h2>
            <p className="mx-auto mt-0.5 max-w-[42ch] text-[11px] leading-relaxed text-[#6B7280] sm:text-xs">
              Share your card, scan cards and badges, and capture contacts even
              when you&apos;re offline.
            </p>
          </div>

          <div className="mx-auto mb-4 mt-3 flex w-full max-w-md flex-col items-center gap-4 rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-3 sm:flex-row sm:items-center sm:gap-5 sm:p-4">
            <div className="shrink-0 rounded-xl border border-[#E5E7EB] bg-white p-2.5 shadow-sm">
              {activePlatform.url ? (
                <QRCodeCanvas
                  key={platform}
                  value={activePlatform.url}
                  size={116}
                  level="M"
                  includeMargin={false}
                />
              ) : (
                <div className="flex h-[116px] w-[116px] items-center justify-center text-center text-[11px] text-[#6B7280]">
                  Coming soon
                </div>
              )}
            </div>

            <div className="flex min-w-0 flex-1 flex-col items-center gap-2.5 sm:items-start">
              <div
                role="group"
                aria-label="Choose your phone"
                className="inline-flex rounded-lg border border-[#E5E7EB] bg-white p-0.5 shadow-sm"
              >
                {(Object.keys(MOBILE_PLATFORMS) as MobilePlatform[]).map((key) => {
                  const selected = key === platform;
                  return (
                    <button
                      key={key}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => setPlatform(key)}
                      className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition ${
                        selected
                          ? "bg-[#0A0B3B] text-white shadow-sm"
                          : "text-[#6B7280] hover:text-[#0A0B3B]"
                      }`}
                    >
                      {key === "ios" ? (
                        <AppleGlyph className="h-3.5 w-3.5" />
                      ) : (
                        <PlayGlyph className="h-3.5 w-3.5" />
                      )}
                      {MOBILE_PLATFORMS[key].tab}
                    </button>
                  );
                })}
              </div>

              <p className="text-center text-[11px] leading-relaxed text-[#6B7280] sm:text-left sm:text-xs">
                Point your {activePlatform.tab} camera at the code to open{" "}
                <span className="font-semibold text-[#0A0B3B]">{activePlatform.store}</span>.
                Sign in with the same account.
              </p>

              <StoreButton
                href={activePlatform.url || undefined}
                label={`Open ${activePlatform.store}`}
                onClick={() => setMobileStepDone(true)}
                icon={
                  platform === "ios" ? (
                    <AppleGlyph className="h-3.5 w-3.5" />
                  ) : (
                    <PlayGlyph className="h-4 w-4" />
                  )
                }
              />
            </div>
          </div>

          <div className="mt-auto flex flex-col gap-2.5 border-t border-[#E5E7EB] pt-3 sm:flex-row sm:items-stretch sm:gap-0 sm:divide-x sm:divide-[#E5E7EB]">
            <FeatureCard
              title="Share anywhere"
              description="By QR code, link or straight from your phone."
              icon={Send}
              iconWrapClassName="bg-[#E8F8EF] text-[#1B7A45]"
            />
            <FeatureCard
              title="Scan and save"
              description="Cards, badges and QR codes in under 3 seconds."
              icon={ScanLine}
              iconWrapClassName="bg-[#F0EAFB] text-[#6D28D9]"
            />
            <FeatureCard
              title="Keep the context"
              description="Add notes and set a reminder to reconnect."
              icon={NotebookPen}
              iconWrapClassName="bg-[#E8F8EF] text-[#1B7A45]"
            />
          </div>
        </section>
      </div>

      <div className="flex flex-col overflow-hidden rounded-xl border border-gray-200/90 bg-white shadow-sm sm:flex-row sm:divide-x sm:divide-gray-100">
        <QuickLink
          href={w("/business-card")}
          icon={LayoutTemplate}
          label="Explore templates"
        />
        <QuickLink
          href={w("/business-card/editor?new=1")}
          icon={Plus}
          label="Create another card"
        />
        <QuickLink
          href={
            card
              ? w(
                  `/business-card/editor?card=${encodeURIComponent(String(card.id))}`,
                )
              : w("/business-card")
          }
          icon={FileText}
          label="Turn on your lead form"
        />
      </div>

      <section className="rounded-xl border border-gray-200/90 bg-white p-3.5 shadow-sm sm:p-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="text-sm font-semibold text-gray-900">
            Your first connection starts here
          </h2>
          <div className="flex items-center gap-2.5">
            <span className="text-[11px] font-medium text-gray-500">
              {completedCount} of 5 completed
            </span>
            <div className="h-1 w-24 overflow-hidden rounded-full bg-gray-100">
              <div
                className="h-full rounded-full bg-primary transition-all"
                style={{ width: `${(completedCount / 5) * 100}%` }}
              />
            </div>
          </div>
        </div>
        <ul className="mt-2.5 divide-y divide-gray-100">
          {checklist.map((item) => {
            const done = completed[item.key];
            const content = (
              <>
                <span className="flex min-w-0 items-start gap-2.5">
                  <span
                    className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full ${
                      done
                        ? "bg-emerald-100 text-emerald-600"
                        : "border border-gray-300 bg-white"
                    }`}
                  >
                    {done ? <Check className="h-3 w-3" strokeWidth={2.5} /> : null}
                  </span>
                  <span className="min-w-0">
                    <span
                      className={`block text-xs font-medium sm:text-sm ${
                        done ? "text-gray-500 line-through" : "text-gray-900"
                      }`}
                    >
                      {item.title}
                    </span>
                    {"subtitle" in item && item.subtitle ? (
                      <span className="mt-0.5 block text-[11px] text-gray-500">
                        {item.subtitle}
                      </span>
                    ) : null}
                  </span>
                </span>
                {done ? (
                  <span className="text-[11px] font-medium text-emerald-600">
                    Completed
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-0.5 text-[11px] font-medium text-primary">
                    {item.cta}
                    <ChevronRight className="h-3 w-3" />
                  </span>
                )}
              </>
            );

            if (done) {
              return (
                <li
                  key={item.key}
                  className="flex items-center justify-between gap-3 py-2.5"
                >
                  {content}
                </li>
              );
            }

            if (item.href && "external" in item && item.external) {
              return (
                <li key={item.key}>
                  <a
                    href={item.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={"onClick" in item ? item.onClick : undefined}
                    className="flex items-center justify-between gap-3 py-2.5 hover:bg-slate-50/80"
                  >
                    {content}
                  </a>
                </li>
              );
            }

            if (item.href) {
              return (
                <li key={item.key}>
                  <Link
                    href={item.href}
                    className="flex items-center justify-between gap-3 py-2.5 hover:bg-slate-50/80"
                  >
                    {content}
                  </Link>
                </li>
              );
            }

            return (
              <li key={item.key}>
                <button
                  type="button"
                  onClick={"onClick" in item ? item.onClick : undefined}
                  disabled={!card && item.key === "share"}
                  className="flex w-full items-center justify-between gap-3 py-2.5 text-left hover:bg-slate-50/80 disabled:opacity-50"
                >
                  {content}
                </button>
              </li>
            );
          })}
        </ul>
        <p className="mt-1.5 flex items-center gap-1.5 text-[11px] text-gray-400">
          <Smartphone className="h-3 w-3" />
          Tip: Scanning works best in the mobile app, even offline.
          <Bell className="h-3 w-3" />
        </p>
      </section>

      <IndividualCardShareDialog
        open={shareOpen}
        onOpenChange={setShareOpen}
        shareUrl={shareUrl}
        enabled={Boolean(shareUrl)}
      />
    </div>
  );
}

function FeatureCard({
  title,
  description,
  icon: Icon,
  iconWrapClassName,
}: {
  title: string;
  description: string;
  icon: LucideIcon;
  iconWrapClassName: string;
}) {
  return (
    <div className="flex min-w-0 flex-1 items-start gap-2 px-0.5 sm:px-3">
      <span
        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${iconWrapClassName}`}
      >
        <Icon className="h-3.5 w-3.5" strokeWidth={2.25} />
      </span>
      <div className="min-w-0 text-left">
        <p className="text-xs font-bold leading-tight text-[#0A0B3B]">{title}</p>
        <p className="mt-0.5 text-[11px] leading-snug text-[#6B7280]">
          {description}
        </p>
      </div>
    </div>
  );
}

function StoreButton({
  href,
  label,
  icon,
  onClick,
}: {
  href?: string;
  label: string;
  icon: ReactNode;
  onClick?: () => void;
}) {
  const className =
    "inline-flex min-w-[112px] items-center justify-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs font-semibold text-[#0A0B3B] shadow-sm transition hover:bg-gray-50";

  if (!href) {
    return (
      <span className={`${className} cursor-not-allowed opacity-50`} aria-disabled>
        {icon}
        {label}
      </span>
    );
  }

  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      onClick={onClick}
      className={className}
    >
      {icon}
      {label}
    </a>
  );
}

function AppleGlyph({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      className={className}
      aria-hidden
    >
      <path d="M16.365 1.43c0 1.14-.42 2.2-1.18 3.03-.8.88-2.14 1.56-3.27 1.47-.14-1.1.42-2.25 1.16-3.05.8-.9 2.2-1.55 3.29-1.45zM20.5 17.2c-.56 1.25-.83 1.8-1.55 2.9-.99 1.5-2.38 3.37-4.11 3.39-1.54.02-1.94-.99-4.04-.98-2.1.01-2.54 1-4.08.98-1.73-.02-3.05-1.7-4.04-3.2C.84 17.85-.4 13.4 1.5 10.3c1.15-1.87 2.97-2.96 4.68-2.96 1.74 0 2.83 1 4.27 1 1.4 0 2.25-1.01 4.26-1.01 1.52 0 3.13.83 4.27 2.26-3.75 2.05-3.14 7.4.52 7.61z" />
    </svg>
  );
}

function PlayGlyph({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 256 283" className={className} aria-hidden>
      <path
        fill="#34A853"
        d="M119.553 134.916 1.06 259.061c2.696 9.556 9.658 17.33 18.861 21.059 9.202 3.729 19.612 2.996 28.201-1.988l133.327-75.934-61.896-67.282z"
      />
      <path
        fill="#FBBC04"
        d="M239.371 113.814 181.714 80.791 116.816 137.742l65.162 64.279 57.216-32.669c10.332-5.41 16.806-16.107 16.806-27.769s-6.474-22.36-16.806-27.769h.177z"
      />
      <path
        fill="#EA4335"
        d="M1.06 23.487A31.6 31.6 0 0 0 0 31.61v219.327c.008 2.742.364 5.472 1.06 8.123l122.555-120.965L1.06 23.487z"
      />
      <path
        fill="#4285F4"
        d="m120.436 141.274 61.278-60.483L48.563 4.503A52.4 52.4 0 0 0 32.052 0C17.644-.028 4.978 9.534 1.06 23.399l119.376 117.875z"
      />
    </svg>
  );
}

function QuickLink({
  href,
  icon: Icon,
  label,
}: {
  href: string;
  icon: LucideIcon;
  label: string;
}) {
  return (
    <Link
      href={href}
      className="flex flex-1 items-center justify-between gap-2 px-3 py-2.5 text-xs font-medium text-gray-800 transition hover:bg-slate-50"
    >
      <span className="inline-flex items-center gap-1.5">
        <Icon className="h-3.5 w-3.5 text-primary" />
        {label}
      </span>
      <ChevronRight className="h-3.5 w-3.5 text-gray-400" />
    </Link>
  );
}
