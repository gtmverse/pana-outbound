// @ts-nocheck
import { useEffect, useMemo, useState } from "react";
import {
  ChevronDown,
  CalendarRange,
  CalendarDays,
  Users,
  User as UserIcon,
  Download,
  FileDown,
  Mail,
} from "lucide-react";
import toast from "react-hot-toast";
import useSWR from "swr";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import apiClient from "@/lib/apiClient";
import { UserAvatar } from "@/components/ui/user-avatar";
import { listEvents } from "@/lib/eventsService";
import { getPresetRange } from "@/lib/dashboardDateRange";
import { useInsightsFilters } from "@/contexts/InsightsFiltersContext";
import InsightsRangeCalendar from "@/components/insights/InsightsRangeCalendar";
import { openInsightsPdfReport } from "@/lib/insightsPrintReport";

function periodButtonLabel(datePreset, rangeStartStr, rangeEndStr) {
  if (datePreset === "last7") return "Last 7 days";
  if (datePreset === "last30") return "Last 30 days";
  if (datePreset === "quarter") return "This quarter";
  if (datePreset === "year") return "This year";
  if (!rangeStartStr || !rangeEndStr) return "Custom range";
  const s = new Date(`${rangeStartStr}T12:00:00`);
  const e = new Date(`${rangeEndStr}T12:00:00`);
  const opts = { month: "short", day: "numeric", year: "numeric" };
  return `${s.toLocaleDateString("en-US", opts)} – ${e.toLocaleDateString("en-US", opts)}`;
}

