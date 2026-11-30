/** Shared list and door tools used by the Attendees screen (event-attendee-list.tsx). */
import { useCallback, useEffect, useMemo, useState } from "react";
import toast from "react-hot-toast";
import useSWR from "swr";
import { formatDistanceToNowStrict } from "date-fns";
import { BarChart3, Download, List, Loader2, Printer, Users, X } from "lucide-react";
import { cn } from "@/lib/utils";
import apiClient from "@/lib/apiClient";
import { Switch } from "@/components/ui/switch";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { printBadges } from "@/components/badge/badge-print";
import { downloadBadgesPdf } from "@/components/badge/badge-download";
import { BADGE_PRINT_SIZES, DEFAULT_PRINT_SIZE, badgePrintSize } from "@/components/badge/badge-design";
import { badgeEventInfo, participantBadgePass } from "@/lib/badgePass";
import { roleLabel } from "@/lib/eventHosting";

export type GuestView = "guests" | "analytics";
// Soft, readable avatar tints; picked from the name so a person keeps their colour.
const AVATAR_TINTS = [
  "bg-orange-100 text-orange-700",
  "bg-sky-100 text-sky-700",
  "bg-violet-100 text-violet-700",
  "bg-emerald-100 text-emerald-700",
  "bg-rose-100 text-rose-700",
  "bg-amber-100 text-amber-800",
  "bg-indigo-100 text-indigo-700",
  "bg-teal-100 text-teal-700",
];

export function tintFor(name: string): string {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return AVATAR_TINTS[h % AVATAR_TINTS.length];
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase() || "?";
}

export function arrivalTime(value: string | null): { time: string; ago: string } | null {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return {
    time: d.toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }),
    ago: `${formatDistanceToNowStrict(d)} ago`,
  };
}

// ── Pieces ────────────────────────────────────────────────────────────────

