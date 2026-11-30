import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import useSWR from "swr";
import toast from "react-hot-toast";
import {
  ArrowDownUp,
  Check,
  Clock,
  Download,
  Hourglass,
  Link2,
  Loader2,
  MoreHorizontal,
  Printer,
  RefreshCw,
  ScanLine,
  Search,
  Settings2,
  Undo2,
  UserCheck,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  DEFAULT_PAGE_SIZE,
  PAGE_SIZE_OPTIONS,
  TableListPagination,
} from "@/components/ui/table-list-pagination";
import { EventTabEmptyState } from "@/components/events/event-tab-ui";
import EventCheckInAnalytics from "@/components/events/hosting/event-check-in-analytics";
import { DoorStaffLinkDialog, ScanCheckInDialog } from "@/components/events/hosting/event-check-in-tools";
import {
  AddParticipantDialog,
  ParticipantSheet,
  RowActions,
  StatusPill,
} from "@/components/events/hosting/event-attendees";
import {
  BadgePrintMenu,
  FilterCard,
  FilterChip,
  ViewSwitch,
  arrivalTime,
  initials,
  tintFor,
  useBadgePrinting,
  type GuestView,
} from "@/components/events/hosting/event-check-in";
import { cn } from "@/lib/utils";
import { workspacePath } from "@/lib/workspacePath";
import {
  ROLE_OPTIONS,
  STATUS_OPTIONS,
  addParticipant,
  bulkParticipants,
  checkInParticipant,
  downloadParticipantsCsv,
  getCheckInAnalytics,
  getHostingStats,
  listParticipants,
  roleLabel,
  statusLabel,
  updateParticipant,
  type BulkAction,
  type Participant,
  type ParticipantRole,
  type ParticipantStatus,
} from "@/lib/eventHosting";

const LIVE_REFRESH_MS = 15000;

/** "expected" is registered + checked in: everyone who should turn up. */
type StatusFilter = "all" | "expected" | ParticipantStatus;
type Sort = "first_name" | "-checked_in_at" | "-created_at";

const SORTS: { value: Sort; label: string }[] = [
  { value: "first_name", label: "Name A–Z" },
  { value: "-checked_in_at", label: "Latest arrivals" },
  { value: "-created_at", label: "Newest registrations" },
];

function statusParam(filter: StatusFilter): string | undefined {
  if (filter === "all") return undefined;
  if (filter === "expected") return "registered,checked_in";
  return filter;
}

function badgeFilename(eventName?: string, suffix = "badges"): string {
  const slug = (eventName || "event")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return `${slug || "event"}-${suffix}.pdf`;
}

function filterLabel(filter: StatusFilter): string {
  if (filter === "expected") return "Expected";
  if (filter === "registered") return "Not arrived yet";
  return statusLabel(filter);
}

/**
 * Attendees: everyone registered for an event the workspace hosts, in one list.
 * Registration (approve, waitlist, roles, invitations) and the door
 * (check-in, scanning, badges, live arrivals) work on the same rows.
 */