export default function InsightsHeader({
  workspaceId,
  isRefreshing = false,
  exportSnapshot = null,
}: {
  workspaceId?: string;
  isRefreshing?: boolean;
  exportSnapshot?: null | {
    summary?: unknown;
    series?: unknown;
    breakdowns?: unknown;
    eventsData?: unknown;
    membersData?: unknown;
    activityData?: unknown;
    performersData?: unknown;
    currency?: string;
    workspaceName?: string;
  };
}) {
  const {
    datePreset,
    setDatePreset,
    customRangeStart,
    customRangeEnd,
    setCustomRange,
    rangeStartStr,
    rangeEndStr,
    eventId,
    setEventId,
    teamId,
    setTeamId,
    memberId,
    setMemberId,
  } = useInsightsFilters();

  const [exporting, setExporting] = useState(false);
  const [customRangeOpen, setCustomRangeOpen] = useState(false);

  useEffect(() => {
    if (datePreset !== "custom") setCustomRangeOpen(false);
  }, [datePreset]);

  const { data: eventsPayload } = useSWR(
    workspaceId ? `insights-events-filter-${workspaceId}` : null,
    () => listEvents(workspaceId, { segment: "active" }),
    { revalidateOnFocus: false },
  );
  const { data: teamsPayload } = useSWR(
    workspaceId ? `insights-teams-filter-${workspaceId}` : null,
    () => apiClient.listTeams(workspaceId),
    { revalidateOnFocus: false },
  );
  const { data: membersPayload } = useSWR(
    workspaceId ? `insights-members-filter-${workspaceId}` : null,
    () => apiClient.getWorkspaceMembers(workspaceId),
    { revalidateOnFocus: false },
  );

  const events = useMemo(() => {
    const list = Array.isArray(eventsPayload)
      ? eventsPayload
      : eventsPayload?.results || [];
    return [...list].sort((a, b) => {
      const da = a.start_date || "";
      const db = b.start_date || "";
      if (da !== db) return String(db).localeCompare(String(da));
      return String(a.name || "").localeCompare(String(b.name || ""));
    });
  }, [eventsPayload]);

  const teams = useMemo(() => {
    const list = Array.isArray(teamsPayload)
      ? teamsPayload
      : teamsPayload?.results || [];
    return [...list].sort((a, b) =>
      String(a.name || "").localeCompare(String(b.name || "")),
    );
  }, [teamsPayload]);

  const members = useMemo(() => {
    const list = Array.isArray(membersPayload)
      ? membersPayload
      : membersPayload?.results || [];
    return list
      .filter((m) => m && m.is_active !== false && !m.is_pending && m.user)
      .map((m) => ({
        user_id: String(m.user),
        name: m.user_name || m.user_email || "Member",
        email: m.user_email || "",
        avatar_url: m.user_avatar_url || null,
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [membersPayload]);

  const selectedEventLabel = useMemo(() => {
    if (eventId === "all") return "All events";
    return (
      events.find((ev) => String(ev.id) === String(eventId))?.name || "Event"
    );
  }, [eventId, events]);

  const selectedTeamLabel = useMemo(() => {
    if (teamId === "all") return "All teams";
    return (
      teams.find((t) => String(t.team_id || t.id) === String(teamId))?.name ||
      "Team"
    );
  }, [teamId, teams]);

  const selectedMemberLabel = useMemo(() => {
    if (memberId === "all") return "All members";
    return members.find((m) => m.user_id === memberId)?.name || "Member";
  }, [memberId, members]);

  const selectedMemberRow = useMemo(() => {
    if (memberId === "all") return null;
    return members.find((m) => m.user_id === memberId) || null;
  }, [memberId, members]);

  const pickCustomPreset = () => {
    const r = getPresetRange("last30");
    setCustomRange(r.startStr, r.endStr);
    setDatePreset("custom");
  };

  const handleExportCsv = async () => {
    if (!workspaceId || exporting) return;
    setExporting(true);
    try {
      await apiClient.postInsightsExport(workspaceId, {
        start: rangeStartStr,
        end: rangeEndStr,
        eventId,
        teamId,
        memberId,
      });
      toast.success("CSV export queued — it will be emailed to you.");
    } catch (err: any) {
      toast.error(err?.message || "Could not queue export.");
    } finally {
      setExporting(false);
    }
  };

  const handleExportPdf = () => {
    if (!exportSnapshot?.summary) {
      toast.error("Wait for metrics to load before exporting PDF.");
      return;
    }
    const ok = openInsightsPdfReport({
      workspaceName: exportSnapshot.workspaceName || "Workspace",
      generatedAt: new Date(),
      periodLabel: periodButtonLabel(datePreset, rangeStartStr, rangeEndStr),
      filters: {
        event: selectedEventLabel,
        team: selectedTeamLabel,
        member: selectedMemberLabel,
      },
      currency: exportSnapshot.currency || "USD",
      summary: exportSnapshot.summary,
      series: exportSnapshot.series,
      breakdowns: exportSnapshot.breakdowns,
      eventsData: exportSnapshot.eventsData,
      membersData: exportSnapshot.membersData,
      activityData: exportSnapshot.activityData,
      performersData: exportSnapshot.performersData,
    });
    if (!ok) {
      toast.error("Allow pop-ups for this site to open the PDF print view.");
      return;
    }
    toast.success("In the print dialog, choose Save as PDF.");
  };

  return (
    <div
      className={`relative flex w-full flex-col gap-3 sm:flex-row sm:items-center sm:justify-end sm:gap-4 ${
        isRefreshing ? "pt-1" : ""
      }`}
    >
      {isRefreshing ? (
        <div
          className="pointer-events-none absolute left-0 right-0 top-0 z-10 h-0.5 overflow-hidden rounded-full bg-gray-200/90"
          role="status"
          aria-label="Updating insights"
        >
          <div className="dashboard-refresh-indeterminate h-full w-1/3 rounded-full bg-primary" />
        </div>
      ) : null}

      <div className="flex w-full min-w-0 shrink-0 flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center sm:justify-end">
        <div className="flex min-w-0 max-w-full flex-wrap items-center justify-end gap-2 overflow-x-auto pb-0.5 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="outline"
                className="border-[#e5e7eb] min-w-[172px] justify-between font-medium text-[#1a1a1a]"
              >
                <span className="inline-flex items-center gap-1.5 truncate">
                  <CalendarRange className="w-3.5 h-3.5 text-gray-500 shrink-0" />
                  {periodButtonLabel(datePreset, rangeStartStr, rangeEndStr)}
                </span>
                <ChevronDown className="w-4 h-4 ml-2 text-gray-600 shrink-0" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              {[
                { id: "last7", label: "Last 7 days" },
                { id: "last30", label: "Last 30 days" },
                { id: "quarter", label: "This quarter" },
                { id: "year", label: "This year" },
              ].map((p) => (
                <DropdownMenuItem
                  key={p.id}
                  className="cursor-pointer"
                  onSelect={() => setDatePreset(p.id)}
                >
                  {p.label}
                </DropdownMenuItem>
              ))}
              <DropdownMenuSeparator />
              <DropdownMenuItem
                className="cursor-pointer"
                onSelect={pickCustomPreset}
              >
                Custom range…
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          {datePreset === "custom" ? (
            <Popover open={customRangeOpen} onOpenChange={setCustomRangeOpen}>
              <PopoverTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  className="h-9 w-9 shrink-0 border-[#e5e7eb] text-[#1a1a1a]"
                  title="Pick dates in calendar"
                  aria-label="Open calendar to pick custom date range"
                >
                  <CalendarDays className="h-4 w-4 text-gray-600" />
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-auto border-[#e5e7eb] p-3" align="end">
                <InsightsRangeCalendar
                  startStr={customRangeStart}
                  endStr={customRangeEnd}
                  onRangeComplete={(s, e) => {
                    setCustomRange(s, e);
                    setCustomRangeOpen(false);
                  }}
                />
              </PopoverContent>
            </Popover>
          ) : null}

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="outline"
                className="border-[#e5e7eb] min-w-[160px] max-w-[220px] justify-between font-medium text-[#1a1a1a]"
              >
                <span className="truncate">{selectedEventLabel}</span>
                <ChevronDown className="w-4 h-4 ml-2 text-gray-600 shrink-0" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="end"
              className="w-64 max-h-72 overflow-y-auto"
            >
              <DropdownMenuItem
                className="cursor-pointer"
                onSelect={() => setEventId("all")}
              >
                All events
              </DropdownMenuItem>
              {events.length > 0 ? <DropdownMenuSeparator /> : null}
              {events.map((ev) => (
                <DropdownMenuItem
                  key={String(ev.id)}
                  className="cursor-pointer"
                  onSelect={() => setEventId(String(ev.id))}
                >
                  <span className="truncate">
                    {ev.name || "Untitled event"}
                  </span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="outline"
                className="border-[#e5e7eb] min-w-[150px] max-w-[200px] justify-between font-medium text-[#1a1a1a]"
              >
                <span className="inline-flex items-center gap-1.5 truncate">
                  <Users className="w-3.5 h-3.5 text-gray-500 shrink-0" />
                  {selectedTeamLabel}
                </span>
                <ChevronDown className="w-4 h-4 ml-2 text-gray-600 shrink-0" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="end"
              className="w-64 max-h-72 overflow-y-auto"
            >
              <DropdownMenuItem
                className="cursor-pointer"
                onSelect={() => setTeamId("all")}
              >
                All teams
              </DropdownMenuItem>
              {teams.length > 0 ? <DropdownMenuSeparator /> : null}
              {teams.map((t) => {
                const id = String(t.team_id || t.id);
                return (
                  <DropdownMenuItem
                    key={id}
                    className="cursor-pointer"
                    onSelect={() => setTeamId(id)}
                  >
                    <span className="truncate">{t.name || "Team"}</span>
                  </DropdownMenuItem>
                );
              })}
            </DropdownMenuContent>
          </DropdownMenu>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="outline"
                className="border-[#e5e7eb] min-w-[160px] max-w-[220px] justify-between font-medium text-[#1a1a1a]"
              >
                <span className="inline-flex items-center gap-1.5 truncate min-w-0">
                  {selectedMemberRow ? (
                    <UserAvatar
                      name={selectedMemberRow.name}
                      email={selectedMemberRow.email}
                      src={selectedMemberRow.avatar_url}
                      toneSeed={selectedMemberRow.email || selectedMemberRow.name}
                      size="sm"
                      className="shrink-0"
                    />
                  ) : (
                    <UserIcon className="w-3.5 h-3.5 text-gray-500 shrink-0" />
                  )}
                  <span className="truncate">{selectedMemberLabel}</span>
                </span>
                <ChevronDown className="w-4 h-4 ml-2 text-gray-600 shrink-0" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="end"
              className="w-64 max-h-72 overflow-y-auto"
            >
              <DropdownMenuItem
                className="cursor-pointer"
                onSelect={() => setMemberId("all")}
              >
                All members
              </DropdownMenuItem>
              {members.length > 0 ? <DropdownMenuSeparator /> : null}
              {members.map((m) => (
                <DropdownMenuItem
                  key={m.user_id}
                  className="cursor-pointer gap-2"
                  onSelect={() => setMemberId(m.user_id)}
                >
                  <UserAvatar
                    name={m.name}
                    email={m.email}
                    src={m.avatar_url}
                    toneSeed={m.email || m.name}
                    size="sm"
                    className="shrink-0"
                  />
                  <span className="truncate">{m.name}</span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                disabled={!workspaceId}
                className="inline-flex items-center gap-2"
              >
                <Download className="w-4 h-4" />
                Export
                <ChevronDown className="h-4 w-4 opacity-70" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuItem
                className="cursor-pointer gap-2"
                disabled={exporting || !workspaceId}
                onSelect={() => {
                  void handleExportCsv();
                }}
              >
                <Mail className="h-4 w-4 text-gray-500" />
                <span>Email CSV</span>
              </DropdownMenuItem>
              <DropdownMenuItem
                className="cursor-pointer gap-2"
                disabled={!workspaceId || !exportSnapshot?.summary}
                onSelect={() => handleExportPdf()}
              >
                <FileDown className="h-4 w-4 text-gray-500" />
                <span>Save as PDF…</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    </div>
  );
}
