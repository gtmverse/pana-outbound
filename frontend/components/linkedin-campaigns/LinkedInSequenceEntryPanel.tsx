// @ts-nocheck
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import useSWR, { mutate as globalMutate } from "swr";
import toast from "react-hot-toast";
import {
  ExternalLink,
  Hand,
  ListFilter,
  Search,
  Trash2,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { InlineLoader } from "@/components/ui/loader";
import {
  SettingsEntityTableShell,
  SettingsEntityTableHead,
  SettingsEntityTableCell,
  SettingsEntityEmptyRow,
} from "@/components/settings/settings-entity-ui";
import { TableBody, TableHeader, TableRow } from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { AudienceSourcePicker } from "@/components/email-campaigns/AudienceListSection";
import { SettingsListPagination } from "@/components/settings/settings-list-pagination";
import {
  DEFAULT_PAGE_SIZE,
  PAGE_SIZE_OPTIONS,
} from "@/components/ui/table-list-pagination";
import { apiClient } from "@/lib/apiClient";
import { cn } from "@/lib/utils";
import { workspacePath } from "@/lib/workspacePath";

const ENTRY_MODES = [
  {
    id: "list",
    label: "List",
    description: "From an event, a Contacts view or filters",
    icon: ListFilter,
  },
  {
    id: "manual",
    label: "Manual",
    description: "Search and add people one by one",
    icon: Hand,
  },
];

const PEOPLE_PREVIEW_LIMIT = 5;
// Draft campaigns list every picked lead (no server-side "View all" yet), so
// the panel scrolls instead of stretching the page.
const PEOPLE_SCROLL_CLASS = "max-h-[420px] overflow-y-auto overscroll-contain";

function isAudienceSyncEnabled(conditions) {
  if (!conditions || typeof conditions !== "object") return true;
  return conditions.audience_sync !== false;
}

function getEntryMode(triggerType) {
  if (triggerType === "manual_enrollment") return "manual";
  return "list";
}

function defaultTriggerForMode(modeId) {
  if (modeId === "manual") return "manual_enrollment";
  return "audience";
}

function enrollmentStatusBadge(status) {
  return (
    <span
      className={cn(
        "rounded-full px-2 py-0.5 text-[11px] font-medium capitalize",
        status === "active" && "bg-emerald-50 text-emerald-700",
        status === "replied" && "bg-sky-50 text-sky-700",
        status === "bounced" && "bg-red-50 text-red-700",
        status === "completed" && "bg-muted text-muted-foreground",
        !["active", "replied", "bounced", "completed"].includes(status) &&
          "bg-muted text-muted-foreground",
      )}
    >
      {status || "—"}
    </span>
  );
}

function MatchingLeadsTable({ rows, emptyMessage }) {
  return (
    <SettingsEntityTableShell className="border-0 shadow-none rounded-none">
      <TableHeader>
        <TableRow>
          <SettingsEntityTableHead>Lead</SettingsEntityTableHead>
          <SettingsEntityTableHead>Company</SettingsEntityTableHead>
          <SettingsEntityTableHead>LinkedIn</SettingsEntityTableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.length === 0 ? (
          <SettingsEntityEmptyRow colSpan={3} message={emptyMessage} />
        ) : (
          rows.map((lead) => (
            <TableRow key={lead.id}>
              <SettingsEntityTableCell>
                <div className="min-w-0">
                  <p className="truncate font-medium">
                    {lead.display_name || lead.email || "—"}
                  </p>
                  <p className="truncate text-xs text-muted-foreground">
                    {lead.email || ""}
                  </p>
                </div>
              </SettingsEntityTableCell>
              <SettingsEntityTableCell>
                {lead.company || "—"}
              </SettingsEntityTableCell>
              <SettingsEntityTableCell>
                {lead.linkedin_url ? (
                  <a
                    href={lead.linkedin_url}
                    target="_blank"
                    rel="noreferrer"
                    className="text-xs text-orange-600 hover:underline truncate block max-w-[140px]"
                  >
                    LinkedIn Profile
                  </a>
                ) : (
                  "—"
                )}
              </SettingsEntityTableCell>
            </TableRow>
          ))
        )}
      </TableBody>
    </SettingsEntityTableShell>
  );
}

function leadIdOf(row) {
  const lead = row?.lead || row;
  const id = typeof lead === "object" ? lead?.id : lead;
  return id ? String(id) : null;
}

/** Removing a lead from a campaign: confirm, call the API, then refresh the
 *  enrollment list and the campaign header count that reads from the sequence. */
