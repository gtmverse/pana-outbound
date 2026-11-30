import { useState } from "react";
import {
  BookUser,
  CalendarClock,
  ChevronDown,
  Download,
  Loader2,
  MapPin,
  MoreHorizontal,
  Play,
  Radio,
  Settings,
  SlidersHorizontal,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ConfigSheet } from "@/components/events/pre-event-signals/config-sheet";
import { SIGNAL_TYPE_LABELS } from "@/components/events/pre-event-signals/constants";
import { cn } from "@/lib/utils";
import type { SignalSources } from "./use-signal-sources";

function SourceCell({
  icon: Icon,
  title,
  status,
  detail,
  children,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  status?: React.ReactNode;
  detail: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <div className="flex min-w-0 items-start gap-3 p-4">
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gray-100 text-gray-600">
        <Icon className="h-4 w-4" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-sm font-semibold text-gray-900">{title}</p>
          {status}
        </div>
        <div className="mt-0.5 text-xs text-gray-500">{detail}</div>
        {children ? <div className="mt-2.5 flex flex-wrap items-center gap-2">{children}</div> : null}
      </div>
    </div>
  );
}

function StatusDot({ tone, label }: { tone: "live" | "manual" | "off"; label: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium",
        tone === "live" && "border-emerald-200 bg-emerald-50 text-emerald-800",
        tone === "manual" && "border-amber-200 bg-amber-50 text-amber-800",
        tone === "off" && "border-gray-200 bg-gray-50 text-gray-600",
      )}
    >
      <span
        className={cn(
          "h-1.5 w-1.5 rounded-full",
          tone === "live" && "animate-pulse bg-emerald-500",
          tone === "manual" && "bg-amber-500",
          tone === "off" && "bg-gray-400",
        )}
      />
      {label}
    </span>
  );
}

/**
 * The three ways prospects get into this list, each with its own action:
 * social listening, the event directory, and ICP matches near the venue.
 */
export function ProspectSources({
  sources,
  canEdit,
  directoryCount,
  nearbyCount,
  findingNearby,
  onFindNearby,
  layout = "row",
  withConfigSheet = true,
}: {
  sources: SignalSources;
  canEdit: boolean;
  directoryCount: number;
  nearbyCount: number;
  findingNearby: boolean;
  onFindNearby: () => void;
  /** "stack" lists the sources vertically, for use inside a side sheet. */
  layout?: "row" | "stack";
  /** Set false when the parent renders <SignalConfigSheet> itself. */
  withConfigSheet?: boolean;
}) {
  const { config, configured, scanning } = sources;
  const hashtags: string[] = config?.hashtags ?? [];
  const tone = config?.is_active ? "live" : configured ? "manual" : "off";
  const statusLabel = config?.is_active
    ? `Every ${config?.scrape_frequency_hours ?? 24}h`
    : configured
      ? "Manual"
      : "Not set up";

  return (
    <>
      <div
        className={cn(
          "grid divide-y divide-gray-100 rounded-xl border border-gray-200/90 bg-white shadow-2xs dark:divide-gray-800 dark:border-gray-800 dark:bg-gray-950",
          layout === "row" && "lg:grid-cols-3 lg:divide-x lg:divide-y-0",
        )}
      >
        <SourceCell
          icon={Radio}
          title="Social listening"
          status={<StatusDot tone={tone} label={statusLabel} />}
          detail={
            scanning ? (
              <span className="inline-flex items-center gap-1.5 text-blue-700">
                <Loader2 className="h-3 w-3 animate-spin" /> Scanning posts… this can take a few minutes
              </span>
            ) : configured ? (
              <span className="block truncate" title={hashtags.join(", ")}>
                {hashtags.slice(0, 3).join(", ")}
                {hashtags.length > 3 ? ` +${hashtags.length - 3}` : ""}
                {sources.lastScanSummary ? ` · ${sources.lastScanSummary}` : ""}
              </span>
            ) : (
              "Find people posting about this event on LinkedIn and X."
            )
          }
        >
          {canEdit ? (
            <>
              <Button
                size="sm"
                variant={configured ? "outline" : "default"}
                className="h-7 gap-1.5 text-xs"
                onClick={sources.runScan}
                disabled={scanning}
              >
                <Play className="h-3 w-3" />
                {scanning ? "Scanning…" : configured ? "Run scan" : "Start scanning"}
              </Button>
              <DropdownMenu modal={false}>
                <DropdownMenuTrigger asChild>
                  <Button size="sm" variant="ghost" className="h-7 w-7 p-0" aria-label="Social listening options">
                    <MoreHorizontal className="h-4 w-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="min-w-[12rem]">
                  <DropdownMenuItem onClick={sources.openConfigure} className="gap-2 text-sm">
                    <Settings className="h-4 w-4 text-gray-500" /> Configure hashtags
                  </DropdownMenuItem>
                  {configured ? (
                    <DropdownMenuItem
                      onClick={() => sources.setScheduled(!config?.is_active)}
                      disabled={sources.saving}
                      className="gap-2 text-sm"
                    >
                      <CalendarClock className="h-4 w-4 text-gray-500" />
                      {config?.is_active ? "Stop scheduled scans" : "Scan on a schedule"}
                    </DropdownMenuItem>
                  ) : null}
                </DropdownMenuContent>
              </DropdownMenu>
            </>
          ) : null}
        </SourceCell>

        <SourceCell
          icon={BookUser}
          title="Event directory"
          status={
            directoryCount > 0 ? <StatusDot tone="live" label={`${directoryCount} imported`} /> : null
          }
          detail="Speakers, exhibitors and sponsors from the event's published site."
        >
          {canEdit ? (
            <Button
              size="sm"
              variant="outline"
              className="h-7 gap-1.5 text-xs"
              onClick={sources.importDirectory}
              disabled={sources.importing}
            >
              {sources.importing ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <Download className="h-3 w-3" />
              )}
              {sources.importing ? "Importing…" : directoryCount > 0 ? "Re-import" : "Import directory"}
            </Button>
          ) : null}
        </SourceCell>

        <SourceCell
          icon={MapPin}
          title="Nearby ICPs"
          status={nearbyCount > 0 ? <StatusDot tone="live" label={`${nearbyCount} found`} /> : null}
          detail="People matching your ICP near the venue. Searching is free; unlocking uses credits."
        >
          {canEdit ? (
            <Button
              size="sm"
              variant="outline"
              className="h-7 gap-1.5 text-xs"
              onClick={onFindNearby}
              disabled={findingNearby}
            >
              {findingNearby ? <Loader2 className="h-3 w-3 animate-spin" /> : <MapPin className="h-3 w-3" />}
              {nearbyCount > 0 ? "Refresh" : "Find nearby"}
            </Button>
          ) : null}
        </SourceCell>
      </div>

      {withConfigSheet ? <SignalConfigSheet sources={sources} /> : null}
    </>
  );
}

