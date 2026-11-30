// @ts-nocheck
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import useSWR, { mutate as globalMutate } from "swr";
import toast from "react-hot-toast";
import {
  ChevronDown,
  Hand,
  ListFilter,
  Plus,
  Search,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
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
import { CampaignAudienceFilter } from "@/components/email-campaigns/CampaignAudienceFilter";
import { SettingsListPagination } from "@/components/settings/settings-list-pagination";
import {
  DEFAULT_PAGE_SIZE,
  PAGE_SIZE_OPTIONS,
} from "@/components/ui/table-list-pagination";
import { apiClient } from "@/lib/apiClient";
import { cn } from "@/lib/utils";
import { workspacePath } from "@/lib/workspacePath";
import {
  AUTO_TRIGGER_OPTIONS,
  AUTO_TRIGGER_TYPES,
  EXIT_ON_REG_DEFAULT_TRIGGERS,
  defaultTriggerForMode,
  getEntryMode,
  isAudienceSyncEnabled,
} from "@/lib/sequenceEntry";

const ENTRY_MODES = [
  {
    id: "list",
    label: "List",
    description: "From a Contacts view or filters",
    icon: ListFilter,
  },
  {
    id: "manual",
    label: "Manual",
    description: "Search and add people one by one",
    icon: Hand,
  },
  {
    id: "automatic",
    label: "Trigger",
    description: "Join when something happens",
    icon: Zap,
  },
];

const PEOPLE_PREVIEW_LIMIT = 50;

/** Keys that only control sequence behavior, not who can enter. */
const NON_AUDIENCE_CONDITION_KEYS = new Set([
  "exit_on_registration",
  "audience_sync",
]);

function hasAudienceNarrowing(conditions) {
  if (!conditions || typeof conditions !== "object") return false;
  return Object.entries(conditions).some(([key, value]) => {
    if (NON_AUDIENCE_CONDITION_KEYS.has(key)) return false;
    if (value == null || value === "" || value === "all") return false;
    if (Array.isArray(value) && value.length === 0) return false;
    return true;
  });
}

function preserveExitOnRegistration(prev = {}, next = {}) {
  const out = { ...next };
  if ("exit_on_registration" in prev) {
    out.exit_on_registration = prev.exit_on_registration;
  }
  return out;
}

function exitOnlyConditions(prev = {}) {
  if (!("exit_on_registration" in prev)) return {};
  return { exit_on_registration: prev.exit_on_registration };
}

function leadLabel(lead) {
  const name =
    lead.display_name ||
    [lead.first_name, lead.last_name].filter(Boolean).join(" ") ||
    lead.full_name ||
    "";
  return name || lead.email || "Lead";
}

/**
 * Manual entry: search existing contacts and enroll them one-by-one.
 * CSV bulk import stays on Contacts — enroll here after import.
 */
function ManualAddLeads({ workspaceId, sequence, canManage, type = "email" }) {
  const sequenceId = sequence?.id;
  const enrollKey =
    workspaceId && sequenceId
      ? (type === "whatsapp" ? `whatsapp-enrollments-${workspaceId}-${sequenceId}` : `sequence-enrollments-${workspaceId}-${sequenceId}`)
      : null;
  const { data: enrollData, mutate: mutateEnrollments } = useSWR(
    enrollKey,
    () => type === "whatsapp" 
      ? apiClient.getWhatsAppCampaignEnrollments(workspaceId, sequenceId)
      : apiClient.getSequenceEnrollments(workspaceId, sequenceId),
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
      ? `seq-entry-lead-search-${workspaceId}-${debounced}`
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
      if (row.lead) ids.add(String(row.lead));
    }
    return ids;
  }, [enrollments]);

  const searchHits = (searchData || []).filter(
    (lead) => !enrolledLeadIds.has(String(lead.id)),
  );

  const enrollLead = async (leadId) => {
    if (!canManage) return;
    setEnrollingId(leadId);
    try {
      // Call via apiClient so `this.fetch` stays bound (do not extract the method).
      const result =
        type === "whatsapp"
          ? await apiClient.manualEnrollWhatsAppCampaign(workspaceId, sequenceId, {
              lead_ids: [leadId],
            })
          : await apiClient.enrollLeadsInSequence(workspaceId, sequenceId, [
              leadId,
            ]);
      const n = result?.enrolled?.length ?? result?.enrolled_count ?? 0;
      if (n > 0) {
        toast.success("Added to campaign");
        mutateEnrollments();
        globalMutate(
          type === "whatsapp" 
            ? `whatsapp-enrollments-${workspaceId}-${sequenceId}`
            : `sequence-enrollments-${workspaceId}-${sequenceId}`
        );
        globalMutate(
          `sequence-enrollments-${workspaceId}-${sequenceId}-preview`,
        );
        globalMutate(`email-sequence-${workspaceId}-${sequenceId}`);
        globalMutate(`seq-enrolled-modal-${workspaceId}-${sequenceId}`);
      } else {
        toast.error(
          "Could not add (already in campaign, missing consent, or ineligible)",
        );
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
      <p className="text-sm text-muted-foreground">
        You don’t have permission to add leads to this campaign.
      </p>
    );
  }

  return (
    <div className="space-y-2.5">
      <div className="relative">
        <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
        <Input
          className="pl-8"
          placeholder="Search by name or email…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Search contacts to add"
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
            No matching contacts to add.
          </p>
        ) : (
          <ul className="divide-y rounded-lg border">
            {searchHits.map((lead) => (
              <li
                key={lead.id}
                className="flex items-center justify-between gap-3 px-3 py-2"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium truncate">
                    {leadLabel(lead)}
                  </p>
                  <p className="text-xs text-muted-foreground truncate">
                    {lead.email || "No email"}
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="shrink-0 gap-1"
                  disabled={enrollingId === lead.id}
                  onClick={() => enrollLead(lead.id)}
                >
                  <Plus className="h-3.5 w-3.5" />
                  {enrollingId === lead.id ? "Adding…" : "Add"}
                </Button>
              </li>
            ))}
          </ul>
        )
      ) : null}
      <p className="text-xs text-muted-foreground">
        Need a spreadsheet?{" "}
        <Link
          href={contactsHref}
          className="font-medium text-foreground underline underline-offset-2"
        >
          Import CSV in Contacts
        </Link>
        , then search here.
      </p>
    </div>
  );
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
        status === "removed" && "bg-muted text-muted-foreground",
        !["active", "replied", "bounced", "completed", "removed"].includes(
          status,
        ) && "bg-muted text-muted-foreground",
      )}
    >
      {status || "—"}
    </span>
  );
}