function useRemoveEnrollment(workspaceId, sequenceId, onRemoved) {
  const [removingId, setRemovingId] = useState(null);

  const removeLead = async (row) => {
    const leadId = leadIdOf(row);
    if (!leadId || !workspaceId || !sequenceId) return;
    const lead = row?.lead || row;
    const label =
      row?.lead_name ||
      lead?.display_name ||
      [lead?.first_name, lead?.last_name].filter(Boolean).join(" ") ||
      lead?.email ||
      "this lead";
    if (
      !window.confirm(
        `Remove ${label} from this campaign? No further LinkedIn steps will be sent to them.`,
      )
    ) {
      return;
    }
    setRemovingId(leadId);
    try {
      await apiClient.delete(
        `/v1/${workspaceId}/linkedin-sequences/${sequenceId}/enrollments/${leadId}/`,
      );
      toast.success("Removed from campaign");
      await onRemoved?.();
      globalMutate(`linkedin-sequence-enrollments-${workspaceId}-${sequenceId}`);
      globalMutate(`linkedin-sequence-${workspaceId}-${sequenceId}`);
      // The campaign page keeps its own copy of the list for the header counters.
      globalMutate(["linkedin-sequence-enrollments", workspaceId, sequenceId]);
    } catch (err) {
      toast.error(err?.message || "Could not remove from campaign");
    } finally {
      setRemovingId(null);
    }
  };

  return { removeLead, removingId };
}

function EnrolledLeadsTable({
  rows,
  emptyMessage,
  onRemove = null,
  removingId = null,
  showStep = true,
}) {
  const showActions = Boolean(onRemove);
  const columnCount = 2 + (showStep ? 1 : 0) + (showActions ? 1 : 0);
  return (
    <SettingsEntityTableShell className="border-0 shadow-none rounded-none">
      <TableHeader>
        <TableRow>
          <SettingsEntityTableHead>Lead</SettingsEntityTableHead>
          <SettingsEntityTableHead>Status</SettingsEntityTableHead>
          {showStep ? <SettingsEntityTableHead>Step</SettingsEntityTableHead> : null}
          {showActions ? (
            <SettingsEntityTableHead className="w-16 text-right">
              <span className="sr-only">Remove</span>
            </SettingsEntityTableHead>
          ) : null}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.length === 0 ? (
          <SettingsEntityEmptyRow
            colSpan={columnCount}
            message={emptyMessage}
          />
        ) : (
          rows.map((row) => {
            const lead = row.lead || row;
            const leadName =
              row.lead_name ||
              lead.display_name ||
              [lead.first_name, lead.last_name].filter(Boolean).join(" ") ||
              lead.email ||
              "—";
            const rowLeadId = leadIdOf(row);
            const removing = removingId != null && removingId === rowLeadId;
            return (
              <TableRow key={row.id || lead.id}>
                <SettingsEntityTableCell>
                  <div className="min-w-0">
                    <p className="truncate font-medium">{leadName}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {lead.email || ""}
                    </p>
                  </div>
                </SettingsEntityTableCell>
                <SettingsEntityTableCell>
                  {enrollmentStatusBadge(row.status || row.enrollment_status)}
                </SettingsEntityTableCell>
                {showStep ? (
                  <SettingsEntityTableCell>
                    {row.current_step_order ?? "—"}
                  </SettingsEntityTableCell>
                ) : null}
                {showActions ? (
                  <SettingsEntityTableCell className="text-right">
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={removing}
                      aria-label={`Remove ${leadName} from campaign`}
                      title="Remove from campaign"
                      className="h-8 w-8 p-0 text-muted-foreground hover:bg-red-50 hover:text-red-600"
                      onClick={() => onRemove(row)}
                    >
                      <Trash2 className={removing ? "animate-pulse" : ""} />
                    </Button>
                  </SettingsEntityTableCell>
                ) : null}
              </TableRow>
            );
          })
        )}
      </TableBody>
    </SettingsEntityTableShell>
  );
}

