import type { ReactNode } from "react";
import { ArrowRight, Check, FileText, Pencil, Share2, Smartphone } from "lucide-react";
import BusinessCardPreview from "@/components/business-cards/BusinessCardPreview";
import { resolveBusinessCardTemplate } from "@/components/business-cards/templates-config";
import { DEFAULT_COLORS } from "@/components/business-cards/color-palettes";
import type {
  BusinessCard,
  BusinessCardConfiguration,
} from "@/components/business-cards/types";
import { avatarPhotoSrcForDisplay } from "@/lib/avatar-photo-url";
import {
  ANDROID_PLAY_STORE_URL,
  IOS_APP_STORE_URL,
} from "@/lib/mobileAppStores";

interface BusinessCardWelcomeReadyProps {
  card: BusinessCard;
  workspaceTemplate?: BusinessCardConfiguration | null;
  onShare: () => void;
  onEdit: () => void;
  onLeadCapture: () => void;
  onDismiss?: () => void;
}

export default function BusinessCardWelcomeReady({
  card,
  workspaceTemplate,
  onShare,
  onEdit,
  onLeadCapture,
  onDismiss,
}: BusinessCardWelcomeReadyProps) {
  const layout = resolveBusinessCardTemplate(
    card.layout_id || workspaceTemplate?.layout_id,
  );
  const colors = card.colors || workspaceTemplate?.colors || DEFAULT_COLORS;
  const previewForm: BusinessCard = {
    ...card,
    avatar_url:
      avatarPhotoSrcForDisplay(card.card_avatar_url) ||
      card.avatar_url ||
      undefined,
    company_logo:
      card.company_logo ||
      workspaceTemplate?.sample_company_logo_url ||
      undefined,
  };

  return (
    <div className="flex min-h-full w-full flex-col">
      <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col items-center gap-8 px-2 py-4 sm:py-8">
        <div className="grid w-full grid-cols-1 items-start gap-8 lg:grid-cols-[minmax(0,400px)_minmax(0,1fr)] lg:gap-10">
          <div className="mx-auto w-full max-w-[360px] overflow-hidden rounded-2xl shadow-sm">
            <div className="relative h-[min(560px,70vh)] w-full">
              <BusinessCardPreview
                form={previewForm}
                template={layout}
                colors={colors}
                id={String(card.id || "welcome-preview")}
                bannerImageUrl={workspaceTemplate?.banner_image_url}
              />
            </div>
          </div>

          <div className="flex flex-col gap-3">
            <div className="flex flex-col items-center text-center">
              <div className="relative mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-emerald-100">
                <Check className="h-8 w-8 text-emerald-600" strokeWidth={2.5} />
                <span
                  aria-hidden
                  className="pointer-events-none absolute -inset-3 rounded-full bg-[radial-gradient(circle_at_20%_20%,rgba(255,84,0,0.25),transparent_45%),radial-gradient(circle_at_80%_30%,rgba(16,185,129,0.2),transparent_40%),radial-gradient(circle_at_50%_90%,rgba(59,130,246,0.15),transparent_45%)]"
                />
              </div>
              <h1 className="text-2xl font-semibold tracking-tight text-gray-900 sm:text-3xl">
                Your business card is ready!
              </h1>
              <p className="mt-2 max-w-lg text-sm text-gray-500 sm:text-base">
                Your digital business card has been created successfully. Start
                sharing it and make meaningful connections at events.
              </p>
            </div>
            <div className="flex flex-col gap-2">
              <ActionButton
                variant="primary"
                icon={<Share2 className="h-5 w-5" />}
                label="Share your card"
                onClick={onShare}
              />
              <ActionButton
                variant="secondary"
                icon={<Pencil className="h-5 w-5" />}
                label="Edit details"
                onClick={onEdit}
              />
              <div className="relative">
                <ActionButton
                  variant="recommended"
                  icon={<FileText className="h-5 w-5" />}
                  label="Add lead capture form"
                  badge="Recommended"
                  onClick={onLeadCapture}
                />
                {/* <p className="mt-2 rounded-lg border w-1/2 border-orange-100 bg-orange-50 px-3 py-2 text-xs text-orange-900">
                  To start capturing leads,{" "}
                  <span className="font-semibold">add a lead capture form</span> to
                  your business card.
                </p> */}
              </div>

              {/* {onDismiss ? (
                <button
                  type="button"
                  onClick={onDismiss}
                  className="mt-2 text-sm font-medium text-gray-500 hover:text-gray-800"
                >
                  Go to my cards
                </button>
              ) : null} */}
            </div>
          </div>
        </div>
      </div>

      <MobileAppStoreBanner />
    </div>
  );
}

