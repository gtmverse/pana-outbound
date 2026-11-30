import { useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import useSWR from "swr";
import { ChevronRight, Link2, Linkedin, Mail, MessageCircle } from "lucide-react";
import { QRCodeCanvas } from "qrcode.react";
import toast from "react-hot-toast";
import QrDesignStep from "@/components/qr/QrDesignStep";
import type { BusinessCard, CardColors } from "@/components/business-cards/types";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import apiClient from "@/lib/apiClient";
import { withQrSource } from "@/lib/publicCardTracking";
import {
  downloadStyledQr,
  type QrDesignConfig,
} from "@/lib/qr-design-config";
import { resolveCardQrDesign } from "@/lib/cardQrDesign";
import { cn } from "@/lib/utils";
import { workspacePath } from "@/lib/workspacePath";

function displayUrl(url: string) {
  try {
    const parsed = new URL(url);
    return `${parsed.host}${parsed.pathname}`.replace(/\/$/, "");
  } catch {
    return url.replace(/^https?:\/\//, "");
  }
}

function isoDate(date: Date) {
  return date.toISOString().slice(0, 10);
}

function rangeFor(tab: "7d" | "30d" | "all") {
  const end = new Date();
  if (tab === "all") {
    return { start: "2020-01-01", end: isoDate(end) };
  }
  const start = new Date();
  start.setDate(end.getDate() - (tab === "7d" ? 6 : 29));
  return { start: isoDate(start), end: isoDate(end) };
}

function formatGrowth(value: unknown) {
  if (value == null) return null;
  const raw = String(value).trim();
  if (!raw || raw === "—" || raw === "-") return null;
  const match = raw.match(/^([+-]?)(\d+(?:\.\d+)?)%$/);
  if (match) {
    const n = Number(match[2]);
    const sign = match[1] || (n > 0 ? "+" : "");
    return `${sign}${Math.round(n)}%`;
  }
  const n = Number(raw);
  if (!Number.isFinite(n)) return null;
  if (n === 0) return "0%";
  const sign = n > 0 ? "+" : "";
  return `${sign}${Math.round(n)}%`;
}

async function copyText(value: string, success: string) {
  if (!value) return;
  await navigator.clipboard.writeText(value);
  toast.success(success);
}

export function IndividualCardQrPanel({
  form,
  colors,
  shareUrl,
  workspaceId,
  patchForm,
}: {
  form: BusinessCard;
  colors: CardColors;
  shareUrl: string;
  workspaceId: string;
  patchForm: (patch: Partial<BusinessCard>, immediate?: boolean) => void;
}) {
  const savedDestination = (form.qr_design?.destination || "").trim();
  const destination = withQrSource(
    savedDestination || shareUrl || workspacePath(workspaceId, "/business-card"),
  );
  const logo = form.company_logo || form.card_avatar_url || form.avatar_url || "";
  const design = useMemo(
    () => resolveCardQrDesign(form.qr_design, colors, logo),
    [colors, form.qr_design, logo],
  );

  function onDesignChange(next: QrDesignConfig) {
    patchForm(
      {
        qr_design: {
          ...next,
          destination: form.qr_design?.destination || "",
        },
      },
      true,
    );
  }

  async function download(format: "png" | "svg") {
    if (!destination) return;
    const slug = (form.full_name || "card").replace(/\s+/g, "-").toLowerCase();
    await downloadStyledQr(destination, design, format, `${slug}-qr.${format}`);
  }

  return (
    <div className="space-y-5">
      <div>
        <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
          QR code
        </p>
        <p className="mt-1 text-xs text-muted-foreground">
          Style the code, and choose the link it opens.
        </p>
      </div>

      <div>
        <p className="mb-1.5 text-sm font-medium text-gray-900">QR link</p>
        <Input
          value={form.qr_design?.destination || ""}
          placeholder={shareUrl || "https://"}
          onChange={(event) =>
            patchForm({
              qr_design: {
                ...(form.qr_design || {}),
                destination: event.target.value,
              },
            })
          }
        />
        <p className="mt-1.5 text-xs text-muted-foreground">
          Leave blank to use this card’s public link.
        </p>
      </div>

      <QrDesignStep
        previewUrl={destination}
        design={design}
        onChange={onDesignChange}
        layout="stack"
      />

      <div className="grid grid-cols-2 gap-2">
        <Button
          type="button"
          variant="outline"
          onClick={() => void download("png")}
        >
          Download PNG
        </Button>
        <Button
          type="button"
          variant="outline"
          onClick={() => void download("svg")}
        >
          Download SVG
        </Button>
      </div>
    </div>
  );
}

function shareMessage(url: string) {
  return `Here's my business card:\n${url}`;
}

function openShareTarget(href: string, popup: boolean) {
  if (popup) {
    window.open(href, "_blank", "noopener,noreferrer");
    return;
  }
  window.location.href = href;
}

export function IndividualCardShareSheet({
  shareUrl,
  enabled,
}: {
  shareUrl: string;
  enabled: boolean;
}) {
  const qrExportRef = useRef<HTMLDivElement>(null);
  const ready = Boolean(enabled && shareUrl);
  const shownUrl = ready ? displayUrl(shareUrl) : "";
  const message = ready ? shareMessage(shareUrl) : "";

  function downloadQr() {
    const canvas = qrExportRef.current?.querySelector("canvas");
    if (!(canvas instanceof HTMLCanvasElement)) {
      toast.error("QR is not ready yet.");
      return;
    }
    canvas.toBlob((blob) => {
      if (!blob) {
        toast.error("Could not export QR.");
        return;
      }
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = objectUrl;
      link.download = "business-card-qr.png";
      link.click();
      URL.revokeObjectURL(objectUrl);
      toast.success("QR image downloaded");
    }, "image/png");
  }

  function shareEmail() {
    if (!ready) return;
    const href = `mailto:?subject=${encodeURIComponent("My business card")}&body=${encodeURIComponent(message)}`;
    openShareTarget(href, false);
  }

  function shareIMessage() {
    if (!ready) return;
    const href = `sms:?&body=${encodeURIComponent(message)}`;
    openShareTarget(href, false);
  }

  function shareLinkedIn() {
    if (!ready) return;
    const href = `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(shareUrl)}`;
    openShareTarget(href, true);
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3 rounded-2xl border border-gray-200 px-4 py-3.5">
        <Link2 className="h-4 w-4 shrink-0 text-gray-700" />
        <p className="min-w-0 flex-1 truncate text-sm text-gray-800">
          {shownUrl || "Save the card to get a link"}
        </p>
        <button
          type="button"
          disabled={!ready}
          onClick={() => void copyText(shareUrl, "Link copied")}
          className="shrink-0 text-sm font-medium text-gray-900 disabled:opacity-40"
        >
          Copy
        </button>
      </div>

      <div className="flex items-center gap-3 rounded-2xl border border-gray-200 px-4 py-3">
        <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-md bg-white">
          {ready ? (
            <QRCodeCanvas value={withQrSource(shareUrl)} size={56} level="M" marginSize={0} />
          ) : (
            <div className="h-14 w-14 rounded-md bg-gray-100" />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-gray-900">Your business card</p>
          <p className="text-sm text-gray-400">QR code</p>
        </div>
        <button
          type="button"
          disabled={!ready}
          onClick={downloadQr}
          className="shrink-0 text-sm font-medium text-gray-900 disabled:opacity-40"
        >
          Download
        </button>
      </div>

      {/* Off-DOM export canvas — keep out of dialog layout flow */}
      {ready ? (
        <div
          ref={qrExportRef}
          className="pointer-events-none fixed left-[-10000px] top-0 h-0 w-0 overflow-hidden opacity-0"
          aria-hidden
        >
          <QRCodeCanvas value={withQrSource(shareUrl)} size={512} level="M" marginSize={2} />
        </div>
      ) : null}

      <div className="pt-1">
        <p className="text-sm text-gray-400">Share via</p>
        <div className="mt-1">
          <ShareChannel
            label="Share via Email"
            disabled={!ready}
            onClick={shareEmail}
            iconClassName="bg-gray-950 text-white"
            icon={<Mail className="h-4 w-4" />}
          />
          <ShareChannel
            label="Share via iMessage"
            disabled={!ready}
            onClick={shareIMessage}
            iconClassName="bg-[#34C759] text-white"
            icon={<MessageCircle className="h-4 w-4" />}
          />
          <ShareChannel
            label="Share via LinkedIn"
            disabled={!ready}
            onClick={shareLinkedIn}
            iconClassName="bg-[#0A66C2] text-white"
            icon={<Linkedin className="h-4 w-4" />}
          />
        </div>
      </div>
    </div>
  );
}

export function IndividualCardShareDialog({
  open,
  onOpenChange,
  shareUrl,
  enabled,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  shareUrl: string;
  enabled: boolean;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex h-auto max-h-[min(90dvh,640px)] w-[calc(100vw-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-[440px] sm:rounded-3xl">
        <DialogHeader className="shrink-0 px-6 pb-2 pt-6 pr-12">
          <DialogTitle className="text-[17px] font-semibold text-gray-900">
            Share card
          </DialogTitle>
        </DialogHeader>
        <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-6 pt-2">
          <IndividualCardShareSheet shareUrl={shareUrl} enabled={enabled} />
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function IndividualCardSharePanel({
  shareUrl,
  enabled,
}: {
  form: BusinessCard;
  shareUrl: string;
  enabled?: boolean;
}) {
  return (
    <div className="space-y-4">
      <div>
        <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
          Share
        </p>
        <p className="mt-1 text-xs text-muted-foreground">
          Copy the link, download the QR, or send the card.
        </p>
      </div>
      <IndividualCardShareSheet
        shareUrl={shareUrl}
        enabled={enabled ?? Boolean(shareUrl)}
      />
    </div>
  );
}

export function IndividualCardStatsPanel({
  workspaceId,
  currentUserId,
  cardId,
  insightHref,
}: {
  workspaceId: string;
  currentUserId: string | null;
  /** Saved card id. Stats are for this card only; none until it's saved. */
  cardId: string | null;
  insightHref: string;
}) {
  const [range, setRange] = useState<"7d" | "30d" | "all">("7d");
  const filters = useMemo(
    () => ({
      ...rangeFor(range),
      memberId: currentUserId || "all",
      cardId: cardId || "",
    }),
    [cardId, currentUserId, range],
  );
  const swrConfig = { revalidateOnFocus: false, dedupingInterval: 30_000 };
  // No card id yet (unsaved new card) → no fetch, so it never shows other cards' stats.
  const statsKey = currentUserId && cardId
    ? [workspaceId, filters.start, filters.end, currentUserId, cardId]
    : null;
  const { data: summary } = useSWR(
    statsKey ? ["card-stats-summary", ...statsKey] : null,
    () => apiClient.getInsightsSummary(workspaceId, filters),
    swrConfig,
  );
  const { data: series } = useSWR(
    statsKey ? ["card-stats-series", ...statsKey] : null,
    () => apiClient.getInsightsSeries(workspaceId, filters),
    swrConfig,
  );
  const { data: breakdowns } = useSWR(
    statsKey ? ["card-stats-breakdowns", ...statsKey] : null,
    () => apiClient.getInsightsBreakdowns(workspaceId, filters),
    swrConfig,
  );

  const views = Array.isArray(series?.views) ? (series.views as number[]) : [];
  const dates = Array.isArray(series?.dates) ? (series.dates as string[]) : [];
  const chart = views.slice(-7);
  const chartDates = dates.slice(-7);
  const peak = Math.max(0, ...chart);
  const peakIndex = chart.indexOf(peak);
  const peakLabel = chartDates[peakIndex]
    ? new Date(`${chartDates[peakIndex]}T00:00:00`).toLocaleDateString("en-US", {
        weekday: "short",
      })
    : "";
  const sources = (breakdowns?.view_source || []) as Array<{
    key: string;
    count: number;
  }>;
  const sourceCount = (keys: string[]) =>
    sources
      .filter((row) => keys.includes(row.key))
      .reduce((sum, row) => sum + Number(row.count || 0), 0);
  const sourceRows = [
    {
      key: "qr_code",
      label: "QR scan",
      color: "bg-orange-500",
      count: sourceCount(["qr_code"]),
    },
    {
      key: "share_link",
      label: "Direct link",
      color: "bg-blue-500",
      count: sourceCount(["share_link", "direct"]),
    },
    {
      key: "accessory",
      label: "NFC tap",
      color: "bg-emerald-500",
      count: sourceCount(["accessory"]),
    },
  ];
  const sourceTotal = sourceRows.reduce((sum, row) => sum + row.count, 0) || 1;
  const sourcePercents = sourceRows.map((row) => ({
    ...row,
    pct: Math.round((row.count / sourceTotal) * 100),
  }));

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
          Stats
        </p>
        <Segmented
          value={range}
          options={[
            { id: "7d", label: "7d" },
            { id: "30d", label: "30d" },
            { id: "all", label: "All" },
          ]}
          onChange={setRange}
        />
      </div>

      <div className="overflow-hidden rounded-xl border border-gray-200">
        <StatRow
          label="Card opened"
          value={Number(summary?.card_views || 0)}
          growth={formatGrowth(summary?.views_growth)}
        />
        <StatRow
          label="Saved to contacts"
          value={Number(summary?.contact_downloads || 0)}
          growth={formatGrowth(summary?.downloads_growth)}
        />
        <StatRow
          label="CTA clicked"
          value={Number(summary?.link_taps || 0)}
          growth={formatGrowth(summary?.taps_growth)}
        />
      </div>

      <div>
        <div className="flex items-end justify-between">
          <p className="text-sm font-medium text-gray-900">Opens per day</p>
          {peak > 0 ? (
            <p className="text-xs text-muted-foreground">
              peak {peak} · {peakLabel}
            </p>
          ) : null}
        </div>
        <div className="mt-3">
          <div className="flex h-24 items-end gap-2">
            {(chart.length ? chart : [0, 0, 0, 0, 0, 0, 0]).map((value, index) => {
              const height = peak > 0 ? Math.max(8, (value / peak) * 100) : 8;
              return (
                <div
                  key={`bar-${index}`}
                  className="min-w-0 flex-1 rounded-sm bg-gray-800"
                  style={{ height: `${height}%` }}
                />
              );
            })}
          </div>
          <div className="mt-1.5 flex gap-2">
            {(chart.length ? chart : [0, 0, 0, 0, 0, 0, 0]).map((_, index) => {
              const label = chartDates[index]
                ? new Date(`${chartDates[index]}T00:00:00`).toLocaleDateString(
                    "en-US",
                    { weekday: "narrow" },
                  )
                : ["M", "T", "W", "T", "F", "S", "S"][index];
              return (
                <span
                  key={`label-${index}`}
                  className="min-w-0 flex-1 text-center text-[10px] text-muted-foreground"
                >
                  {label}
                </span>
              );
            })}
          </div>
        </div>
      </div>

      <div>
        <p className="text-sm font-medium text-gray-900">How they reached it</p>
        <div className="mt-3 space-y-3">
          {sourcePercents.map((row) => (
            <div key={row.key}>
              <div className="mb-1 flex items-center justify-between text-xs">
                <span className="flex items-center gap-2 text-gray-700">
                  <span className={cn("h-2 w-2 rounded-full", row.color)} />
                  {row.label}
                </span>
                <span className="tabular-nums text-muted-foreground">
                  {row.pct}%
                </span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-gray-100">
                <div
                  className={cn("h-full rounded-full", row.color)}
                  style={{ width: `${row.pct}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      </div>

      <Link
        href={insightHref}
        className={cn(buttonVariants({ variant: "outline" }), "w-full")}
      >
        Open full analytics
      </Link>
    </div>
  );
}

function Segmented<T extends string>({
  value,
  options,
  onChange,
  className,
}: {
  value: T;
  options: { id: T; label: string }[];
  onChange: (value: T) => void;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex rounded-lg border border-gray-200 bg-gray-50 p-0.5",
        className,
      )}
    >
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          onClick={() => onChange(option.id)}
          className={cn(
            "flex-1 rounded-md px-2.5 py-1.5 text-xs font-medium",
            value === option.id
              ? "bg-white text-gray-900 shadow-sm"
              : "text-gray-500 hover:text-gray-900",
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

function ShareChannel({
  label,
  icon,
  iconClassName,
  onClick,
  disabled,
}: {
  label: string;
  icon: ReactNode;
  iconClassName: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="flex w-full items-center gap-3 rounded-xl py-2.5 text-left hover:bg-gray-50 disabled:opacity-40"
    >
      <span
        className={cn(
          "flex h-10 w-10 shrink-0 items-center justify-center rounded-full",
          iconClassName,
        )}
      >
        {icon}
      </span>
      <span className="min-w-0 flex-1 text-[15px] font-medium text-gray-900">
        {label}
      </span>
      <ChevronRight className="h-4 w-4 shrink-0 text-gray-400" />
    </button>
  );
}

function StatRow({
  label,
  value,
  growth,
}: {
  label: string;
  value: number;
  growth: string | null;
}) {
  const up = Boolean(growth && growth.startsWith("+"));
  const down = Boolean(growth && growth.startsWith("-"));
  return (
    <div className="flex items-center justify-between border-b border-gray-100 px-3 py-3 last:border-b-0">
      <p className="text-sm text-gray-700">{label}</p>
      <div className="flex items-baseline gap-2">
        <p className="text-lg font-semibold tabular-nums text-gray-900">
          {value.toLocaleString()}
        </p>
        {growth ? (
          <span
            className={cn(
              "text-xs font-medium",
              up && "text-emerald-600",
              down && "text-red-600",
              !up && !down && "text-muted-foreground",
            )}
          >
            {growth}
          </span>
        ) : null}
      </div>
    </div>
  );
}