function ManualAddLeads({
  workspaceId,
  sequence,
  canManage,
  selectedLeadIds = [],
  onAddDraftLead,
}) {
  const sequenceId = sequence?.id;
  const enrollKey =
    workspaceId && sequenceId
      ? `linkedin-sequence-enrollments-${workspaceId}-${sequenceId}`
      : null;
  const { data: enrollData, mutate: mutateEnrollments } = useSWR(
    enrollKey,
    () =>
      apiClient
        .get(`/v1/${workspaceId}/linkedin-sequences/${sequenceId}/enrollments/`)
        .then((r) => r.results ?? r.data ?? r ?? []),
    { refreshInterval: 30000 },
  );
  const enrollments = useMemo(() => {
    if (Array.isArray(enrollData)) return enrollData;
    return enrollData?.results || [];
  }, [enrollData]);

  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [enrollingId, setEnrollingId] = useState(null);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(query.trim()), 300);
    return () => clearTimeout(t);
  }, [query]);

  const searchKey =
    canManage && workspaceId && debounced.length >= 2
      ? `linkedin-seq-entry-lead-search-${workspaceId}-${debounced}`
      : null;
  const { data: searchData, isLoading: searching } = useSWR(
    searchKey,
    async () => {
      const response = await apiClient.get(`/v1/${workspaceId}/leads/`, {
        params: { search: debounced, page_size: 8 },
        silent403: true,
      });
      const raw = response?.results || response?.data || response;
      return Array.isArray(raw) ? raw : raw?.results || [];
    },
  );

  const enrolledLeadIds = useMemo(() => {
    const ids = new Set();
    for (const row of enrollments) {
      if (row.lead) ids.add(String(typeof row.lead === "object" ? row.lead.id : row.lead));
    }
    for (const id of selectedLeadIds) ids.add(String(id));
    return ids;
  }, [enrollments, selectedLeadIds]);

  const searchHits = (searchData || []).filter(
    (lead) => !enrolledLeadIds.has(String(lead.id)),
  );

  const enrollLead = async (lead) => {
    if (!canManage) return;
    const leadId = lead?.id ?? lead;
    if (!sequenceId) {
      // The campaign does not exist yet (create wizard), so there is nothing to
      // enroll against. Hold the pick in the draft selection; the wizard enrolls
      // everyone once the sequence has been created.
      onAddDraftLead?.(lead);
      toast.success("Added to campaign");
      return;
    }
    setEnrollingId(leadId);
    try {
      const result = await apiClient.post(
        `/v1/${workspaceId}/linkedin-sequences/${sequenceId}/enrollments/`,
        { lead_ids: [leadId] },
      );
      const n = result?.enrolled?.length ?? 0;
      if (n > 0) {
        toast.success("Added to campaign");
        mutateEnrollments();
        globalMutate(`linkedin-sequence-enrollments-${workspaceId}-${sequenceId}`);
        globalMutate(`linkedin-sequence-${workspaceId}-${sequenceId}`);
      } else {
        toast.error("Could not add (already in campaign or missing LinkedIn URL)");
      }
    } catch (err) {
      toast.error(err?.message || "Could not add to campaign");
    } finally {
      setEnrollingId(null);
    }
  };

  const contactsHref = workspacePath(workspaceId, "/leads");

  if (!canManage) {
    return (
      <div className="rounded-md border bg-muted/40 px-3 py-3 space-y-1">
        <p className="text-sm font-medium">Add people</p>
        <p className="text-xs text-muted-foreground">
          You don’t have permission to add leads to this campaign.
        </p>
      </div>
    );
  }

  return (
    <div className="rounded-xl border bg-card p-4 space-y-3">
      <div>
        <p className="text-sm font-medium">Add people</p>
        <p className="text-xs text-muted-foreground mt-0.5">
          Search contacts to add. No audience filter — only people you add
          here join this campaign.
        </p>
      </div>
      <div className="relative">
        <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
        <Input
          className="pl-8"
          placeholder="Search by name or email…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      {debounced.length > 0 && debounced.length < 2 ? (
        <p className="text-xs text-muted-foreground">
          Type at least 2 characters to search.
        </p>
      ) : null}
      {searching ? (
        <p className="text-xs text-muted-foreground">Searching…</p>
      ) : null}
      {debounced.length >= 2 && !searching ? (
        searchHits.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            No un-enrolled leads match “{debounced}”.{" "}
            {/* New tab: the campaign being set up here stays as it is. */}
            <Link href={contactsHref} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">
              Import or create contacts
            </Link>
          </p>
        ) : (
          <div className="space-y-1.5 pt-1">
            {searchHits.map((lead) => (
              <div
                key={lead.id}
                className="flex items-center justify-between gap-2 rounded-lg border bg-background px-3 py-2 text-xs"
              >
                <div className="min-w-0">
                  <p className="font-medium truncate">
                    {lead.display_name ||
                      [lead.first_name, lead.last_name].filter(Boolean).join(" ") ||
                      lead.email ||
                      "Lead"}
                  </p>
                  <p className="text-muted-foreground truncate">{lead.email || lead.company || ""}</p>
                </div>
                <Button
                  type="button"
                  size="xs"
                  disabled={enrollingId === lead.id}
                  onClick={() => enrollLead(lead)}
                >
                  {enrollingId === lead.id ? "Adding…" : "Add to campaign"}
                </Button>
              </div>
            ))}
          </div>
        )
      ) : null}
    </div>
  );
}