export function ViewSwitch({ value, onChange, guestCount }: { value: GuestView; onChange: (v: GuestView) => void; guestCount?: number }) {
  const options: { value: GuestView; label: string; icon: typeof List; count?: number }[] = [
    { value: "guests", label: "Attendee list", icon: List, count: guestCount },
    { value: "analytics", label: "Door analytics", icon: BarChart3 },
  ];
  return (
    <div className="inline-flex rounded-xl border border-gray-200 bg-gray-100/70 p-1 dark:border-border dark:bg-muted/40" role="tablist" aria-label="Attendance view">
      {options.map((o) => {
        const active = value === o.value;
        return (
          <button
            key={o.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(o.value)}
            className={cn(
              "inline-flex items-center gap-2 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all",
              active
                ? "bg-white text-gray-900 shadow-sm ring-1 ring-gray-200/80 dark:bg-card dark:text-gray-100 dark:ring-border"
                : "text-gray-500 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-100",
            )}
          >
            <o.icon className="h-3.5 w-3.5" aria-hidden />
            {o.label}
            {o.count != null ? (
              <span
                className={cn(
                  "rounded-full px-1.5 py-px text-[10px] tabular-nums",
                  active ? "bg-gray-900 text-white dark:bg-gray-100 dark:text-gray-900" : "bg-gray-200 text-gray-600 dark:bg-muted dark:text-gray-300",
                )}
              >
                {o.count}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

/** A summary card that doubles as the status filter. */
export function FilterCard({
  active,
  onClick,
  label,
  value,
  hint,
  icon: Icon,
  tone,
  progress,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  value: number | string;
  hint: string;
  icon: typeof Users;
  tone: "neutral" | "emerald" | "amber" | "violet";
  progress?: number;
}) {
  const toneIcon = {
    neutral: "bg-gray-900 text-white dark:bg-gray-100 dark:text-gray-900",
    emerald: "bg-emerald-500 text-white",
    amber: "bg-amber-500 text-white",
    violet: "bg-violet-500 text-white",
  }[tone];
  const toneBar = { neutral: "bg-gray-900 dark:bg-gray-100", emerald: "bg-emerald-500", amber: "bg-amber-500", violet: "bg-violet-500" }[tone];
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        "group relative flex w-full flex-col overflow-hidden rounded-2xl border bg-white p-4 text-left transition-all duration-200 dark:bg-card",
        active
          ? "border-gray-900 shadow-[0_8px_24px_-12px_rgba(15,23,42,.35)] dark:border-gray-200"
          : "border-gray-200/90 hover:-translate-y-0.5 hover:border-gray-300 hover:shadow-md dark:border-border",
      )}
    >
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-gray-500 dark:text-gray-400">{label}</span>
        <span className={cn("flex h-7 w-7 items-center justify-center rounded-lg transition-transform group-hover:scale-105", toneIcon)}>
          <Icon className="h-3.5 w-3.5" aria-hidden />
        </span>
      </div>
      <span className="mt-2 text-[28px] font-semibold leading-none tracking-tight tabular-nums text-gray-900 dark:text-gray-100">
        {value}
      </span>
      <span className="mt-2 text-[11px] text-gray-400 dark:text-gray-500">{hint}</span>
      {progress != null ? (
        <span className="mt-3 block h-1 w-full overflow-hidden rounded-full bg-gray-100 dark:bg-muted">
          <span className={cn("block h-full rounded-full transition-[width] duration-700", toneBar)} style={{ width: `${Math.min(100, progress)}%` }} />
        </span>
      ) : null}
    </button>
  );
}

export function StatusBadge({ status }: { status: string }) {
  const checked = status === "checked_in";
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold",
        checked
          ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300"
          : "bg-gray-100 text-gray-600 dark:bg-muted dark:text-gray-300",
      )}
    >
      <span className={cn("h-1.5 w-1.5 rounded-full", checked ? "bg-emerald-500" : "bg-gray-400")} aria-hidden />
      {checked ? "Checked in" : "Not arrived"}
    </span>
  );
}

function readPref(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writePref(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* private mode — the choice just won't stick */
  }
}

type BadgePerson = {
  id: string;
  display_name: string;
  company?: string;
  job_title?: string;
  role: string;
  pass_code?: string;
  ticket_code?: string;
  role_label?: string;
};

/** Badges at the door and in bulk: size, print-on-check-in, print and PDF download. */
export function useBadgePrinting(event: Record<string, any>, workspaceId: string) {
  const design = event?.badge_design || {};
  const sizeKey = `eb-print-size:${event.id}`;
  const autoKey = `eb-auto-print:${event.id}`;
  const [size, setSizeState] = useState<string>(design?.print?.size || DEFAULT_PRINT_SIZE);
  const [autoPrint, setAutoPrintState] = useState(false);

  useEffect(() => {
    const savedSize = readPref(sizeKey);
    if (savedSize) setSizeState(badgePrintSize(savedSize).id);
    setAutoPrintState(readPref(autoKey) === "1");
  }, [sizeKey, autoKey]);

  const { data: settings } = useSWR(
    workspaceId ? ["workspace-settings", workspaceId, "badge-print"] : null,
    () => apiClient.fetch(`/v1/workspaces/${workspaceId}/settings/`),
  );
  const eventInfo = useMemo(() => badgeEventInfo(event, settings), [event, settings]);

  const print = useCallback(
    async (people: BadgePerson[]) => {
      if (!people.length) return;
      try {
        await printBadges(
          people.map((p) => participantBadgePass(eventInfo, p, p.role_label || roleLabel(p.role))),
          size,
          design,
        );
      } catch (err: unknown) {
        toast.error((err as Error)?.message || "Couldn't open the print dialog.");
      }
    },
    [eventInfo, size, design],
  );

  /** Progress of a PDF download, or null when idle. */
  const [downloading, setDownloading] = useState<{ done: number; total: number } | null>(null);

  const download = useCallback(
    async (people: BadgePerson[], filename: string) => {
      if (!people.length) {
        toast.error("No badges to download yet.");
        return;
      }
      setDownloading({ done: 0, total: people.length });
      try {
        await downloadBadgesPdf(
          people.map((p) => participantBadgePass(eventInfo, p, p.role_label || roleLabel(p.role))),
          size,
          design,
          { filename, onProgress: (done, total) => setDownloading({ done, total }) },
        );
        toast.success(`Downloaded ${people.length} badge${people.length === 1 ? "" : "s"}`);
      } catch (err: unknown) {
        toast.error((err as Error)?.message || "Couldn't create the badge PDF.");
      } finally {
        setDownloading(null);
      }
    },
    [eventInfo, size, design],
  );

  return {
    size,
    downloading,
    download,
    setSize: (v: string) => {
      setSizeState(v);
      writePref(sizeKey, v);
    },
    autoPrint,
    setAutoPrint: (v: boolean) => {
      setAutoPrintState(v);
      writePref(autoKey, v ? "1" : "0");
    },
    print,
  };
}

export function BadgePrintMenu({
  printing,
  pageCount,
  onPrintPage,
  designHref,
  downloadCount,
  onDownloadAll,
}: {
  printing: ReturnType<typeof useBadgePrinting>;
  pageCount: number;
  onPrintPage: () => void;
  designHref: string;
  /** Everyone who has a badge (registered or checked in), across all pages. */
  downloadCount?: number;
  onDownloadAll?: () => void;
}) {
  const progress = printing.downloading;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="inline-flex items-center gap-1.5 rounded-full border border-gray-200 bg-white px-3 py-1.5 text-[11px] font-medium text-gray-600 transition hover:text-gray-900 dark:border-border dark:bg-card dark:text-gray-300 dark:hover:text-gray-100"
        >
          {progress ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Printer className="h-3.5 w-3.5" aria-hidden />}
          {progress ? `Badges ${progress.done}/${progress.total}` : "Badges"}
          {printing.autoPrint ? <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-label="Printing on check-in" /> : null}
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-0">
        <div className="border-b border-gray-100 px-4 py-3">
          <p className="text-sm font-semibold text-gray-900">Badges</p>
          <p className="mt-0.5 text-xs text-gray-500">Your custom badge design, one badge per page at the size below.</p>
        </div>
        <div className="space-y-3 px-4 py-3">
          <div className="space-y-1.5">
            <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-gray-500">Paper size</p>
            <div className="grid grid-cols-2 gap-1.5">
              {BADGE_PRINT_SIZES.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => printing.setSize(s.id)}
                  className={cn(
                    "rounded-lg border px-2.5 py-1.5 text-left transition-colors",
                    printing.size === s.id ? "border-gray-900 bg-gray-900 text-white" : "border-gray-200 text-gray-700 hover:border-gray-300",
                  )}
                >
                  <span className="block text-xs font-semibold">{s.label}</span>
                  <span className={cn("block truncate text-[10px]", printing.size === s.id ? "text-white/70" : "text-gray-400")}>{s.hint}</span>
                </button>
              ))}
            </div>
          </div>
          <label className="flex items-center justify-between gap-3 rounded-lg bg-gray-50 px-3 py-2.5">
            <span>
              <span className="block text-xs font-semibold text-gray-900">Print on check-in</span>
              <span className="block text-[11px] text-gray-500">Opens the print dialog right after each check-in or scan.</span>
            </span>
            <Switch checked={printing.autoPrint} onCheckedChange={printing.setAutoPrint} />
          </label>
        </div>
        <div className="space-y-2 border-t border-gray-100 px-4 py-3">
          {onDownloadAll ? (
            <button
              type="button"
              disabled={!downloadCount || Boolean(progress)}
              onClick={onDownloadAll}
              className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-gray-900 px-3 py-2 text-xs font-semibold text-white transition hover:bg-gray-700 disabled:opacity-40"
            >
              {progress ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" /> Preparing {progress.done} of {progress.total}…
                </>
              ) : (
                <>
                  <Download className="h-3.5 w-3.5" /> Download all {downloadCount ?? ""} badges (PDF)
                </>
              )}
            </button>
          ) : null}
          <div className="flex items-center justify-between gap-2">
            <a href={designHref} className="text-[11px] font-medium text-gray-500 underline-offset-2 hover:text-gray-900 hover:underline">
              Edit badge design
            </a>
            <button
              type="button"
              disabled={!pageCount}
              onClick={onPrintPage}
              className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 px-3 py-1.5 text-xs font-semibold text-gray-700 transition hover:border-gray-300 hover:text-gray-900 disabled:opacity-40"
            >
              <Printer className="h-3.5 w-3.5" /> Print {pageCount} shown
            </button>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}

export function FilterChip({ label, onRemove }: { label: string; onRemove: () => void }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-gray-200 bg-white py-0.5 pl-2.5 pr-1 text-[11px] font-medium text-gray-700 dark:border-border dark:bg-card dark:text-gray-200">
      {label}
      <button
        type="button"
        onClick={onRemove}
        className="flex h-4 w-4 items-center justify-center rounded-full text-gray-400 hover:bg-gray-100 hover:text-gray-700 dark:hover:bg-muted"
        aria-label={`Remove ${label}`}
      >
        <X className="h-3 w-3" />
      </button>
    </span>
  );
}