/** Hashtag and schedule editor for social listening. */
export function SignalConfigSheet({ sources }: { sources: SignalSources }) {
  return (
    <ConfigSheet
      open={sources.sheetOpen}
      onOpenChange={sources.setSheetOpen}
      configForm={sources.configForm}
      setConfigForm={sources.setConfigForm}
      saving={sources.saving}
      onSave={sources.saveConfig}
      onSaveEnable={sources.saveConfig}
    />
  );
}

/** Post-event accuracy and scoring-weight suggestions. Renders nothing until there is data. */
export function ScoringInsights({ sources }: { sources: SignalSources }) {
  const { accuracyReport: report, weightSuggestions } = sources;
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const hasWeights = Boolean(weightSuggestions && Object.keys(weightSuggestions).length > 0);
  if (!report && !hasWeights) return null;

  return (
    <div className="rounded-xl border border-gray-200/90 bg-white shadow-2xs">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left"
      >
        <span className="flex items-center gap-2 text-sm font-semibold text-gray-900">
          <SlidersHorizontal className="h-4 w-4 text-gray-500" />
          Scoring insights
          {report ? (
            <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-700">
              {report.overall_accuracy_pct}% accurate
            </span>
          ) : null}
        </span>
        <ChevronDown className={cn("h-4 w-4 text-gray-400 transition-transform", open && "rotate-180")} />
      </button>
      {open ? (
        <div className="space-y-4 border-t border-gray-100 px-4 py-4">
          {report ? (
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">
                Post-event accuracy
              </p>
              <div className="mt-2 grid grid-cols-3 gap-3 text-sm">
                <div>
                  <p className="text-xs text-gray-500">Saved as leads</p>
                  <p className="font-semibold tabular-nums">{report.total_approved}</p>
                </div>
                <div>
                  <p className="text-xs text-gray-500">Actually attended</p>
                  <p className="font-semibold tabular-nums">{report.total_matched_attendees}</p>
                </div>
                <div>
                  <p className="text-xs text-gray-500">Accuracy</p>
                  <p className="font-semibold tabular-nums text-blue-700">{report.overall_accuracy_pct}%</p>
                </div>
              </div>
            </div>
          ) : null}
          {hasWeights ? (
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">
                Suggested signal weights
              </p>
              <p className="mt-0.5 text-xs text-gray-500">
                Based on who actually attended past events. Applies to every event in this workspace.
              </p>
              <div className="mt-2 space-y-1.5">
                {Object.entries(weightSuggestions!).map(([type, data]: [string, any]) => (
                  <label key={type} className="flex items-center gap-2 text-sm text-gray-700">
                    <input
                      type="checkbox"
                      checked={picked.has(type)}
                      onChange={(e) =>
                        setPicked((prev) => {
                          const next = new Set(prev);
                          if (e.target.checked) next.add(type);
                          else next.delete(type);
                          return next;
                        })
                      }
                    />
                    {SIGNAL_TYPE_LABELS[type] || type}:{" "}
                    <span className="tabular-nums text-gray-500">
                      {data.current} → <strong className="text-gray-900">{data.suggested}</strong>
                    </span>
                  </label>
                ))}
              </div>
              <Button
                size="sm"
                className="mt-3 h-8 text-xs"
                disabled={sources.applyingWeights || picked.size === 0}
                onClick={() => sources.applyWeights([...picked])}
              >
                Apply selected
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