function MatchingLeadsModal({
  open,
  onOpenChange,
  workspaceId,
  sequenceId,
  title,
}) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);

  useEffect(() => {
    if (open) setPage(1);
  }, [open]);

  const offset = (page - 1) * pageSize;
  const { data, isLoading, isValidating, error } = useSWR(
    open && workspaceId
      ? ["linkedin-seq-matching-modal", workspaceId, sequenceId || "draft", page, pageSize]
      : null,
    ([, wsId, seqId, pageNum]) =>
      apiClient.previewLinkedInSequenceAudience(wsId, seqId || "draft", {
        sample_size: pageSize,
        offset: (pageNum - 1) * pageSize,
      }),
  );
  const dataMatchesPage =
    data != null &&
    (data.offset == null || Number(data.offset) === offset);
  const rows = dataMatchesPage ? data?.sample || [] : [];
  const total = data?.count ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const rangeStart = total === 0 || !dataMatchesPage ? 0 : offset + 1;
  const rangeEnd = !dataMatchesPage
    ? 0
    : Math.min(offset + rows.length, total);
  const showLoader = (isLoading || isValidating) && !dataMatchesPage;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[85vh] max-w-3xl flex-col gap-0 overflow-hidden p-0">
        <DialogHeader className="border-b px-6 py-4 text-left">
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {showLoader
              ? "Loading…"
              : error
                ? "Could not load matching leads."
                : `${total} total · page ${page} of ${totalPages}`}
          </DialogDescription>
        </DialogHeader>
        <div className="min-h-0 flex-1 overflow-auto px-2 pb-2 sm:px-4">
          {showLoader ? (
            <div className="py-10">
              <InlineLoader />
            </div>
          ) : error ? (
            <p className="px-4 py-8 text-sm text-muted-foreground">
              Unable to load matching leads right now.
            </p>
          ) : (
            <MatchingLeadsTable
              rows={rows}
              emptyMessage="No leads match these filters."
            />
          )}
        </div>
        {total > PAGE_SIZE_OPTIONS[0] ? (
          <div className="border-t px-4 py-2">
            <SettingsListPagination
              rangeStart={rangeStart || offset + 1}
              rangeEnd={
                rangeEnd ||
                Math.min(offset + pageSize, total)
              }
              totalCount={total}
              currentPage={page}
              totalPages={totalPages}
              onPageChange={setPage}
              pageSize={pageSize}
              onPageSizeChange={(size) => {
                setPageSize(size);
                setPage(1);
              }}
              itemLabel="lead"
            />
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function EnrolledLeadsModal({
  open,
  onOpenChange,
  workspaceId,
  sequenceId,
  canManage = true,
}) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);

  useEffect(() => {
    if (open) setPage(1);
  }, [open]);

  const offset = (page - 1) * pageSize;
  const { data, isLoading, isValidating, error, mutate } = useSWR(
    open && workspaceId && sequenceId
      ? ["linkedin-seq-enrolled-modal", workspaceId, sequenceId]
      : null,
    ([, wsId, seqId]) =>
      apiClient
        .get(`/v1/${wsId}/linkedin-sequences/${seqId}/enrollments/`)
        .then((r) => r.results ?? r.data ?? r ?? []),
  );
  const { removeLead, removingId } = useRemoveEnrollment(
    workspaceId,
    sequenceId,
    mutate,
  );
  const allRows = useMemo(() => {
    if (Array.isArray(data)) return data;
    return data?.results || [];
  }, [data]);
  const total = allRows.length;
  // The endpoint returns every enrollment, so page on the client.
  const rows = useMemo(
    () => allRows.slice(offset, offset + pageSize),
    [allRows, offset, pageSize],
  );
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const rangeStart = total === 0 ? 0 : offset + 1;
  const rangeEnd = Math.min(offset + rows.length, total);
  const showLoader = isLoading || isValidating;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[85vh] max-w-3xl flex-col gap-0 overflow-hidden p-0">
        <DialogHeader className="border-b px-6 py-4 text-left">
          <DialogTitle>Everyone in this campaign</DialogTitle>
          <DialogDescription>
            {showLoader
              ? "Loading…"
              : error
                ? "Could not load people."
                : `${total} total`}
          </DialogDescription>
        </DialogHeader>
        <div className="min-h-0 flex-1 overflow-auto px-2 pb-2 sm:px-4">
          {showLoader ? (
            <div className="py-10">
              <InlineLoader />
            </div>
          ) : error ? (
            <p className="px-4 py-8 text-sm text-muted-foreground">
              Unable to load people right now.
            </p>
          ) : (
            <EnrolledLeadsTable
              rows={rows}
              emptyMessage="No one in this campaign yet."
              onRemove={canManage ? removeLead : null}
              removingId={removingId}
            />
          )}
        </div>
        {total > PAGE_SIZE_OPTIONS[0] ? (
          <div className="border-t px-4 py-2">
            <SettingsListPagination
              rangeStart={rangeStart || offset + 1}
              rangeEnd={
                rangeEnd ||
                Math.min(offset + pageSize, total)
              }
              totalCount={total}
              currentPage={page}
              totalPages={totalPages}
              onPageChange={setPage}
              pageSize={pageSize}
              onPageSizeChange={(size) => {
                setPageSize(size);
                setPage(1);
              }}
              itemLabel="lead"
            />
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function PeopleSection({
  workspaceId,
  sequence,
  canManage,
  entryMode,
  audiencePreview,
  loadingAudience,
  onEnrollAudience,
  enrollingAudience,
  onContinueToSequence,
  selectedLeadIds = [],
  draftLeads = [],
  onRemoveDraftLead = null,
}) {
  const sequenceId = sequence?.id;
  const hasEnabledStep = (sequence?.steps || []).some(
    (step) => step.is_enabled !== false,
  );
  const [matchingModalOpen, setMatchingModalOpen] = useState(false);
  const [enrolledModalOpen, setEnrolledModalOpen] = useState(false);

  const enrollKey =
    workspaceId && sequenceId
      ? `linkedin-sequence-enrollments-${workspaceId}-${sequenceId}`
      : null;
  const { data: enrollData, mutate: mutateEnrollments } = useSWR(
    enrollKey,
    () =>
      apiClient
        .get(`/v1/${workspaceId}/linkedin-sequences/${sequenceId}/enrollments/`)
        .then((r) => r.results ?? r.data ?? r ?? []),
    { refreshInterval: 30000 },
  );
  const enrollments = useMemo(() => {
    if (Array.isArray(enrollData)) return enrollData;
    return enrollData?.results || [];
  }, [enrollData]);
  const { removeLead, removingId } = useRemoveEnrollment(
    workspaceId,
    sequenceId,
    mutateEnrollments,
  );
  const isDraft = !sequenceId;
  const draftRows = useMemo(() => {
    if (!isDraft) return [];
    const byId = new Map(draftLeads.map((lead) => [String(lead.id), lead]));
    return selectedLeadIds.map((id) => ({
      id: String(id),
      lead: byId.get(String(id)) || { id },
      status: "pending",
    }));
  }, [isDraft, draftLeads, selectedLeadIds]);
  const peopleRows = isDraft ? draftRows : enrollments;
  const onRemoveEnrolled = !canManage
    ? null
    : isDraft
      ? onRemoveDraftLead
      : removeLead;

  const sample = (audiencePreview?.sample || []).slice(0, PEOPLE_PREVIEW_LIMIT);
  const matchCount = audiencePreview?.count ?? 0;
  const enrolledCount = sequenceId
    ? Number(sequence?.enrollment_count) || Number(enrollData?.total) || enrollments.length || 0
    : selectedLeadIds.length;
  const remainingToEnroll = Math.max(0, matchCount - enrolledCount);
  const showMatchPanels = entryMode === "list";
  const showEnrolledOnly = entryMode === "manual";
  const contactsHref = workspacePath(workspaceId, "/leads");
  const matchingTitle = "In audience";
  const emptyEnrolledMessage =
    entryMode === "manual"
      ? "No one in this campaign yet. Add people in the section above."
      : "No one in this campaign yet. Add matching people when ready.";

  return (
    <div className="space-y-5 border-t pt-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold">People</h3>
          <p className="text-sm text-muted-foreground mt-0.5">
            {entryMode === "list"
              ? "Who matches your audience vs who is already in this campaign."
              : "People you have added to this campaign."}
          </p>
        </div>
        {canManage ? (
          <Button type="button" variant="outline" size="sm" asChild>
            <Link href={contactsHref} target="_blank" rel="noopener noreferrer" className="flex items-center">
              <Users className="mr-1.5 h-3.5 w-3.5" />
              Open Contacts
              <ExternalLink className="ml-1.5 h-3 w-3 text-muted-foreground" />
            </Link>
          </Button>
        ) : null}
      </div>

      {showMatchPanels ? (
        <>
          <div className="grid grid-cols-3 gap-2 rounded-lg border bg-muted/30 p-3 sm:gap-4">
            <div className="min-w-0 text-center sm:text-left">
              <p className="text-[11px] uppercase tracking-wide text-muted-foreground">
                In audience
              </p>
              <p className="text-xl font-semibold tabular-nums">
                {loadingAudience ? "…" : matchCount}
              </p>
            </div>
            <div className="min-w-0 text-center sm:text-left">
              <p className="text-[11px] uppercase tracking-wide text-muted-foreground">
                In campaign
              </p>
              <p className="text-xl font-semibold tabular-nums">
                {enrolledCount}
              </p>
            </div>
            <div className="min-w-0 text-center sm:text-left">
              <p className="text-[11px] uppercase tracking-wide text-muted-foreground">
                Not added yet
              </p>
              <p
                className={cn(
                  "text-xl font-semibold tabular-nums",
                  !loadingAudience &&
                    remainingToEnroll > 0 &&
                    "text-amber-700",
                )}
              >
                {loadingAudience
                  ? "…"
                  : remainingToEnroll > 0
                    ? remainingToEnroll
                    : "0"}
              </p>
              <p className="text-[10px] text-muted-foreground leading-snug mt-0.5">
                {loadingAudience
                  ? ""
                  : remainingToEnroll > 0
                    ? "still to add"
                    : enrolledCount > matchCount
                      ? "some no longer match filters"
                      : "caught up"}
              </p>
            </div>
          </div>

          <div className="grid gap-4 lg:grid-cols-2 lg:items-start">
            <div className="min-w-0 overflow-hidden rounded-xl border bg-card">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2.5">
                <p className="text-sm font-medium">{matchingTitle}</p>
                <p className="text-xs text-muted-foreground tabular-nums">
                  {loadingAudience
                    ? "Counting…"
                    : `${matchCount} lead${matchCount === 1 ? "" : "s"}`}
                </p>
              </div>
              {loadingAudience ? (
                <div className="px-3 py-6">
                  <InlineLoader />
                </div>
              ) : (
                <MatchingLeadsTable
                  rows={sample}
                  emptyMessage="No leads match this audience."
                />
              )}
              {!loadingAudience && matchCount > sample.length ? (
                <div className="border-t px-3 py-2.5 text-center">
                  <button
                    type="button"
                    className="text-sm font-medium underline-offset-4 hover:underline"
                    onClick={() => setMatchingModalOpen(true)}
                  >
                    View all in audience ({matchCount})
                  </button>
                </div>
              ) : null}
            </div>

            <div className="min-w-0 overflow-hidden rounded-xl border bg-card">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2.5">
                <p className="text-sm font-medium">In campaign</p>
                <p className="text-xs text-muted-foreground tabular-nums">
                  {enrolledCount} lead{enrolledCount === 1 ? "" : "s"}
                </p>
              </div>
              <div className={PEOPLE_SCROLL_CLASS}>
                <EnrolledLeadsTable
                  rows={peopleRows}
                  emptyMessage={emptyEnrolledMessage}
                  onRemove={onRemoveEnrolled}
                  removingId={removingId}
                  showStep={!isDraft}
                />
              </div>
              {enrolledCount > peopleRows.length ? (
                <div className="border-t px-3 py-2.5 text-center">
                  <button
                    type="button"
                    className="text-sm font-medium underline-offset-4 hover:underline"
                    onClick={() => setEnrolledModalOpen(true)}
                  >
                    View all in campaign ({enrolledCount})
                  </button>
                </div>
              ) : null}
            </div>
          </div>

          {canManage ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                disabled={enrollingAudience || matchCount < 1}
                onClick={onEnrollAudience}
              >
                {enrollingAudience ? "Adding…" : "Add to campaign"}
              </Button>
              {remainingToEnroll > 0 ? (
                <p className="text-xs text-muted-foreground">
                  About {remainingToEnroll} people in the audience are not in
                  the campaign yet (skips anyone already added).
                </p>
              ) : (
                <p className="text-xs text-muted-foreground">
                  {hasEnabledStep
                    ? "Then Activate so messages start sending."
                    : "Next: build steps on Sequence Builder, then Activate to send."}
                  {!hasEnabledStep && onContinueToSequence ? (
                    <>
                      {" "}
                      <button
                        type="button"
                        className="font-medium underline underline-offset-2"
                        onClick={onContinueToSequence}
                      >
                        Go to Sequence Builder
                      </button>
                    </>
                  ) : null}
                </p>
              )}
            </div>
          ) : null}
        </>
      ) : null}

      {showEnrolledOnly ? (
        <div className="overflow-hidden rounded-xl border bg-card">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2.5">
            <p className="text-sm font-medium">In campaign</p>
            <p className="text-xs text-muted-foreground tabular-nums">
              {enrolledCount} lead{enrolledCount === 1 ? "" : "s"}
            </p>
          </div>
          <div className={PEOPLE_SCROLL_CLASS}>
            <EnrolledLeadsTable
              rows={peopleRows}
              emptyMessage={emptyEnrolledMessage}
              onRemove={onRemoveEnrolled}
              removingId={removingId}
              showStep={!isDraft}
            />
          </div>
          {enrolledCount > peopleRows.length ? (
            <div className="border-t px-3 py-2.5 text-center">
              <button
                type="button"
                className="text-sm font-medium underline-offset-4 hover:underline"
                onClick={() => setEnrolledModalOpen(true)}
              >
                View all in campaign ({enrolledCount})
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      <MatchingLeadsModal
        open={matchingModalOpen}
        onOpenChange={setMatchingModalOpen}
        workspaceId={workspaceId}
        sequenceId={sequenceId}
        title={`All ${matchingTitle.toLowerCase()}`}
      />
      <EnrolledLeadsModal
        open={enrolledModalOpen}
        onOpenChange={setEnrolledModalOpen}
        workspaceId={workspaceId}
        sequenceId={sequenceId}
        canManage={canManage}
      />
    </div>
  );
}

export function LinkedInSequenceEntryPanel({
  sequence,
  workspaceId,
  userId = null,
  canManage = true,
  events = [],
  statuses = [],
  onSaveSequence,
  onContinueToSequence,
  selectedLeadIds = [],
  onSelectionChange,
}) {
  const [enrolling, setEnrolling] = useState(false);
  // Lead objects behind selectedLeadIds, so the People list can name the people
  // picked before the campaign is created (the parent only tracks ids).
  const [draftLeads, setDraftLeads] = useState([]);
  const entryMode = getEntryMode(sequence?.trigger_type);
  const isAudience = entryMode === "list";
  const isManual = entryMode === "manual";
  const conditions = sequence?.trigger_conditions || {};

  const addDraftLead = (lead) => {
    const id = lead?.id;
    if (!id || !onSelectionChange) return;
    setDraftLeads((prev) =>
      prev.some((l) => String(l.id) === String(id)) ? prev : [...prev, lead],
    );
    onSelectionChange(
      Array.from(new Set([...selectedLeadIds.map(String), String(id)])),
    );
  };

  const removeDraftLead = (row) => {
    const id = leadIdOf(row);
    if (!id || !onSelectionChange) return;
    setDraftLeads((prev) => prev.filter((l) => String(l.id) !== id));
    onSelectionChange(selectedLeadIds.filter((x) => String(x) !== id));
  };

  const audiencePreviewKey =
    workspaceId && isAudience
      ? `linkedin-seq-audience-preview-${workspaceId}-${sequence?.id || "draft"}-${JSON.stringify(
          sequence?.trigger_conditions || {},
        )}`
      : null;

  const { data: audiencePreview, isLoading: loadingAudience, mutate: mutatePreview } =
    useSWR(
      audiencePreviewKey,
      () =>
        apiClient.previewLinkedInSequenceAudience(workspaceId, sequence?.id || "draft", {
          sample_size: PEOPLE_PREVIEW_LIMIT,
          audience_filter: sequence?.trigger_conditions || {},
        }),
      { keepPreviousData: true },
    );

  const setEntryMode = (modeId) => {
    if (!canManage) return;
    const nextType = defaultTriggerForMode(modeId);
    if (nextType === sequence?.trigger_type) return;
    if (modeId === "list") {
      onSaveSequence({
        trigger_type: nextType,
        trigger_conditions: {
          ...conditions,
          audience_sync: true,
        },
      });
      return;
    }
    onSaveSequence({ trigger_type: nextType });
  };

  const saveTriggerConditions = (next) => {
    onSaveSequence({
      trigger_conditions: next,
    });
  };

  const enrollAudience = async () => {
    if (!canManage || !workspaceId) return;
    setEnrolling(true);
    try {
      if (sequence?.id) {
        const filter = {
          ...(sequence.trigger_conditions || {}),
          audience_sync: isAudienceSyncEnabled(sequence.trigger_conditions),
        };
        const result = await apiClient.enrollLinkedInSequenceAudience(
          workspaceId,
          sequence.id,
          {
            audience_filter: filter,
            audience_sync: filter.audience_sync,
          },
        );
        const n = result?.enrolled_count ?? result?.enrolled?.length ?? 0;
        const skipped = result?.skipped_count ?? result?.skipped?.length ?? 0;
        toast.success(
          `Added ${n} lead${n === 1 ? "" : "s"}` +
            (skipped ? ` (${skipped} already in campaign or skipped)` : "") +
            (result?.truncated ? " — audience truncated at limit" : ""),
        );
        mutatePreview();
        globalMutate(`linkedin-sequence-enrollments-${workspaceId}-${sequence.id}`);
        globalMutate(`linkedin-sequence-${workspaceId}-${sequence.id}`);
        globalMutate(`linkedin-seq-enrolled-modal-${workspaceId}-${sequence.id}`);
        globalMutate(`linkedin-seq-matching-modal-${workspaceId}-${sequence.id}`);
      } else {
        // Draft sequence mode: fetch matching audience leads for workspace
        const res = await apiClient.previewLinkedInSequenceAudience(workspaceId, "draft", {
          sample_size: 200,
          audience_filter: sequence?.trigger_conditions || {},
        });
        const sampleLeads = res?.sample || [];
        const matchingIds = sampleLeads.map((l) => l.id).filter(Boolean);
        if (matchingIds.length > 0 && onSelectionChange) {
          const merged = Array.from(new Set([...selectedLeadIds, ...matchingIds]));
          setDraftLeads((prev) => {
            const seen = new Set(prev.map((l) => String(l.id)));
            return [
              ...prev,
              ...sampleLeads.filter((l) => l?.id && !seen.has(String(l.id))),
            ];
          });
          onSelectionChange(merged);
          toast.success(`Selected ${merged.length} lead(s) for campaign!`);
        } else {
          toast.error("No matching leads found for these audience filters.");
        }
      }
    } catch (err) {
      toast.error(err?.message || "Failed to add audience");
    } finally {
      setEnrolling(false);
    }
  };

  if (!sequence) return <InlineLoader />;

  return (
    <div className="mx-auto space-y-4">
      <div>
        <h2 className="text-base font-semibold">Audience</h2>
        <p className="text-sm text-muted-foreground mt-0.5">
          Choose who joins this campaign.
        </p>
      </div>

      <div className="flex flex-col gap-4">
        <Label>How people join</Label>
        <div
          className="flex w-fit rounded-lg border bg-muted/40 p-1"
          role="radiogroup"
          aria-label="How people join"
        >
          {ENTRY_MODES.map((m) => {
            const Icon = m.icon;
            const selected = entryMode === m.id;
            return (
              <button
                key={m.id}
                type="button"
                role="radio"
                aria-checked={selected}
                title={m.description}
                disabled={!canManage}
                onClick={() => setEntryMode(m.id)}
                className={cn(
                  "flex flex-1 items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition-colors sm:flex-none",
                  "disabled:opacity-60",
                  selected
                    ? "bg-primary/10 text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <Icon
                  className={cn(
                    "h-3.5 w-3.5 shrink-0",
                    selected ? "text-primary" : "text-muted-foreground",
                  )}
                />
                {m.label}
              </button>
            );
          })}
        </div>
      </div>

      {isAudience ? (
        <div className="space-y-2.5">
          <div className="space-y-1.5">
            <Label>Who matches</Label>
            <AudienceSourcePicker
              conditions={conditions}
              onChange={saveTriggerConditions}
              events={events}
              statuses={statuses}
              workspaceId={workspaceId}
              userId={userId}
              disabled={!canManage}
            />
          </div>
          <div className="flex items-start gap-2 rounded-lg border bg-muted/20 px-3 py-2.5">
            <Switch
              id="linkedin-seq-audience-sync"
              checked={isAudienceSyncEnabled(conditions)}
              disabled={!canManage}
              onCheckedChange={(checked) =>
                onSaveSequence({
                  trigger_conditions: {
                    ...conditions,
                    audience_sync: checked,
                  },
                })
              }
            />
            <div className="min-w-0">
              <Label
                htmlFor="linkedin-seq-audience-sync"
                className="text-sm font-medium"
              >
                Add everyone who matches automatically
              </Label>
              <p className="text-xs text-muted-foreground mt-0.5">
                While the campaign is Active, everyone who matches — including
                leads captured later — is added every few minutes. Only people
                with a LinkedIn profile can join. Turn off for a one-time add only.
              </p>
            </div>
          </div>
        </div>
      ) : null}

      {isManual ? (
        <div className="space-y-3">
          <div className="space-y-2">
            <div>
              <p className="text-sm font-medium">Add people</p>
              <p className="text-xs text-muted-foreground mt-0.5">
                Search and add contacts. Only people you add join this campaign.
              </p>
            </div>
            <ManualAddLeads
              workspaceId={workspaceId}
              sequence={sequence}
              canManage={canManage}
              selectedLeadIds={selectedLeadIds}
              onAddDraftLead={addDraftLead}
            />
          </div>
        </div>
      ) : null}

      <PeopleSection
        workspaceId={workspaceId}
        sequence={sequence}
        canManage={canManage}
        entryMode={entryMode}
        audiencePreview={audiencePreview}
        loadingAudience={loadingAudience}
        onEnrollAudience={enrollAudience}
        enrollingAudience={enrolling}
        onContinueToSequence={onContinueToSequence}
        selectedLeadIds={selectedLeadIds}
        draftLeads={draftLeads}
        onRemoveDraftLead={removeDraftLead}
      />

      {onContinueToSequence ? (
        <div className="flex justify-end border-t pt-4">
          <Button type="button" onClick={onContinueToSequence}>
            Continue to Sequence Builder
          </Button>
        </div>
      ) : null}
    </div>
  );
}