export default function EventAttendeeList({
  event,
  workspaceId,
  canEdit,
  onOpenRegistrationSettings,
}: {
  event: { id: string; name?: string } & Record<string, any>;
  workspaceId: string;
  canEdit: boolean;
  onOpenRegistrationSettings?: () => void;
}) {
  const printing = useBadgePrinting(event, workspaceId);
  const [view, setView] = useState<GuestView>("guests");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [role, setRole] = useState("all");
  const [sort, setSort] = useState<Sort>("first_name");
  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [rowBusy, setRowBusy] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [scanOpen, setScanOpen] = useState(false);
  const [staffLinkOpen, setStaffLinkOpen] = useState(false);
  const [detail, setDetail] = useState<Participant | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(search.trim()), 250);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    setPage(1);
    setSelected(new Set());
  }, [status, role, sort, debounced]);

  // "/" jumps to search, like most list tools.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (e.key !== "/" || view !== "guests") return;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) return;
      e.preventDefault();
      searchRef.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [view]);

  const params = useMemo(
    () => ({
      q: debounced || undefined,
      status: statusParam(status),
      role: role === "all" ? undefined : role,
      page,
      page_size: pageSize,
      ordering: sort,
    }),
    [debounced, status, role, page, pageSize, sort],
  );

  const listSWR = useSWR(
    view === "guests" ? ["event-attendee-list", event.id, params] : null,
    () => listParticipants(workspaceId, event.id, params),
    { refreshInterval: LIVE_REFRESH_MS, keepPreviousData: true },
  );
  const statsSWR = useSWR(["event-hosting-stats", event.id], () => getHostingStats(workspaceId, event.id), {
    refreshInterval: LIVE_REFRESH_MS,
  });
  const analyticsSWR = useSWR(
    ["event-checkin-analytics", event.id],
    () => getCheckInAnalytics(workspaceId, event.id),
    { refreshInterval: LIVE_REFRESH_MS, revalidateOnFocus: true },
  );

  const rows = listSWR.data?.results ?? [];
  const total = listSWR.data?.count ?? 0;
  const stats = statsSWR.data;
  const analytics = analyticsSWR.data;
  const summary = analytics?.summary;
  const refreshing = listSWR.isValidating || statsSWR.isValidating || analyticsSWR.isValidating;
  const roleCounts = useMemo(
    () => Object.fromEntries((analytics?.by_role ?? []).map((r) => [r.key, r.expected])),
    [analytics],
  );
  const hasFilters = status !== "all" || role !== "all" || Boolean(debounced);

  const refresh = useCallback(async () => {
    await Promise.all([listSWR.mutate(), statsSWR.mutate(), analyticsSWR.mutate()]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listSWR.mutate, statsSWR.mutate, analyticsSWR.mutate]);

  const clearFilters = () => {
    setStatus("all");
    setRole("all");
    setSearch("");
  };

  /** Summary cards double as filters; clicking the active one clears it. */
  const toggleStatus = (next: StatusFilter) => setStatus((cur) => (cur === next ? "all" : next));

  const leadHref = (p: Participant) =>
    p.lead_id ? workspacePath(workspaceId, `/leads/${p.lead_id}`) : null;

  // ── Actions ──────────────────────────────────────────────────────────

  const runBulk = async (
    ids: string[],
    action: BulkAction,
    extra: { role?: ParticipantRole; status?: ParticipantStatus } = {},
  ) => {
    if (!ids.length) return;
    setBusy(true);
    try {
      const res = await bulkParticipants(workspaceId, event.id, ids, action, extra);
      if (res.skipped.length) toast.error(`${res.skipped.length} skipped: ${res.skipped[0].reason}`);
      if (res.updated) {
        const noun = res.updated === 1 ? "" : "s";
        toast.success(
          action === "send_invite"
            ? `${res.updated} invitation${noun} sent`
            : action === "check_in"
              ? `${res.updated} attendee${noun} checked in`
              : `${res.updated} updated`,
        );
      }
      setSelected(new Set());
      await refresh();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Could not update attendees");
    } finally {
      setBusy(false);
    }
  };

  const checkIn = async (p: Participant) => {
    setRowBusy(p.id);
    try {
      const res = await checkInParticipant(workspaceId, event.id, { participant_id: p.id });
      if (res.result === "checked_in") {
        toast.success(`${p.display_name} checked in`);
        if (printing.autoPrint) void printing.print([p]);
      } else if (res.result === "already_checked_in") toast(`${p.display_name} was already checked in`);
      else toast.error(res.detail || "Can't check this person in.");
      await refresh();
    } catch (err: unknown) {
      toast.error((err as Error)?.message || "Check-in failed.");
    } finally {
      setRowBusy(null);
    }
  };

  const undoCheckIn = async (p: Participant) => {
    setRowBusy(p.id);
    try {
      await bulkParticipants(workspaceId, event.id, [p.id], "undo_check_in");
      toast.success(`Check-in undone for ${p.display_name}`);
      await refresh();
    } catch (err: unknown) {
      toast.error((err as Error)?.message || "Couldn't undo.");
    } finally {
      setRowBusy(null);
    }
  };

  const approve = async (p: Participant) => {
    setRowBusy(p.id);
    try {
      await runBulk([p.id], "approve");
    } finally {
      setRowBusy(null);
    }
  };

  /** Everyone who has a badge: registered or already checked in, across every page. */
  const downloadAllBadges = async () => {
    try {
      const everyone: Participant[] = [];
      for (let p = 1; p <= 100; p++) {
        const res = await listParticipants(workspaceId, event.id, {
          status: "registered,checked_in",
          ordering: "first_name",
          page: p,
          page_size: 200,
        });
        everyone.push(...res.results);
        if (!res.next || !res.results.length) break;
      }
      await printing.download(everyone, badgeFilename(event.name));
    } catch (err: unknown) {
      toast.error((err as Error)?.message || "Couldn't load attendees for badges.");
    }
  };

  const exportCsv = async () => {
    try {
      await downloadParticipantsCsv(workspaceId, event.id, {
        q: params.q,
        role: params.role,
        status: params.status,
      });
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Export failed");
    }
  };

  // Keep the open sheet in sync with live refreshes.
  useEffect(() => {
    if (!detail) return;
    const fresh = rows.find((r) => r.id === detail.id);
    if (fresh && fresh !== detail) setDetail(fresh);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows]);

  // ── Selection ────────────────────────────────────────────────────────

  const allSelected = rows.length > 0 && rows.every((r) => selected.has(r.id));
  const toggleAll = () =>
    setSelected((prev) => {
      const next = new Set(prev);
      rows.forEach((r) => (allSelected ? next.delete(r.id) : next.add(r.id)));
      return next;
    });
  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  const selectedRows = rows.filter((r) => selected.has(r.id));
  // Only confirmed attendees get a badge (same rule as the badge QR in the detail sheet).
  const hasBadge = (r: Participant) => r.status === "registered" || r.status === "checked_in";
  const badgeRows = rows.filter(hasBadge);
  const selectedBadgeRows = selectedRows.filter(hasBadge);
  const selectedIds = [...selected];
  const canCheckInSelected = selectedRows.some((r) => r.status === "registered");
  const canApproveSelected = selectedRows.some((r) =>
    ["pending", "declined", "invited", "waitlisted"].includes(r.status),
  );

  const capacitySub =
    stats?.capacity != null
      ? `${stats.seats_taken} of ${stats.capacity} seats · ${stats.seats_left} left`
      : "No capacity limit";

  return (
    <div className="space-y-5">
      <ScanCheckInDialog
        open={scanOpen}
        onOpenChange={setScanOpen}
        workspaceId={workspaceId}
        eventId={event.id}
        onCheckedIn={(who) => {
          void refresh();
          if (printing.autoPrint && who) void printing.print([who]);
        }}
      />
      <DoorStaffLinkDialog
        open={staffLinkOpen}
        onOpenChange={setStaffLinkOpen}
        workspaceId={workspaceId}
        eventId={event.id}
      />

      {/* Header: view switch on the left; door and list actions on the right */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <ViewSwitch value={view} onChange={setView} guestCount={stats?.total} />
          <span
            className="hidden items-center gap-1.5 text-[11px] font-medium text-emerald-700 sm:inline-flex"
            title="Updates every 15 seconds"
          >
            <span className="relative flex h-2 w-2">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
            </span>
            Live
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 text-gray-500"
            onClick={() => void refresh()}
            aria-label="Refresh attendees"
            title="Refresh now"
          >
            <RefreshCw className={cn("h-3.5 w-3.5", refreshing && "animate-spin")} />
          </Button>
          <BadgePrintMenu
            printing={printing}
            pageCount={view === "guests" ? badgeRows.length : 0}
            onPrintPage={() => void printing.print(badgeRows)}
            designHref={workspacePath(workspaceId, `/${event.id}?tab=landing&hub=badge&edit=1`)}
            downloadCount={summary?.expected}
            onDownloadAll={() => void downloadAllBadges()}
          />
          <Button
            variant="outline"
            size="sm"
            className="h-8 gap-1.5 text-xs"
            onClick={() => setStaffLinkOpen(true)}
            title="A private link door staff open on their own phones"
          >
            <Link2 className="h-3.5 w-3.5" /> Door-staff link
          </Button>
          <Button variant="outline" size="sm" className="h-8 gap-1.5 text-xs" onClick={() => setScanOpen(true)}>
            <ScanLine className="h-3.5 w-3.5" /> Scan to check in
          </Button>
          {canEdit ? (
            <Button size="sm" className="h-8 gap-1.5 text-xs" onClick={() => setAddOpen(true)}>
              <UserPlus className="h-3.5 w-3.5" /> Add attendee
            </Button>
          ) : null}
          <DropdownMenu modal={false}>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="icon" className="h-8 w-8" aria-label="More attendee actions">
                <MoreHorizontal className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-[13rem]">
              <DropdownMenuItem onClick={() => void exportCsv()} disabled={!total} className="gap-2">
                <Download className="h-4 w-4 text-gray-500" /> Export CSV
              </DropdownMenuItem>
              {onOpenRegistrationSettings ? (
                <DropdownMenuItem onClick={onOpenRegistrationSettings} className="gap-2">
                  <Settings2 className="h-4 w-4 text-gray-500" /> Registration settings
                </DropdownMenuItem>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {view === "analytics" ? (
        analyticsSWR.error && !analytics ? (
          <EventTabEmptyState
            title="Couldn't load door analytics"
            description="Check your connection and try again."
            action={
              <Button size="sm" variant="outline" onClick={() => void refresh()}>
                Try again
              </Button>
            }
          />
        ) : !analytics ? (
          <div className="h-64 animate-pulse rounded-2xl bg-gray-100 dark:bg-muted" />
        ) : analytics.summary.expected === 0 && analytics.scans.total === 0 ? (
          <EventTabEmptyState
            title="No one is expected yet"
            description="Once people register, this tracks who arrives, when, and how the door is running."
          />
        ) : (
          <EventCheckInAnalytics
            data={analytics}
            onShowGuests={(opts) => {
              setStatus(opts.status ?? "expected");
              setRole(opts.role || "all");
              setSearch("");
              setView("guests");
            }}
          />
        )
      ) : (
        <>
          {/* Funnel: registration → arrival, plus the queues that need a decision */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <FilterCard
              active={status === "expected"}
              onClick={() => toggleStatus("expected")}
              label="Expected"
              value={summary?.expected ?? "—"}
              hint={capacitySub}
              icon={Users}
              tone="neutral"
            />
            <FilterCard
              active={status === "checked_in"}
              onClick={() => toggleStatus("checked_in")}
              label="Checked in"
              value={summary?.checked_in ?? "—"}
              hint={summary ? `${summary.checkin_rate}% have arrived` : "Arrivals so far"}
              icon={UserCheck}
              tone="emerald"
              progress={summary?.checkin_rate ?? 0}
            />
            <FilterCard
              active={status === "registered"}
              onClick={() => toggleStatus("registered")}
              label="Not arrived yet"
              value={summary?.not_arrived ?? "—"}
              hint={
                summary && summary.not_arrived === 0 && summary.expected > 0
                  ? "Everyone is here"
                  : "Still on their way"
              }
              icon={Clock}
              tone="neutral"
            />
            <FilterCard
              active={status === "pending"}
              onClick={() => toggleStatus("pending")}
              label="Needs approval"
              value={stats?.pending ?? "—"}
              hint={stats?.pending ? "Approve or decline" : "Nothing waiting"}
              icon={Hourglass}
              tone="amber"
            />
            <FilterCard
              active={status === "waitlisted"}
              onClick={() => toggleStatus("waitlisted")}
              label="Waitlist"
              value={stats?.waitlisted ?? "—"}
              hint="Promoted when a seat frees up"
              icon={Clock}
              tone="violet"
            />
          </div>

          <div className="overflow-hidden rounded-2xl border border-gray-200/90 bg-white shadow-[0_1px_2px_rgba(15,23,42,.04)] dark:border-border dark:bg-card">
            {/* Toolbar */}
            <div className="flex flex-wrap items-center gap-2 border-b border-gray-100 p-3 dark:border-border">
              <div className="relative min-w-[240px] flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" aria-hidden />
                <input
                  ref={searchRef}
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search name, email, company or ticket code"
                  aria-label="Search attendees"
                  className="h-9 w-full rounded-lg border border-gray-200 bg-gray-50/60 pl-9 pr-14 text-xs text-gray-900 outline-none transition placeholder:text-gray-400 focus:border-gray-300 focus:bg-white focus:ring-4 focus:ring-gray-100 dark:border-border dark:bg-muted/30 dark:text-gray-100 dark:focus:ring-muted"
                />
                {search ? (
                  <button
                    type="button"
                    onClick={() => setSearch("")}
                    className="absolute right-2 top-1/2 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-full bg-gray-200 text-gray-600 hover:bg-gray-300 dark:bg-muted dark:text-gray-300"
                    aria-label="Clear search"
                  >
                    <X className="h-3 w-3" />
                  </button>
                ) : (
                  <kbd className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 rounded border border-gray-200 bg-white px-1.5 font-mono text-[10px] text-gray-400 dark:border-border dark:bg-card">
                    /
                  </kbd>
                )}
              </div>

              <Select value={status} onValueChange={(v) => setStatus(v as StatusFilter)}>
                <SelectTrigger className="h-9 w-[170px] rounded-lg bg-white text-xs dark:bg-card" aria-label="Filter by status">
                  <SelectValue placeholder="All statuses" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All statuses</SelectItem>
                  <SelectItem value="expected">Expected (not cancelled)</SelectItem>
                  <SelectSeparator />
                  {STATUS_OPTIONS.map((s) => (
                    <SelectItem key={s.value} value={s.value}>
                      {s.value === "registered" ? "Registered · not arrived" : s.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select value={role} onValueChange={setRole}>
                <SelectTrigger className="h-9 w-[150px] rounded-lg bg-white text-xs dark:bg-card" aria-label="Filter by role">
                  <SelectValue placeholder="All roles" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All roles</SelectItem>
                  {ROLE_OPTIONS.map((r) => (
                    <SelectItem key={r.value} value={r.value}>
                      <span className="flex w-full items-center justify-between gap-6">
                        {r.label}
                        {roleCounts[r.value] ? (
                          <span className="text-[10px] tabular-nums text-gray-400">{roleCounts[r.value]}</span>
                        ) : null}
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select value={sort} onValueChange={(v) => setSort(v as Sort)}>
                <SelectTrigger className="h-9 w-[180px] rounded-lg bg-white text-xs dark:bg-card" aria-label="Sort attendees">
                  <span className="flex items-center gap-1.5">
                    <ArrowDownUp className="h-3.5 w-3.5 text-gray-400" aria-hidden />
                    <SelectValue />
                  </span>
                </SelectTrigger>
                <SelectContent>
                  {SORTS.map((s) => (
                    <SelectItem key={s.value} value={s.value}>
                      {s.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <span className="ml-auto pl-2 text-[11px] tabular-nums text-gray-400">
                {listSWR.data ? `${total} ${total === 1 ? "attendee" : "attendees"}` : ""}
              </span>
            </div>

            {/* Bulk actions replace the filter chips while rows are selected */}
            {canEdit && selected.size > 0 ? (
              <div className="flex flex-wrap items-center gap-2 border-b border-primary/20 bg-primary/5 px-3 py-2 text-xs">
                <span className="font-semibold text-gray-900">{selected.size} selected</span>
                <div className="flex-1" />
                {canCheckInSelected ? (
                  <Button size="sm" className="h-8 gap-1 text-xs" disabled={busy} onClick={() => runBulk(selectedIds, "check_in")}>
                    <Check className="h-3.5 w-3.5" /> Check in
                  </Button>
                ) : null}
                {canApproveSelected ? (
                  <>
                    <Button size="sm" variant="outline" className="h-8 gap-1 text-xs" disabled={busy} onClick={() => runBulk(selectedIds, "approve")}>
                      <Check className="h-3.5 w-3.5" /> Approve
                    </Button>
                    <Button size="sm" variant="outline" className="h-8 gap-1 text-xs" disabled={busy} onClick={() => runBulk(selectedIds, "decline")}>
                      <X className="h-3.5 w-3.5" /> Decline
                    </Button>
                  </>
                ) : null}
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button size="sm" variant="outline" className="h-8 text-xs" disabled={busy}>
                      Set role
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    {ROLE_OPTIONS.map((r) => (
                      <DropdownMenuItem key={r.value} onClick={() => runBulk(selectedIds, "set_role", { role: r.value })}>
                        {r.label}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
                {selectedBadgeRows.length ? (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button size="sm" variant="outline" className="h-8 gap-1 text-xs" disabled={Boolean(printing.downloading)}>
                        <Printer className="h-3.5 w-3.5" /> Badges ({selectedBadgeRows.length})
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem className="gap-2" onClick={() => void printing.print(selectedBadgeRows)}>
                        <Printer className="h-4 w-4 text-gray-500" /> Print
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        className="gap-2"
                        onClick={() =>
                          void printing.download(selectedBadgeRows, badgeFilename(event.name, "selected-badges"))
                        }
                      >
                        <Download className="h-4 w-4 text-gray-500" /> Download PDF
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                ) : null}
                <Button size="sm" variant="ghost" className="h-8 text-xs" onClick={() => setSelected(new Set())}>
                  Clear
                </Button>
              </div>
            ) : hasFilters ? (
              <div className="flex flex-wrap items-center gap-1.5 border-b border-gray-100 bg-gray-50/50 px-3 py-2 dark:border-border dark:bg-muted/20">
                <span className="mr-1 text-[11px] font-medium text-gray-500">Filtered by</span>
                {status !== "all" ? <FilterChip label={filterLabel(status)} onRemove={() => setStatus("all")} /> : null}
                {role !== "all" ? <FilterChip label={`Role: ${roleLabel(role)}`} onRemove={() => setRole("all")} /> : null}
                {debounced ? <FilterChip label={`“${debounced}”`} onRemove={() => setSearch("")} /> : null}
                <button
                  type="button"
                  onClick={clearFilters}
                  className="ml-1 text-[11px] font-semibold text-gray-500 underline-offset-2 hover:text-gray-900 hover:underline dark:hover:text-gray-100"
                >
                  Clear all
                </button>
              </div>
            ) : null}

            {/* Table */}
            {!listSWR.data && !listSWR.error ? (
              <div className="space-y-3 p-4">
                {Array.from({ length: 5 }).map((_, i) => (
                  <div key={i} className="flex animate-pulse items-center gap-3">
                    <div className="h-9 w-9 rounded-full bg-gray-100 dark:bg-muted" />
                    <div className="space-y-1.5">
                      <div className="h-3 w-32 rounded bg-gray-100 dark:bg-muted" />
                      <div className="h-2.5 w-48 rounded bg-gray-100 dark:bg-muted" />
                    </div>
                  </div>
                ))}
              </div>
            ) : rows.length === 0 ? (
              <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
                <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-2xl bg-gray-100 text-gray-500 dark:bg-muted">
                  {hasFilters ? <Search className="h-5 w-5" /> : <Users className="h-5 w-5" />}
                </div>
                <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">
                  {debounced || role !== "all"
                    ? "No attendees match these filters"
                    : status === "checked_in"
                      ? "Nobody has checked in yet"
                      : status === "registered"
                        ? "Everyone has arrived"
                        : status !== "all"
                          ? `No ${filterLabel(status).toLowerCase()} attendees`
                          : "No attendees yet"}
                </p>
                <p className="mt-1 max-w-sm text-xs text-gray-500 dark:text-gray-400">
                  {hasFilters
                    ? "Try a different search or clear the filters."
                    : "People who register through the event page appear here. You can also add people yourself."}
                </p>
                <div className="mt-4 flex gap-2">
                  {hasFilters ? (
                    <Button size="sm" variant="outline" onClick={clearFilters}>
                      Clear filters
                    </Button>
                  ) : canEdit ? (
                    <Button size="sm" onClick={() => setAddOpen(true)}>
                      <UserPlus className="mr-1.5 h-3.5 w-3.5" /> Add attendee
                    </Button>
                  ) : null}
                </div>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-gray-100 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-gray-400 dark:border-border">
                      {canEdit ? (
                        <th className="w-10 py-2.5 pl-4 pr-1">
                          <Checkbox checked={allSelected} onCheckedChange={toggleAll} aria-label="Select all attendees" />
                        </th>
                      ) : null}
                      <th className={cn("py-2.5 pr-3 font-semibold", canEdit ? "pl-2" : "pl-4")}>Attendee</th>
                      <th className="px-3 py-2.5 font-semibold">Role</th>
                      <th className="px-3 py-2.5 font-semibold">Status</th>
                      <th className="px-3 py-2.5 font-semibold">Ticket</th>
                      <th className="px-3 py-2.5 font-semibold">Arrived</th>
                      <th className="py-2.5 pl-2 pr-4 text-right font-semibold">
                        <span className="sr-only">Actions</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 dark:divide-border">
                    {rows.map((p) => {
                      const checked = p.status === "checked_in";
                      const arrived = arrivalTime(p.checked_in_at);
                      const isBusy = rowBusy === p.id;
                      return (
                        <tr
                          key={p.id}
                          onClick={() => setDetail(p)}
                          className={cn(
                            "group cursor-pointer transition-colors hover:bg-gray-50/80 dark:hover:bg-muted/30",
                            selected.has(p.id) && "bg-primary/5",
                          )}
                        >
                          {canEdit ? (
                            <td className="py-3 pl-4 pr-1" onClick={(e) => e.stopPropagation()}>
                              <Checkbox
                                checked={selected.has(p.id)}
                                onCheckedChange={() => toggle(p.id)}
                                aria-label={`Select ${p.display_name}`}
                              />
                            </td>
                          ) : null}
                          <td className={cn("py-3 pr-3", canEdit ? "pl-2" : "pl-4")}>
                            <div className="flex items-center gap-3">
                              <div className="relative shrink-0">
                                <span
                                  className={cn(
                                    "flex h-9 w-9 items-center justify-center rounded-full text-xs font-bold",
                                    tintFor(p.display_name),
                                  )}
                                >
                                  {initials(p.display_name)}
                                </span>
                                {checked ? (
                                  <span className="absolute -bottom-0.5 -right-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-emerald-500 ring-2 ring-white dark:ring-card">
                                    <Check className="h-2.5 w-2.5 text-white" strokeWidth={3} aria-hidden />
                                  </span>
                                ) : null}
                              </div>
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <p className="truncate text-sm font-semibold text-gray-900 dark:text-gray-100">
                                    {p.display_name}
                                  </p>
                                  {p.lead_id ? (
                                    <a
                                      href={leadHref(p)!}
                                      onClick={(e) => e.stopPropagation()}
                                      className="rounded-full bg-emerald-50 px-1.5 py-px text-[10px] font-semibold text-emerald-700 hover:bg-emerald-100"
                                      title="Open the CRM lead for this attendee"
                                    >
                                      Lead
                                    </a>
                                  ) : null}
                                </div>
                                <p className="max-w-[320px] truncate text-xs text-gray-500 dark:text-gray-400">
                                  {[p.job_title, p.company].filter(Boolean).join(" · ") || p.email || "—"}
                                </p>
                                {(p.job_title || p.company) && p.email ? (
                                  <p className="max-w-[320px] truncate text-[11px] text-gray-400">{p.email}</p>
                                ) : null}
                              </div>
                            </div>
                          </td>
                          <td className="px-3 py-3">
                            <span className="inline-flex rounded-md border border-gray-200 bg-white px-2 py-0.5 text-[11px] font-medium text-gray-700 dark:border-border dark:bg-card dark:text-gray-300">
                              {roleLabel(p.role)}
                            </span>
                          </td>
                          <td className="px-3 py-3">
                            <StatusPill status={p.status} />
                          </td>
                          <td className="px-3 py-3">
                            <span className="font-mono text-[11px] text-gray-600 dark:text-gray-300">{p.ticket_code}</span>
                            {p.ticket_type_name ? (
                              <span className="block text-[11px] text-gray-400">{p.ticket_type_name}</span>
                            ) : null}
                          </td>
                          <td className="px-3 py-3">
                            {arrived ? (
                              <div className="leading-tight">
                                <p className="text-xs font-medium tabular-nums text-gray-800 dark:text-gray-200">{arrived.time}</p>
                                <p className="text-[11px] text-gray-400">{arrived.ago}</p>
                              </div>
                            ) : (
                              <span className="text-xs text-gray-300 dark:text-gray-600">—</span>
                            )}
                          </td>
                          <td className="py-3 pl-2 pr-4" onClick={(e) => e.stopPropagation()}>
                            <div className="flex items-center justify-end gap-1">
                              {checked || p.status === "registered" ? (
                                <button
                                  type="button"
                                  onClick={() => void printing.print([p])}
                                  className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-gray-400 opacity-0 transition hover:bg-gray-100 hover:text-gray-900 group-hover:opacity-100 focus:opacity-100 dark:hover:bg-muted dark:hover:text-gray-100"
                                  title="Print badge"
                                  aria-label={`Print badge for ${p.display_name}`}
                                >
                                  <Printer className="h-3.5 w-3.5" />
                                </button>
                              ) : null}
                              {checked ? (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => void undoCheckIn(p)}
                                  className="inline-flex w-[84px] items-center justify-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-gray-500 transition hover:bg-gray-100 hover:text-gray-900 disabled:opacity-50 dark:hover:bg-muted dark:hover:text-gray-100"
                                  title="Undo a mistaken check-in"
                                >
                                  {isBusy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Undo2 className="h-3 w-3" />} Undo
                                </button>
                              ) : p.status === "registered" ? (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => void checkIn(p)}
                                  className="inline-flex w-[84px] items-center justify-center gap-1 rounded-lg bg-gray-900 px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-gray-700 disabled:opacity-50 dark:bg-gray-100 dark:text-gray-900"
                                >
                                  {isBusy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Check className="h-3 w-3" strokeWidth={3} />} Check in
                                </button>
                              ) : p.status === "pending" && canEdit ? (
                                <button
                                  type="button"
                                  disabled={isBusy || busy}
                                  onClick={() => void approve(p)}
                                  className="inline-flex w-[84px] items-center justify-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-800 transition hover:bg-amber-100 disabled:opacity-50"
                                >
                                  {isBusy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Check className="h-3 w-3" strokeWidth={3} />} Approve
                                </button>
                              ) : (
                                <span className="w-[84px]" />
                              )}
                              {canEdit ? (
                                <RowActions participant={p} busy={busy} onAction={runBulk} leadHref={leadHref(p)} />
                              ) : null}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {total > PAGE_SIZE_OPTIONS[0] ? (
              <TableListPagination
                className="border-t border-gray-100 px-3 py-2"
                rangeStart={(page - 1) * pageSize + 1}
                rangeEnd={Math.min(page * pageSize, total)}
                totalCount={total}
                itemLabel="attendees"
                onPrevPage={() => setPage((p) => Math.max(1, p - 1))}
                onNextPage={() => setPage((p) => p + 1)}
                prevDisabled={page <= 1}
                nextDisabled={page * pageSize >= total}
                loading={listSWR.isValidating}
                pageSize={pageSize}
                onPageSizeChange={(size) => {
                  setPageSize(size);
                  setPage(1);
                }}
              />
            ) : null}
          </div>
        </>
      )}

      <AddParticipantDialog
        open={addOpen}
        onOpenChange={setAddOpen}
        onSubmit={async (data) => {
          await addParticipant(workspaceId, event.id, data);
          toast.success("Added to the event");
          await refresh();
        }}
      />

      <ParticipantSheet
        participant={detail}
        canEdit={canEdit}
        onClose={() => setDetail(null)}
        actions={
          detail ? (
            <>
              {detail.status === "registered" ? (
                <Button size="sm" className="gap-1.5 text-xs" disabled={rowBusy === detail.id} onClick={() => void checkIn(detail)}>
                  <Check className="h-3.5 w-3.5" /> Check in
                </Button>
              ) : null}
              {detail.status === "checked_in" ? (
                <Button size="sm" variant="outline" className="gap-1.5 text-xs" disabled={rowBusy === detail.id} onClick={() => void undoCheckIn(detail)}>
                  <Undo2 className="h-3.5 w-3.5" /> Undo check-in
                </Button>
              ) : null}
              {detail.status === "pending" && canEdit ? (
                <Button size="sm" className="gap-1.5 text-xs" disabled={busy} onClick={() => void approve(detail)}>
                  <Check className="h-3.5 w-3.5" /> Approve
                </Button>
              ) : null}
              {detail.status === "registered" || detail.status === "checked_in" ? (
                <Button size="sm" variant="outline" className="gap-1.5 text-xs" onClick={() => void printing.print([detail])}>
                  <Printer className="h-3.5 w-3.5" /> Print badge
                </Button>
              ) : null}
              {detail.lead_id ? (
                <Button size="sm" variant="outline" className="gap-1.5 text-xs" asChild>
                  <a href={leadHref(detail)!}>
                    <UserCheck className="h-3.5 w-3.5" /> Open CRM lead
                  </a>
                </Button>
              ) : null}
            </>
          ) : null
        }
        onSaveNotes={async (notes) => {
          if (!detail) return;
          const updated = await updateParticipant(workspaceId, event.id, detail.id, { notes });
          setDetail(updated);
          toast.success("Notes saved");
          await listSWR.mutate();
        }}
      />
    </div>
  );
}
