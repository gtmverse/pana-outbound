import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { HiOutlineCalendarDays } from "react-icons/hi2";
import { SectionLoader } from "@/components/ui/loader";
import apiClient from "@/lib/apiClient";
import { workspacePath } from "@/lib/workspacePath";
import { OverviewSection } from "@/components/leads/lead-overview-section";
import { cn } from "@/lib/utils";

interface HistoryEntry {
  lead_id: string;
  event?: {
    id?: string;
    name?: string;
    start_date?: string | null;
    end_date?: string | null;
  } | null;
  event_name?: string;
  event_date?: string | null;
  captured_at?: string;
  status?: string;
  is_current?: boolean;
}

function parseHistoryDate(raw?: string | null): Date | null {
  if (!raw) return null;
  const trimmed = String(raw).trim();
  const dateOnly = trimmed.slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateOnly)) {
    const date = new Date(`${dateOnly}T12:00:00`);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  const date = new Date(trimmed);
  return Number.isNaN(date.getTime()) ? null : date;
}

function formatEventDate(
  startDate?: string | null,
  endDate?: string | null,
  eventDate?: string | null,
): string {
  const start = parseHistoryDate(startDate || eventDate);
  if (!start) return "Date TBA";

  const end = parseHistoryDate(endDate);
  const format = (date: Date) =>
    date.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    });

  if (end && end.getTime() !== start.getTime()) {
    return `${format(start)} – ${format(end)}`;
  }

  return format(start);
}

function groupHistoryByEvent(entries: HistoryEntry[]): HistoryEntry[] {
  const byEvent = new Map<string, HistoryEntry>();
  for (const entry of entries) {
    const key =
      entry.event?.id ||
      entry.event_name?.trim() ||
      `lead-${entry.lead_id}`;
    const existing = byEvent.get(key);
    if (!existing) {
      byEvent.set(key, entry);
      continue;
    }
    const existingTime = new Date(
      existing.captured_at || existing.event_date || 0,
    ).getTime();
    const entryTime = new Date(
      entry.captured_at || entry.event_date || 0,
    ).getTime();
    if (entryTime > existingTime) {
      byEvent.set(key, entry);
    }
  }
  return Array.from(byEvent.values()).sort((a, b) => {
    const aTime = new Date(a.event_date || a.event?.start_date || a.captured_at || 0).getTime();
    const bTime = new Date(b.event_date || b.event?.start_date || b.captured_at || 0).getTime();
    return aTime - bTime;
  });
}

interface LeadOverviewHistoryProps {
  lead: { person?: string | null };
  workspaceId: string;
  leadId: string;
}

export default function LeadOverviewHistory({
  lead,
  workspaceId,
  leadId,
}: LeadOverviewHistoryProps) {
  const [entries, setEntries] = useState<HistoryEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const personId = lead?.person;

  useEffect(() => {
    if (!personId || !workspaceId) {
      setEntries([]);
      setLoading(false);
      return;
    }

    let cancelled = false;

    async function fetchHistory() {
      try {
        setLoading(true);
        const data = await apiClient.get(
          `/v1/${workspaceId}/leads/persons/${personId}/history/`,
          { params: { current_lead_id: leadId } },
        );
        const rows = Array.isArray(data) ? data : data?.results || [];
        if (!cancelled) setEntries(rows);
      } catch {
        if (!cancelled) setEntries([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void fetchHistory();
    return () => {
      cancelled = true;
    };
  }, [personId, workspaceId, leadId]);

  const timeline = useMemo(() => groupHistoryByEvent(entries), [entries]);

  // Event history only exists for people met at events; outbound prospects have none.
  if (!personId || (!loading && timeline.length === 0)) return null;

  return (
    <OverviewSection title="History" count={timeline.length}>
      {loading ? (
        <SectionLoader />
      ) : timeline.length === 0 ? (
        <p className="text-sm text-gray-500">No event history yet.</p>
      ) : (
        <ul className="space-y-0">
          {timeline.map((entry, index) => {
            const eventName =
              entry.event?.name?.trim() ||
              entry.event_name?.trim() ||
              "Untitled event";
            const dateLabel = formatEventDate(
              entry.event?.start_date,
              entry.event?.end_date,
              entry.event_date,
            );
            const eventHref = entry.event?.id
              ? workspacePath(workspaceId, `/${entry.event.id}`)
              : null;
            const isCurrent = entry.is_current || entry.lead_id === leadId;
            const isLast = index === timeline.length - 1;

            return (
              <li
                key={`${entry.lead_id}-${entry.event?.id || entry.event_name}`}
                className="relative flex gap-3 pb-4"
              >
                {!isLast ? (
                  <span
                    className="absolute left-[11px] top-6 h-[calc(100%-8px)] w-px bg-gray-200"
                    aria-hidden
                  />
                ) : null}
                <div
                  className={cn(
                    "relative z-[1] mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border",
                    isCurrent
                      ? "border-primary/30 bg-primary/10 text-primary"
                      : "border-gray-200 bg-white text-gray-400",
                  )}
                >
                  <HiOutlineCalendarDays className="h-3.5 w-3.5" aria-hidden />
                </div>
                <div className="min-w-0 flex-1 pt-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    {eventHref ? (
                      <Link
                        href={eventHref}
                        className="text-sm font-medium text-gray-900 hover:text-primary hover:underline"
                      >
                        {eventName}
                      </Link>
                    ) : (
                      <span className="text-sm font-medium text-gray-900">
                        {eventName}
                      </span>
                    )}
                    {isCurrent ? (
                      <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-primary">
                        Current
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-0.5 text-xs text-gray-500">{dateLabel}</p>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </OverviewSection>
  );
}