function MobileAppStoreBanner() {
  const hasIos = Boolean(IOS_APP_STORE_URL);
  const hasAndroid = Boolean(ANDROID_PLAY_STORE_URL);
  if (!hasIos && !hasAndroid) return null;

  return (
    <div className="mt-auto w-full border-t border-orange-100 bg-[#fff4ed]">
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-4 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6 sm:px-6">
        <div className="flex min-w-0 items-start gap-3 sm:items-center">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white shadow-sm ring-1 ring-orange-100">
            <Smartphone className="h-5 w-5 text-[#E56339]" aria-hidden />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-gray-900">
              Get the Pana Outbound mobile app
            </p>
            <p className="mt-0.5 text-xs text-gray-600 sm:text-sm">
              Share your card, capture leads at events, and manage your
              connections on the go.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:justify-end">
          {hasIos ? (
            <a
              href={IOS_APP_STORE_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 rounded-lg bg-black px-3 py-2 text-white transition hover:bg-gray-900"
              aria-label="Download on the App Store"
            >
              <AppleGlyph className="h-5 w-5 shrink-0" />
              <span className="flex flex-col leading-none">
                <span className="text-[9px] font-medium opacity-90">
                  Download on the
                </span>
                <span className="text-sm font-semibold tracking-tight">
                  App Store
                </span>
              </span>
            </a>
          ) : null}
          {hasAndroid ? (
            <a
              href={ANDROID_PLAY_STORE_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 rounded-lg bg-black px-3 py-2 text-white transition hover:bg-gray-900"
              aria-label="Get it on Google Play"
            >
              <PlayGlyph className="h-5 w-5 shrink-0" />
              <span className="flex flex-col leading-none">
                <span className="text-[9px] font-medium opacity-90">
                  GET IT ON
                </span>
                <span className="text-sm font-semibold tracking-tight">
                  Google Play
                </span>
              </span>
            </a>
          ) : null}
        </div>
      </div>
    </div>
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
      <path fill="#34A853" d="M119.553 134.916 1.06 259.061c2.696 9.556 9.658 17.33 18.861 21.059 9.202 3.729 19.612 2.996 28.201-1.988l133.327-75.934-61.896-67.282z" />
      <path fill="#FBBC04" d="M239.371 113.814 181.714 80.791 116.816 137.742l65.162 64.279 57.216-32.669c10.332-5.41 16.806-16.107 16.806-27.769s-6.474-22.36-16.806-27.769h.177z" />
      <path fill="#EA4335" d="M1.06 23.487A31.6 31.6 0 0 0 0 31.61v219.327c.008 2.742.364 5.472 1.06 8.123l122.555-120.965L1.06 23.487z" />
      <path fill="#4285F4" d="m120.436 141.274 61.278-60.483L48.563 4.503A52.4 52.4 0 0 0 32.052 0C17.644-.028 4.978 9.534 1.06 23.399l119.376 117.875z" />
    </svg>
  );
}

function ActionButton({
  variant,
  icon,
  label,
  badge,
  onClick,
}: {
  variant: "primary" | "secondary" | "recommended";
  icon: ReactNode;
  label: string;
  badge?: string;
  onClick: () => void;
}) {
  const base =
    "relative flex w-full items-center justify-center gap-2 rounded-xl px-5 py-3.5 text-sm font-semibold transition-all active:scale-[0.99]";
  const styles =
    variant === "primary"
      ? "bg-[#E56339] text-white hover:bg-[#ca5732] shadow-md shadow-orange-500/20"
      : variant === "recommended"
        ? "border border-emerald-200 bg-emerald-50 text-emerald-900 hover:bg-emerald-100"
        : "border border-gray-200 bg-white text-gray-800 hover:bg-gray-50 shadow-sm";

  return (
    <button type="button" onClick={onClick} className={`${base} ${styles} flex flex-row items-center !justify-start gap-2`}>
      {icon}
      <span>{label}</span>
      {badge ? (
        <span className="rounded-full bg-[#CCF8D4] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[#248740]">
          {badge}
        </span>
      ) : null}
      <ArrowRight className="h-5 w-5 ml-auto" />
    </button>
  );
}