function mutateEnrollmentCaches(workspaceId, sequenceId) {
  globalMutate(`sequence-enrollments-${workspaceId}-${sequenceId}`);
  globalMutate(`sequence-enrollments-${workspaceId}-${sequenceId}-preview`);
  globalMutate(`email-sequence-${workspaceId}-${sequenceId}`);
  globalMutate(`seq-enrolled-modal-${workspaceId}-${sequenceId}`);
  globalMutate(`seq-matching-modal-${workspaceId}-${sequenceId}`);
}

function EnrolledLeadsTable({
  rows,
  emptyMessage,
  canManage = false,
  selectedIds = null,
  onToggleRow = null,
  onToggleAll = null,
  onRemoveOne = null,
  removingId = null,
}) {
  const selectable = Boolean(canManage && onToggleRow);
  const allSelected =
    selectable &&
    rows.length > 0 &&
    rows.every((row) => selectedIds?.has(String(row.id)));
  const colSpan = selectable ? 5 : 3;

  return (
    <SettingsEntityTableShell className="border-0 shadow-none rounded-none">
      <TableHeader>
        <TableRow>
          {selectable ? (
            <SettingsEntityTableHead className="w-10">
              <Checkbox
                checked={allSelected}
                onCheckedChange={(checked) =>
                  onToggleAll?.(Boolean(checked), rows)
                }
                aria-label="Select all on this page"
              />
            </SettingsEntityTableHead>
          ) : null}
          <SettingsEntityTableHead>Lead</SettingsEntityTableHead>
          <SettingsEntityTableHead>Status</SettingsEntityTableHead>
          <SettingsEntityTableHead>Step</SettingsEntityTableHead>
          {selectable ? (
            <SettingsEntityTableHead className="w-12 text-right">
              <span className="sr-only">Remove</span>
            </SettingsEntityTableHead>
          ) : null}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.length === 0 ? (
          <SettingsEntityEmptyRow colSpan={colSpan} message={emptyMessage} />
        ) : (
          rows.map((row) => {
            const id = String(row.id);
            const checked = Boolean(selectedIds?.has(id));
            return (
              <TableRow key={row.id}>
                {selectable ? (
                  <SettingsEntityTableCell>
                    <Checkbox
                      checked={checked}
                      onCheckedChange={(value) =>
                        onToggleRow?.(id, Boolean(value))
                      }
                      aria-label={`Select ${row.lead_name || row.lead_email || "lead"}`}
                    />
                  </SettingsEntityTableCell>
                ) : null}
                <SettingsEntityTableCell>
                  <div className="min-w-0">
                    <p className="truncate font-medium">
                      {row.lead_name || "—"}
                    </p>
                    <p className="truncate text-xs text-muted-foreground">
                      {row.lead_email || ""}
                    </p>
                  </div>
                </SettingsEntityTableCell>
                <SettingsEntityTableCell>
                  {enrollmentStatusBadge(row.status)}
                </SettingsEntityTableCell>
                <SettingsEntityTableCell>
                  {row.current_step_order ?? "—"}
                </SettingsEntityTableCell>
                {selectable ? (
                  <SettingsEntityTableCell className="text-right">
                    <button
                      type="button"
                      className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-50"
                      disabled={removingId === id}
                      title="Remove from campaign"
                      onClick={() => onRemoveOne?.(row)}
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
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

function MatchingLeadsTable({
  rows,
  emptyMessage,
  selectedIds = null,
  onToggleRow = null,
  onToggleAll = null,
}) {
  const selectable = Boolean(onToggleRow);
  const allSelected =
    selectable &&
    rows.length > 0 &&
    rows.every((lead) => selectedIds?.has(String(lead.id)));
  const colSpan = selectable ? 3 : 2;

  return (
    <SettingsEntityTableShell className="border-0 shadow-none rounded-none">
      <TableHeader>
        <TableRow>
          {selectable ? (
            <SettingsEntityTableHead className="w-10">
              <Checkbox
                checked={allSelected}
                onCheckedChange={(checked) =>
                  onToggleAll?.(Boolean(checked), rows)
                }
                aria-label="Select all on this page"
              />
            </SettingsEntityTableHead>
          ) : null}
          <SettingsEntityTableHead>Lead</SettingsEntityTableHead>
          <SettingsEntityTableHead>Company</SettingsEntityTableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.length === 0 ? (
          <SettingsEntityEmptyRow colSpan={colSpan} message={emptyMessage} />
        ) : (
          rows.map((lead) => {
            const id = String(lead.id);
            const checked = Boolean(selectedIds?.has(id));
            return (
              <TableRow key={lead.id}>
                {selectable ? (
                  <SettingsEntityTableCell>
                    <Checkbox
                      checked={checked}
                      onCheckedChange={(value) =>
                        onToggleRow?.(id, Boolean(value))
                      }
                      aria-label={`Select ${lead.display_name || lead.email || "lead"}`}
                    />
                  </SettingsEntityTableCell>
                ) : null}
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
              </TableRow>
            );
          })
        )}
      </TableBody>
    </SettingsEntityTableShell>
  );
}

function MatchingLeadsModal({
  open,
  onOpenChange,
  workspaceId,
  sequenceId,
  title,
  requireConsent = true,
}) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);

  useEffect(() => {
    if (open) setPage(1);
  }, [open]);

  const offset = (page - 1) * pageSize;
  const { data, isLoading, isValidating, error } = useSWR(
    open && workspaceId && sequenceId
      ? ["seq-matching-modal", workspaceId, sequenceId, page, requireConsent, pageSize]
      : null,
    ([, wsId, seqId, pageNum, consent]) =>
      apiClient.previewSequenceAudience(wsId, seqId, {
        sample_size: pageSize,
        offset: (pageNum - 1) * pageSize,
        require_consent: consent,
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
  canManage = false,
}) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [removingId, setRemovingId] = useState(null);
  const [bulkRemoving, setBulkRemoving] = useState(false);

  useEffect(() => {
    if (open) {
      setPage(1);
      setSelectedIds(new Set());
    }
  }, [open]);

  const offset = (page - 1) * pageSize;
  const { data, isLoading, isValidating, error, mutate } = useSWR(
    open && workspaceId && sequenceId
      ? ["seq-enrolled-modal", workspaceId, sequenceId, page, pageSize]
      : null,
    ([, wsId, seqId, pageNum]) =>
      apiClient.getSequenceEnrollments(wsId, seqId, {
        limit: pageSize,
        offset: (pageNum - 1) * pageSize,
      }),
  );
  const dataMatchesPage =
    data != null &&
    (data.offset == null || Number(data.offset) === offset);
  const rows = useMemo(() => {
    if (!dataMatchesPage) return [];
    if (Array.isArray(data)) return data;
    return data?.results || [];
  }, [data, dataMatchesPage]);
  const total = data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const rangeStart = total === 0 || !dataMatchesPage ? 0 : offset + 1;
  const rangeEnd = !dataMatchesPage
    ? 0
    : Math.min(offset + rows.length, total);
  const showLoader = (isLoading || isValidating) && !dataMatchesPage;

  const refreshAfterRemove = async () => {
    await mutate();
    mutateEnrollmentCaches(workspaceId, sequenceId);
  };

  const removeOne = async (row) => {
    if (!canManage) return;
    const id = String(row.id);
    setRemovingId(id);
    try {
      await apiClient.removeSequenceEnrollments(workspaceId, sequenceId, {
        enrollment_ids: [row.id],
      });
      toast.success("Removed from campaign");
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
      await refreshAfterRemove();
    } catch (err) {
      toast.error(err?.message || "Could not remove");
    } finally {
      setRemovingId(null);
    }
  };

  const removeSelected = async () => {
    if (!canManage || selectedIds.size === 0) return;
    setBulkRemoving(true);
    try {
      const result = await apiClient.removeSequenceEnrollments(
        workspaceId,
        sequenceId,
        { enrollment_ids: Array.from(selectedIds) },
      );
      const n = result?.removed_count ?? selectedIds.size;
      toast.success(
        `Removed ${n} lead${n === 1 ? "" : "s"} from campaign`,
      );
      setSelectedIds(new Set());
      await refreshAfterRemove();
    } catch (err) {
      toast.error(err?.message || "Could not remove");
    } finally {
      setBulkRemoving(false);
    }
  };

  const removeAllActive = async () => {
    if (!canManage) return;
    if (
      !window.confirm(
        `Remove all active leads from this campaign? They will stop receiving emails.`,
      )
    ) {
      return;
    }
    setBulkRemoving(true);
    try {
      const result = await apiClient.removeSequenceEnrollments(
        workspaceId,
        sequenceId,
        { remove_all_active: true },
      );
      const n = result?.removed_count ?? 0;
      toast.success(
        `Removed ${n} lead${n === 1 ? "" : "s"} from campaign`,
      );
      setSelectedIds(new Set());
      await refreshAfterRemove();
    } catch (err) {
      toast.error(err?.message || "Could not remove");
    } finally {
      setBulkRemoving(false);
    }
  };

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
                : `${total} total · page ${page} of ${totalPages}`}
          </DialogDescription>
        </DialogHeader>
        {canManage && (selectedIds.size > 0 || total > 0) ? (
          <div className="flex flex-wrap items-center gap-2 border-b px-4 py-2">
            {selectedIds.size > 0 ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={bulkRemoving}
                className="gap-1.5"
                onClick={removeSelected}
              >
                <Trash2 className="h-3.5 w-3.5" />
                {bulkRemoving
                  ? "Removing…"
                  : `Remove selected (${selectedIds.size})`}
              </Button>
            ) : null}
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={bulkRemoving || total < 1}
              className="gap-1.5 text-muted-foreground"
              onClick={removeAllActive}
            >
              Remove all active
            </Button>
          </div>
        ) : null}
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
              canManage={canManage}
              selectedIds={selectedIds}
              onToggleRow={(id, checked) => {
                setSelectedIds((prev) => {
                  const next = new Set(prev);
                  if (checked) next.add(id);
                  else next.delete(id);
                  return next;
                });
              }}
              onToggleAll={(checked, pageRows) => {
                setSelectedIds((prev) => {
                  const next = new Set(prev);
                  for (const row of pageRows) {
                    const id = String(row.id);
                    if (checked) next.add(id);
                    else next.delete(id);
                  }
                  return next;
                });
              }}
              onRemoveOne={removeOne}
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
  onEnrollSelected,
  enrollingAudience,
  onContinueToSequence,
  manualAddSlot = null,
  optionsSlot = null,
}) {
  const sequenceId = sequence?.id;
  const hasEnabledStep = (sequence?.steps || []).some(
    (step) => step.is_enabled !== false,
  );
  const [matchingModalOpen, setMatchingModalOpen] = useState(false);
  const [enrolledModalOpen, setEnrolledModalOpen] = useState(false);
  const [matchSelectedIds, setMatchSelectedIds] = useState(() => new Set());
  const [enrollSelectedIds, setEnrollSelectedIds] = useState(() => new Set());
  const [removingId, setRemovingId] = useState(null);
  const [bulkRemoving, setBulkRemoving] = useState(false);
  const [addingSelected, setAddingSelected] = useState(false);

  const enrollKey =
    workspaceId && sequenceId
      ? `sequence-enrollments-${workspaceId}-${sequenceId}-preview`
      : null;
  const { data: enrollData, mutate: mutateEnrollPreview } = useSWR(
    enrollKey,
    () =>
      apiClient.getSequenceEnrollments(workspaceId, sequenceId, {
        limit: PEOPLE_PREVIEW_LIMIT,
      }),
    { refreshInterval: 30000 },
  );
  const enrollments = useMemo(() => {
    if (Array.isArray(enrollData)) return enrollData;
    return enrollData?.results || [];
  }, [enrollData]);

  const sample = (audiencePreview?.sample || []).slice(0, PEOPLE_PREVIEW_LIMIT);
  const matchCount = audiencePreview?.count ?? 0;
  const enrolledCount =
    Number(sequence?.enrollment_count) ||
    Number(enrollData?.total) ||
    enrollments.length ||
    0;
  const remainingToEnroll = Math.max(0, matchCount - enrolledCount);
  const isList = entryMode === "list";
  const isManual = entryMode === "manual";
  const isAutomatic = entryMode === "automatic";
  const contactsHref = workspacePath(workspaceId, "/leads");
  const emptyEnrolledMessage =
    isManual
      ? "No one yet — search above to add people."
      : isList
        ? "No one in this campaign yet. Select matching people and add them."
        : "No one yet — people appear when the trigger fires after you Activate.";

  useEffect(() => {
    setMatchSelectedIds(new Set());
  }, [sequenceId, matchCount]);

  const refreshAfterRemove = async () => {
    await mutateEnrollPreview();
    mutateEnrollmentCaches(workspaceId, sequenceId);
  };

  const removeOne = async (row) => {
    if (!canManage) return;
    const id = String(row.id);
    setRemovingId(id);
    try {
      await apiClient.removeSequenceEnrollments(workspaceId, sequenceId, {
        enrollment_ids: [row.id],
      });
      toast.success("Removed from campaign");
      setEnrollSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
      await refreshAfterRemove();
    } catch (err) {
      toast.error(err?.message || "Could not remove");
    } finally {
      setRemovingId(null);
    }
  };

  const removeSelected = async () => {
    if (!canManage || enrollSelectedIds.size === 0) return;
    setBulkRemoving(true);
    try {
      const result = await apiClient.removeSequenceEnrollments(
        workspaceId,
        sequenceId,
        { enrollment_ids: Array.from(enrollSelectedIds) },
      );
      const n = result?.removed_count ?? enrollSelectedIds.size;
      toast.success(`Removed ${n} lead${n === 1 ? "" : "s"} from campaign`);
      setEnrollSelectedIds(new Set());
      await refreshAfterRemove();
    } catch (err) {
      toast.error(err?.message || "Could not remove");
    } finally {
      setBulkRemoving(false);
    }
  };

  const addSelectedMatching = async () => {
    if (!canManage || matchSelectedIds.size === 0 || !onEnrollSelected) return;
    setAddingSelected(true);
    try {
      await onEnrollSelected(Array.from(matchSelectedIds));
      setMatchSelectedIds(new Set());
      await mutateEnrollPreview();
    } finally {
      setAddingSelected(false);
    }
  };

  const enrollTableProps = {
    canManage,
    selectedIds: enrollSelectedIds,
    onToggleRow: (id, checked) => {
      setEnrollSelectedIds((prev) => {
        const next = new Set(prev);
        if (checked) next.add(id);
        else next.delete(id);
        return next;
      });
    },
    onToggleAll: (checked, pageRows) => {
      setEnrollSelectedIds((prev) => {
        const next = new Set(prev);
        for (const row of pageRows) {
          const id = String(row.id);
          if (checked) next.add(id);
          else next.delete(id);
        }
        return next;
      });
    },
    onRemoveOne: removeOne,
    removingId,
  };

  const campaignRoster = (
    <div className="overflow-hidden rounded-lg border bg-card">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2">
        <p className="text-sm font-medium">
          {isAutomatic ? "In this campaign so far" : "In this campaign"}
        </p>
        <p className="text-xs text-muted-foreground tabular-nums">
          {enrolledCount} lead{enrolledCount === 1 ? "" : "s"}
        </p>
      </div>
      {canManage && enrollSelectedIds.size > 0 ? (
        <div className="border-b px-3 py-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={bulkRemoving}
            className="gap-1.5"
            onClick={removeSelected}
          >
            <Trash2 className="h-3.5 w-3.5" />
            {bulkRemoving
              ? "Removing…"
              : `Remove selected (${enrollSelectedIds.size})`}
          </Button>
        </div>
      ) : null}
      {enrolledCount === 0 ? (
        <p className="px-3 py-5 text-sm text-muted-foreground">
          {emptyEnrolledMessage}
        </p>
      ) : (
        <EnrolledLeadsTable
          rows={enrollments}
          emptyMessage={emptyEnrolledMessage}
          {...enrollTableProps}
        />
      )}
      {enrolledCount > enrollments.length ? (
        <div className="border-t px-3 py-2 text-center">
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
  );

  return (
    <div className="space-y-4 border-t pt-4">
      {isList ? (
        <div className="space-y-3">
          {optionsSlot}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-sm font-medium tabular-nums">
                {loadingAudience
                  ? "Counting matches…"
                  : `${matchCount} matching`}
                {!loadingAudience && remainingToEnroll > 0 ? (
                  <span className="ml-1.5 text-xs font-normal text-amber-700">
                    · {remainingToEnroll} not added yet
                  </span>
                ) : null}
              </p>
            </div>
            {canManage ? (
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={
                    addingSelected ||
                    enrollingAudience ||
                    matchSelectedIds.size < 1
                  }
                  onClick={addSelectedMatching}
                >
                  {addingSelected
                    ? "Adding…"
                    : `Add selected (${matchSelectedIds.size})`}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={
                    enrollingAudience || addingSelected || matchCount < 1
                  }
                  onClick={onEnrollAudience}
                >
                  {enrollingAudience
                    ? "Adding…"
                    : remainingToEnroll > 0
                      ? `Add all (${remainingToEnroll})`
                      : "Add all matching"}
                </Button>
              </div>
            ) : null}
          </div>

          <div className="overflow-hidden rounded-lg border bg-card">
            {loadingAudience ? (
              <div className="px-3 py-6">
                <InlineLoader />
              </div>
            ) : (
              <MatchingLeadsTable
                rows={sample}
                emptyMessage="No leads match this audience."
                selectedIds={canManage ? matchSelectedIds : null}
                onToggleRow={
                  canManage
                    ? (id, checked) => {
                        setMatchSelectedIds((prev) => {
                          const next = new Set(prev);
                          if (checked) next.add(id);
                          else next.delete(id);
                          return next;
                        });
                      }
                    : null
                }
                onToggleAll={
                  canManage
                    ? (checked, pageRows) => {
                        setMatchSelectedIds((prev) => {
                          const next = new Set(prev);
                          for (const lead of pageRows) {
                            const id = String(lead.id);
                            if (checked) next.add(id);
                            else next.delete(id);
                          }
                          return next;
                        });
                      }
                    : null
                }
              />
            )}
            {!loadingAudience && matchCount > sample.length ? (
              <div className="border-t px-3 py-2 text-center">
                <button
                  type="button"
                  className="text-sm font-medium underline-offset-4 hover:underline"
                  onClick={() => setMatchingModalOpen(true)}
                >
                  View all matching ({matchCount})
                </button>
              </div>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            {!hasEnabledStep ? (
              <span>
                Emails start after you add a Sequence step and Activate.
                {onContinueToSequence ? (
                  <>
                    {" "}
                    <button
                      type="button"
                      className="font-medium text-foreground underline underline-offset-2"
                      onClick={onContinueToSequence}
                    >
                      Go to Sequence
                    </button>
                  </>
                ) : null}
              </span>
            ) : null}
            {canManage ? (
              <Link
                href={contactsHref}
                className="font-medium text-foreground underline-offset-2 hover:underline"
              >
                Open Contacts
              </Link>
            ) : null}
          </div>

          {campaignRoster}
        </div>
      ) : null}

      {isManual ? (
        <div className="space-y-3">
          {optionsSlot}
          <div className="space-y-2">
            <div>
              <p className="text-sm font-medium">Add people</p>
              <p className="text-xs text-muted-foreground mt-0.5">
                Search and add contacts. Only people you add join this campaign.
              </p>
            </div>
            {manualAddSlot}
          </div>
          {campaignRoster}
        </div>
      ) : null}

      {isAutomatic ? (
        <div className="space-y-3">
          {optionsSlot}
          {enrolledCount === 0 ? (
            <p className="rounded-lg border border-dashed bg-muted/20 px-3 py-3 text-sm text-muted-foreground">
              {emptyEnrolledMessage}
            </p>
          ) : (
            campaignRoster
          )}
        </div>
      ) : null}

      <MatchingLeadsModal
        open={matchingModalOpen}
        onOpenChange={setMatchingModalOpen}
        workspaceId={workspaceId}
        sequenceId={sequenceId}
        title="All matching contacts"
        requireConsent={sequence?.require_consent !== false}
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

export function SequenceEntryPanel({
  type = "email",
  sequence,
  workspaceId,
  userId = null,
  canManage,
  events = [],
  statuses = [],
  onSaveSequence,
  onContinueToSequence,
}) {
  const [enrolling, setEnrolling] = useState(false);
  const entryMode = getEntryMode(sequence?.trigger_type);
  const isAudience = entryMode === "list";
  const isManual = entryMode === "manual";
  const isAutomatic = entryMode === "automatic";
  const conditions = sequence?.trigger_conditions || {};
  const narrowingActive = hasAudienceNarrowing(conditions);
  const [narrowOpen, setNarrowOpen] = useState(narrowingActive);

  useEffect(() => {
    setNarrowOpen(narrowingActive);
  }, [narrowingActive, sequence?.id]);

  // List mode needs a matching preview. Automatic enrolls on trigger — skip it.
  // require_consent is part of the key and the request: the toggle updates the
  // client before the sequence PATCH commits, and the preview must follow it.
  const requireConsent = sequence?.require_consent !== false;
  const audiencePreviewKey =
    workspaceId && sequence?.id && isAudience
      ? [
          "seq-audience-preview",
          workspaceId,
          sequence.id,
          JSON.stringify(sequence.trigger_conditions || {}),
          requireConsent,
        ]
      : null;

  const {
    data: audiencePreview,
    isLoading: loadingAudience,
    isValidating: validatingAudience,
    mutate: mutatePreview,
  } = useSWR(
    audiencePreviewKey,
    ([, wsId, seqId, , consent]) =>
      type === "whatsapp"
        ? apiClient.previewWhatsAppCampaignAudience(wsId, seqId, {
            sample_size: PEOPLE_PREVIEW_LIMIT,
          })
        : apiClient.previewSequenceAudience(wsId, seqId, {
            sample_size: PEOPLE_PREVIEW_LIMIT,
            require_consent: consent,
          }),
    { keepPreviousData: true },
  );
  // The previous page of leads stays mounted while this request runs.
  // Hide it when it was filtered with the other consent flag.
  const audiencePreviewStale =
    isAudience &&
    validatingAudience &&
    audiencePreview?.require_consent != null &&
    Boolean(audiencePreview.require_consent) !== requireConsent;

  const setEntryMode = (modeId) => {
    if (!canManage) return;
    const nextType = defaultTriggerForMode(modeId, sequence?.trigger_type, type);
    if (nextType === sequence?.trigger_type) return;
    if (modeId === "list") {
      // Opt-in sync only — never auto-enroll just because the mode changed.
      onSaveSequence({
        trigger_type: nextType,
        trigger_conditions: {
          ...conditions,
          audience_sync: false,
        },
      });
      return;
    }
    onSaveSequence({ trigger_type: nextType });
  };

  const saveTriggerConditions = (next) => {
    onSaveSequence({
      trigger_conditions: preserveExitOnRegistration(conditions, next),
    });
  };

  const setNarrowing = (open) => {
    setNarrowOpen(open);
  };

  const clearAudienceNarrowing = () => {
    setNarrowOpen(false);
    if (narrowingActive) {
      onSaveSequence({ trigger_conditions: exitOnlyConditions(conditions) });
    }
  };

  const enrollAudience = async () => {
    if (!canManage || !workspaceId || !sequence?.id) return;
    setEnrolling(true);
    try {
      const filter = {
        ...(sequence.trigger_conditions || {}),
        audience_sync: isAudienceSyncEnabled(sequence.trigger_conditions),
      };
      const result =
        type === "whatsapp"
          ? await apiClient.enrollWhatsAppCampaignAudience(
              workspaceId,
              sequence.id,
              {
                audience_filter: filter,
                audience_sync: filter.audience_sync,
              },
            )
          : await apiClient.enrollSequenceAudience(workspaceId, sequence.id, {
              audience_filter: filter,
              audience_sync: filter.audience_sync,
            });
      const n = result?.enrolled_count ?? result?.enrolled?.length ?? 0;
      const skipped = result?.skipped_count ?? result?.skipped?.length ?? 0;
      toast.success(
        `Added ${n} lead${n === 1 ? "" : "s"}` +
          (skipped ? ` (${skipped} already in campaign, missing phone/email, or skipped)` : "") +
          (result?.truncated ? " — audience truncated at limit" : ""),
      );
      mutatePreview();
      globalMutate(
        type === "whatsapp" 
          ? `whatsapp-enrollments-${workspaceId}-${sequence.id}`
          : `sequence-enrollments-${workspaceId}-${sequence.id}`
      );
      globalMutate(
        `sequence-enrollments-${workspaceId}-${sequence.id}-preview`,
      );
      globalMutate(`email-sequence-${workspaceId}-${sequence.id}`);
      globalMutate(`seq-enrolled-modal-${workspaceId}-${sequence.id}`);
      mutateEnrollmentCaches(workspaceId, sequence.id);
      globalMutate(`seq-matching-modal-${workspaceId}-${sequence.id}`);
    } catch (err) {
      toast.error(err?.message || "Failed to add audience");
    } finally {
      setEnrolling(false);
    }
  };

  const enrollSelectedLeads = async (leadIds) => {
    if (!canManage || !workspaceId || !sequence?.id || !leadIds?.length) return;
    try {
      const result = await apiClient.enrollLeadsInSequence(
        workspaceId,
        sequence.id,
        leadIds,
      );
      const n = result?.enrolled?.length ?? result?.enrolled_count ?? 0;
      const skipped = result?.skipped?.length ?? result?.skipped_count ?? 0;
      if (n > 0) {
        toast.success(
          `Added ${n} lead${n === 1 ? "" : "s"}` +
            (skipped ? ` (${skipped} already in campaign or skipped)` : ""),
        );
      } else {
        toast.error(
          "Could not add (already in campaign, missing consent, or ineligible)",
        );
      }
      mutatePreview();
      mutateEnrollmentCaches(workspaceId, sequence.id);
    } catch (err) {
      toast.error(err?.message || "Failed to add selected people");
      throw err;
    }
  };

  if (!sequence) return <InlineLoader />;

  const consentSwitch = (
    <div className="flex items-center gap-2">
      <Switch
        id="seq-require-consent-entry"
        checked={sequence.require_consent !== false}
        disabled={!canManage}
        onCheckedChange={(checked) =>
          onSaveSequence({ require_consent: checked })
        }
      />
      <Label htmlFor="seq-require-consent-entry" className="text-sm font-normal">
        Only leads who gave marketing consent
      </Label>
    </div>
  );

  const exitOnRegSwitch =
    isAutomatic && sequence.trigger_type !== "event_registration" ? (
      <div className="flex items-center gap-2">
        <Switch
          id="seq-exit-on-registration-entry"
          checked={
            conditions.exit_on_registration !== undefined
              ? Boolean(conditions.exit_on_registration)
              : EXIT_ON_REG_DEFAULT_TRIGGERS.has(sequence.trigger_type)
          }
          disabled={!canManage}
          onCheckedChange={(checked) =>
            onSaveSequence({
              trigger_conditions: {
                ...conditions,
                exit_on_registration: checked,
              },
            })
          }
        />
        <Label
          htmlFor="seq-exit-on-registration-entry"
          className="text-sm font-normal"
        >
          Exit this sequence when the lead registers for the event
        </Label>
      </div>
    ) : null;

  return (
    <div className="mx-auto space-y-4">
      <div>
        <h2 className="text-base font-semibold">Audience</h2>
        <p className="text-sm text-muted-foreground mt-0.5">
          Choose who joins this campaign. Confirmations and reminders stay on
          the event or form.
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
        {/* <p className="text-xs text-muted-foreground">
          {ENTRY_MODES.find((m) => m.id === entryMode)?.description}
        </p> */}
      </div>

      {isAutomatic && type !== "whatsapp" ? (
        <div className="rounded-xl border bg-card p-4 space-y-4">
          <div>
            <h3 className="text-sm font-semibold">Join rules</h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              Choose what adds someone. Everyone who hits that trigger can join
              unless you narrow it.
            </p>
          </div>

          <div className="space-y-2">
            <Label>Start when</Label>
            <Select
              value={
                AUTO_TRIGGER_TYPES.has(sequence.trigger_type)
                  ? sequence.trigger_type
                  : "lead_created"
              }
              onValueChange={(v) => onSaveSequence({ trigger_type: v })}
              disabled={!canManage}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {AUTO_TRIGGER_OPTIONS.map((o) => (
                  <SelectItem key={o.value} value={o.value}>
                    {o.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">
              New matches join after you Activate — existing contacts are not
              added retroactively.
            </p>
          </div>

          {sequence.trigger_type === "event_followup" ? (
            <p className="text-xs text-muted-foreground rounded-md bg-muted/40 px-3 py-2">
              Scope to specific events so you do not overlap a general
              lead-captured sequence. By default this drip stops when the lead
              registers.
            </p>
          ) : null}
          {sequence.trigger_type === "event_registration" ? (
            <p className="text-xs text-muted-foreground rounded-md bg-muted/40 px-3 py-2">
              Runs after registration is confirmed. Transactional confirmation
              still sends separately.
            </p>
          ) : null}

          <Collapsible open={narrowOpen} onOpenChange={setNarrowing}>
            <div className="rounded-md border">
              <CollapsibleTrigger asChild>
                <button
                  type="button"
                  className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium">Narrow who can join</p>
                    <p className="text-xs text-muted-foreground">
                      {narrowingActive
                        ? conditions.view_title
                          ? `Using: ${conditions.view_title}`
                          : "Custom filters applied"
                        : "Optional — off means everyone on this trigger"}
                    </p>
                  </div>
                  <ChevronDown
                    className={cn(
                      "h-4 w-4 shrink-0 text-muted-foreground transition-transform",
                      narrowOpen && "rotate-180",
                    )}
                  />
                </button>
              </CollapsibleTrigger>
              <CollapsibleContent>
                <div className="space-y-3 border-t px-3 py-3">
                  <CampaignAudienceFilter
                    value={conditions}
                    onChange={saveTriggerConditions}
                    events={events}
                    statuses={statuses}
                    hideConsent
                    workspaceId={workspaceId}
                    userId={userId}
                    disabled={!canManage}
                    prioritizeViews
                  />
                  {canManage && narrowingActive ? (
                    <button
                      type="button"
                      className="text-xs font-medium text-muted-foreground underline-offset-2 hover:underline"
                      onClick={clearAudienceNarrowing}
                    >
                      Clear filters — allow everyone on this trigger
                    </button>
                  ) : null}
                </div>
              </CollapsibleContent>
            </div>
          </Collapsible>

          <div className="flex flex-col gap-2.5 border-t pt-3">
            {consentSwitch}
            {exitOnRegSwitch}
          </div>
        </div>
      ) : null}

      {isAudience ? (
        <div className="space-y-2.5">
          <div className="space-y-1.5">
            <Label>Who matches</Label>
            <CampaignAudienceFilter
              value={conditions}
              onChange={saveTriggerConditions}
              events={events}
              statuses={statuses}
              hideConsent
              workspaceId={workspaceId}
              userId={userId}
              disabled={!canManage}
              viewsOnly
            />
          </div>
          <div className="flex flex-col gap-2.5">
            <div className="flex items-center gap-2">
              <Switch
                id="seq-audience-sync"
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
              <Label
                htmlFor="seq-audience-sync"
                className="text-sm font-normal"
              >
                Keep in sync while Active
              </Label>
            </div>
            {consentSwitch}
          </div>
        </div>
      ) : null}

      <PeopleSection
        workspaceId={workspaceId}
        sequence={sequence}
        canManage={canManage}
        entryMode={entryMode}
        audiencePreview={audiencePreview}
        loadingAudience={loadingAudience || audiencePreviewStale}
        onEnrollAudience={enrollAudience}
        onEnrollSelected={enrollSelectedLeads}
        enrollingAudience={enrolling}
        onContinueToSequence={onContinueToSequence}
        optionsSlot={isManual ? consentSwitch : null}
        manualAddSlot={
          isManual ? (
            <ManualAddLeads
              workspaceId={workspaceId}
              sequence={sequence}
              canManage={canManage}
            />
          ) : null
        }
      />

      {onContinueToSequence ? (
        <div className="flex justify-end border-t pt-3">
          <Button type="button" onClick={onContinueToSequence}>
            Continue to Sequence
          </Button>
        </div>
      ) : null}
    </div>
  );
}
