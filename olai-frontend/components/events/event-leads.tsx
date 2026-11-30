// @ts-nocheck
import { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { useRouter } from "next/router";
import { Button } from "@/components/ui/button";
import { SectionLoader } from "@/components/ui/loader";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Plus,
  Search,
  Filter,
  Download,
  Upload,
  UserPlus,
  ChevronDown,
  User,
  Loader2,
  Trash2,
  PanelRightOpen,
  ScanLine,
  Tag,
  ArrowDownUp,
} from "lucide-react";
import useSWR from "swr";
import apiClient from "@/lib/apiClient";
import { workspacePath } from "@/lib/workspacePath";
import { cn } from "@/lib/utils";
import { SortDropdown } from "@/components/ui/sort-dropdown";
import { SortableTableHead } from "@/components/ui/sortable-table-head";
import {
  LEAD_SORT_OPTIONS,
  LEADS_DESC_FIRST_FIELDS,
} from "@/lib/leads-sort-options";
import { useListOrdering } from "@/hooks/useListOrdering";
import { UserAvatar } from "@/components/ui/user-avatar";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { LeadsColumnSettingsPopover } from "@/components/leads/LeadsColumnSettingsPopover";
import { ConditionFilterBar } from "@/components/filters/ConditionFilterBar";
import { renderLeadTableCell } from "@/components/leads/renderLeadTableCell";
import {
  LEAD_CONDITION_FIELDS,
  conditionsToQueryParams,
  defaultOperatorForType,
  operatorNeedsValue,
  type FilterCondition,
} from "@/lib/filters";
import { LEAD_SOURCE_FILTER_OPTIONS } from "@/lib/leadSource";
import {
  buildEventLeadTableColumns,
  buildVisibleEventLeadColumns,
  defaultEventLeadColumnState,
  deselectOptionalEventLeadColumns,
  loadEventLeadColumnState,
  mergeEventLeadColumnState,
  saveEventLeadColumnState,
  selectAllEventLeadColumns,
  toggleEventLeadColumnVisibility,
} from "@/lib/event-leads-table-columns";
import BulkImportModal from "@/components/leads/BulkImportModal";
import {
  IndividualContactsLimitDialog,
  useIndividualContactsLimit,
} from "@/components/leads/IndividualContactsLimitDialog";
import BulkCardScanModal from "@/components/leads/BulkCardScanModal";
import LeadQuickSummarySheet, {
  leadQuickSummaryName,
  type LeadQuickSummary,
} from "@/components/leads/lead-quick-summary-sheet";
import LeadNotesSheet, {
  type LeadNotesSheetLead,
} from "@/components/leads/lead-notes-sheet";
import {
  LeadNotesTableCell,
  type LeadNotesPreview,
} from "@/components/leads/LeadNotesTableCell";
import toast from "react-hot-toast";
import {
  applyPersistedLeadEnrichment,
  enrichSavedLeadContact,
  hasLeadContactValue,
} from "@/lib/leadContactEnrich";
import { useLeadStatuses } from "@/hooks/useLeadStatuses";
import {
  buildLeadExportParams,
  downloadAllMatchingLeadsCsv,
  downloadSelectedLeadsCsv,
} from "@/lib/leads-csv-export";
import {
  DEFAULT_PAGE_SIZE,
  TableListPagination,
} from "@/components/ui/table-list-pagination";
import {
  LEAD_TABLE_CHECKBOX_CLASS,
  LEAD_TABLE_SELECTED_ROW_BG,
} from "@/lib/leads-table-layout";
import {
  EventMetricGrid,
  EventMetricTile,
  EventTabSection,
  EventTabToolbar,
} from "@/components/events/event-tab-ui";
import {
  HiOutlineChartBar,
  HiOutlineCheckBadge,
  HiOutlineFire,
  HiOutlineIdentification,
  HiOutlineUserGroup,
  HiOutlineCalendarDays,
} from "react-icons/hi2";
import { isOwnedEvent } from "@/lib/eventCreateFlow";
interface EventLeadsProps {
  eventId: string;
  workspaceId: string;
  event?: { custom_fields_data?: Record<string, unknown> } | null;
  permissions?: {
    canCreate: boolean;
    canView: boolean;
    canEdit: boolean;
    canDelete: boolean;
  }
}


export default function EventLeads({
  eventId,
  workspaceId,
  event,
  permissions,
}: EventLeadsProps) {
  const router = useRouter();
  const { statuses, statusMap } = useLeadStatuses(workspaceId);
  const [leads, setLeads] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const [totalCount, setTotalCount] = useState(0);
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [conditionFilters, setConditionFilters] = useState<FilterCondition[]>([]);
  const [ordering, setOrdering] = useState("display_name");
  const sortToggleOptions = useMemo(
    () => ({
      defaultOrdering: "display_name",
      descFirstFields: LEADS_DESC_FIRST_FIELDS,
    }),
    [],
  );
  const { sortField, sortDirection, handleSortClick } = useListOrdering(
    ordering,
    setOrdering,
    sortToggleOptions,
  );
  const [updatingStatusLeadId, setUpdatingStatusLeadId] = useState<string | null>(
    null,
  );
  const [columnState, setColumnState] = useState(() =>
    defaultEventLeadColumnState(),
  );
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [cardScanModalOpen, setCardScanModalOpen] = useState(false);
  const contactsLimit = useIndividualContactsLimit(workspaceId);
  const [selectedLeadIds, setSelectedLeadIds] = useState<string[]>([]);
  const [bulkAssigning, setBulkAssigning] = useState(false);
  const [exportingSelected, setExportingSelected] = useState(false);
  const [exportingMatching, setExportingMatching] = useState(false);
  const exporting = exportingSelected || exportingMatching;
  const [summaryLead, setSummaryLead] = useState<LeadQuickSummary | null>(null);
  const [notesLead, setNotesLead] = useState<LeadNotesSheetLead | null>(null);
  const [enrichingLeadId, setEnrichingLeadId] = useState<string | null>(null);
  const [enrichingField, setEnrichingField] = useState<"email" | "phone" | null>(
    null,
  );
  const [phonePendingLeadIds, setPhonePendingLeadIds] = useState<Set<string>>(
    () => new Set(),
  );

  const showCheckinStats = isOwnedEvent(event);

  const { data: audienceStats } = useSWR(
    workspaceId && eventId
      ? ["event-lead-audience-stats", workspaceId, eventId]
      : null,
    () =>
      apiClient.get(
        `/v1/${workspaceId}/events/${eventId}/lead-audience-stats/`,
      ),
  );

  // Registration / door check-in funnel is for hosted (owned) events only.
  const { data: checkinStats } = useSWR(
    showCheckinStats && workspaceId && eventId
      ? ["event-checkin-stats", workspaceId, eventId]
      : null,
    () =>
      apiClient.get(`/v1/${workspaceId}/events/${eventId}/checkin-stats/`),
  );

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchQuery.trim());
    }, 400);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const { data: leadCustomFieldData } = useSWR(
    workspaceId ? `custom-fields-event-leads-${workspaceId}` : null,
    () =>
      apiClient.get(`/v1/${workspaceId}/custom-fields/`, {
        params: { category: "lead" },
        silent403: true,
      }),
    { shouldRetryOnError: false, revalidateOnFocus: false, errorRetryCount: 0 },
  );

  const leadCustomFieldDefinitions = useMemo(() => {
    const raw = Array.isArray(leadCustomFieldData)
      ? leadCustomFieldData
      : leadCustomFieldData?.results || [];
    return raw
      .filter((field) => field.is_active !== false)
      .sort(
        (a, b) =>
          (a.order ?? 0) - (b.order ?? 0) ||
          String(a.label || "").localeCompare(String(b.label || "")),
      );
  }, [leadCustomFieldData]);

  const eventLeadColumns = useMemo(
    () => buildEventLeadTableColumns(leadCustomFieldDefinitions),
    [leadCustomFieldDefinitions],
  );

  const columnWorkspaceRef = useRef("");

  useEffect(() => {
    if (!workspaceId) return;
    const workspaceChanged = columnWorkspaceRef.current !== workspaceId;
    columnWorkspaceRef.current = workspaceId;
    setColumnState((prev) =>
      mergeEventLeadColumnState(
        workspaceChanged
          ? loadEventLeadColumnState(workspaceId, eventLeadColumns)
          : prev,
        eventLeadColumns,
      ),
    );
  }, [workspaceId, eventLeadColumns]);

  const persistColumnState = useCallback(
    (next) => {
      setColumnState(next);
      if (workspaceId) saveEventLeadColumnState(workspaceId, next);
    },
    [workspaceId],
  );

  const handleColumnVisibilityChange = useCallback(
    (columnId, visible) => {
      persistColumnState(
        toggleEventLeadColumnVisibility(
          columnState,
          columnId,
          visible,
          eventLeadColumns,
        ),
      );
    },
    [columnState, eventLeadColumns, persistColumnState],
  );

  const handleColumnOrderChange = useCallback(
    (nextOrder) => {
      persistColumnState({ ...columnState, order: nextOrder });
    },
    [columnState, persistColumnState],
  );

  const handleColumnLabelChange = useCallback(
    (columnId, label) => {
      const base =
        eventLeadColumns.find((c) => c.id === columnId)?.label || columnId;
      const trimmed = String(label || "").trim();
      const labels = { ...(columnState.labels || {}) };
      if (!trimmed || trimmed === base) delete labels[columnId];
      else labels[columnId] = trimmed;
      persistColumnState({ ...columnState, labels });
    },
    [columnState, eventLeadColumns, persistColumnState],
  );

  const handleSelectAllColumns = useCallback(() => {
    persistColumnState(selectAllEventLeadColumns(columnState, eventLeadColumns));
  }, [columnState, eventLeadColumns, persistColumnState]);

  const handleDeselectAllColumns = useCallback(() => {
    persistColumnState(
      deselectOptionalEventLeadColumns(columnState, eventLeadColumns),
    );
  }, [columnState, eventLeadColumns, persistColumnState]);

  const handleResetColumns = useCallback(() => {
    persistColumnState(defaultEventLeadColumnState(eventLeadColumns));
  }, [eventLeadColumns, persistColumnState]);

  const visibleColumns = useMemo(
    () =>
      buildVisibleEventLeadColumns(
        eventLeadColumns,
        columnState.visibility,
        columnState.order,
        columnState.labels || {},
      ),
    [eventLeadColumns, columnState],
  );

  const conditionFields = useMemo(() => {
    const statusOptions = statuses.map((s) => ({
      value: s.slug,
      label: s.name,
    }));
    const sourceOptions = LEAD_SOURCE_FILTER_OPTIONS.filter(
      (o) => o.value !== "all",
    ).map((o) => ({ value: o.value, label: o.label }));
    return LEAD_CONDITION_FIELDS.filter((field) => field.key !== "event").map(
      (field) => {
        if (field.key === "status") return { ...field, options: statusOptions };
        if (field.key === "source") return { ...field, options: sourceOptions };
        return field;
      },
    );
  }, [statuses]);

  const conditionFiltersKey = useMemo(
    () =>
      JSON.stringify(
        conditionFilters.map((c) => [c.field, c.operator, c.value]),
      ),
    [conditionFilters],
  );

  const appliedFlt = useMemo(() => {
    const applied = conditionFilters.filter(
      (c) =>
        !operatorNeedsValue(c.operator) ||
        Boolean(String(c.value || "").trim()),
    );
    const { flt } = conditionsToQueryParams(applied);
    return Array.isArray(flt) ? flt : [];
  }, [conditionFilters]);

  const handleConditionsChange = useCallback((next: FilterCondition[]) => {
    setConditionFilters(next);
  }, []);

  const handleAddCondition = useCallback(() => {
    const field = conditionFields[0];
    const next: FilterCondition = {
      id: `c-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      field: field?.key || "company",
      operator: field ? defaultOperatorForType(field.type) : "contains",
      value: "",
    };
    setConditionFilters((prev) => [...prev, next]);
  }, [conditionFields]);

  useEffect(() => {
    setCurrentPage(1);
  }, [eventId, debouncedSearch, ordering, conditionFiltersKey]);

  const fetchLeads = useCallback(
    async (page = currentPage) => {
      if (!eventId || !workspaceId) {
        setLeads([]);
        setTotalCount(0);
        setLoading(false);
        return;
      }
      try {
        setLoading(true);
        const params: Record<string, string | number | string[]> = {
          event_id: String(eventId),
          ordering: ordering || "display_name",
          page,
          page_size: pageSize,
        };
        if (debouncedSearch) params.search = debouncedSearch;
        if (appliedFlt.length > 0) params.flt = appliedFlt;

        const response = await apiClient.get(`/v1/${workspaceId}/leads/`, {
          params,
        });
        const data = response?.results ?? response?.data ?? response;
        const list = Array.isArray(data) ? data : [];
        const count =
          typeof response?.count === "number" ? response.count : list.length;
        const maxPage = Math.max(1, Math.ceil(count / pageSize) || 1);
        if (list.length === 0 && page > maxPage) {
          setCurrentPage(maxPage);
          return;
        }
        setLeads(list);
        setTotalCount(count);
      } catch (error) {
        console.error("Failed to fetch leads:", error);
        setLeads([]);
        setTotalCount(0);
      } finally {
        setLoading(false);
      }
    },
    [
      eventId,
      workspaceId,
      currentPage,
      pageSize,
      ordering,
      debouncedSearch,
      appliedFlt,
    ],
  );

  useEffect(() => {
    if (eventId && workspaceId) {
      void fetchLeads(currentPage);
    } else {
      setLoading(false);
    }
  }, [
    eventId,
    workspaceId,
    currentPage,
    debouncedSearch,
    ordering,
    conditionFiltersKey,
    fetchLeads,
  ]);

  const getLeadName = (lead: any) =>
    lead.display_name ||
    [lead.first_name, lead.last_name].filter(Boolean).join(" ") ||
    "Unknown";

  const navigateToLead = (lead: any) => {
    if (!permissions?.canView || !workspaceId) return;
    void router.push({
      pathname: "/events/[workspaceId]/leads/[id]",
      query: {
        workspaceId,
        id: String(lead.slug || lead.id),
        // Back on the lead page should return here (event → Leads tab), not Contacts.
        returnTo: router.asPath,
      },
    });
  };

  const goCreateLead = () => {
    if (contactsLimit.guard()) return;
    router.push(
      `${workspacePath(workspaceId, "/leads/create")}?event=${encodeURIComponent(String(eventId))}`,
    );
  };

  const handleExportAllMatching = useCallback(async () => {
    if (!workspaceId || !eventId || exportingMatching) return;
    if (totalCount === 0 && leads.length === 0) {
      toast.error("No leads to export");
      return;
    }
    setExportingMatching(true);
    try {
      const params = buildLeadExportParams({
        search: debouncedSearch,
        ordering,
        filters: {
          event_id: String(eventId),
        },
        flt: appliedFlt,
      });
      await downloadAllMatchingLeadsCsv(workspaceId, params);
      toast.success(
        totalCount > 0
          ? `Exported ${totalCount} lead(s) matching your filters`
          : "Leads exported to CSV",
      );
    } catch (error: any) {
      toast.error(error?.message || "Failed to export leads");
    } finally {
      setExportingMatching(false);
    }
  }, [
    workspaceId,
    eventId,
    exportingMatching,
    totalCount,
    leads.length,
    debouncedSearch,
    ordering,
    appliedFlt,
  ]);

  const filteredLeads = leads;

  const pageLeadIds = useMemo(
    () => filteredLeads.map((lead) => String(lead.id)),
    [filteredLeads],
  );
  const allOnPageSelected =
    pageLeadIds.length > 0 &&
    pageLeadIds.every((id) => selectedLeadIds.includes(id));
  const someOnPageSelected =
    pageLeadIds.some((id) => selectedLeadIds.includes(id)) && !allOnPageSelected;
  const showSelection = !!(permissions?.canEdit || permissions?.canDelete);
  const selectedCount = selectedLeadIds.length;

  const toggleLeadSelection = useCallback((leadId: string) => {
    setSelectedLeadIds((prev) =>
      prev.includes(leadId)
        ? prev.filter((id) => id !== leadId)
        : [...prev, leadId],
    );
  }, []);

  const toggleAllLeadsOnPage = useCallback(() => {
    setSelectedLeadIds((prev) => {
      if (allOnPageSelected) {
        return prev.filter((id) => !pageLeadIds.includes(id));
      }
      const next = new Set(prev);
      pageLeadIds.forEach((id) => next.add(id));
      return Array.from(next);
    });
  }, [allOnPageSelected, pageLeadIds]);

  const handleLeadAssigneeChange = useCallback(
    async (lead: any, userId: string | null) => {
      if (!workspaceId) return;

      const leadId = String(lead.id);
      const previousAssignee = lead.assigned_to ?? null;

      setLeads((prev) =>
        prev.map((row) =>
          String(row.id) === leadId
            ? { ...row, assigned_to: userId ? { id: userId } : null }
            : row,
        ),
      );

      try {
        const updated = await apiClient.patch(
          `/v1/${workspaceId}/leads/${lead.slug || lead.id}/`,
          { assigned_to_id: userId },
        );
        setLeads((prev) =>
          prev.map((row) =>
            String(row.id) === leadId
              ? {
                  ...row,
                  assigned_to:
                    updated?.assigned_to ?? (userId ? { id: userId } : null),
                }
              : row,
          ),
        );
        toast.success(userId ? "Assignee updated" : "Assignee cleared");
      } catch (error: any) {
        setLeads((prev) =>
          prev.map((row) =>
            String(row.id) === leadId
              ? { ...row, assigned_to: previousAssignee }
              : row,
          ),
        );
        toast.error(error?.message || "Failed to update assignee");
      }
    },
    [workspaceId],
  );

  const handleLeadContactEnrich = useCallback(
    async (lead: any, field?: "email" | "phone") => {
      if (!workspaceId || !permissions?.canEdit) return;
      await enrichSavedLeadContact({
        workspaceId,
        lead,
        focus: field,
        onStart: (leadId) => {
          setEnrichingLeadId(leadId);
          setEnrichingField(field ?? null);
        },
        onSuccess: (leadId, data) => {
          setLeads((prev) =>
            prev.map((row) =>
              String(row.id) === leadId
                ? applyPersistedLeadEnrichment(row, data, field)
                : row,
            ),
          );
          setPhonePendingLeadIds((prev) => {
            const next = new Set(prev);
            if (
              field === "phone" &&
              data.phone_pending &&
              !hasLeadContactValue(data.phone)
            ) {
              next.add(leadId);
            } else {
              next.delete(leadId);
            }
            return next;
          });
        },
        onPhoneFound: (leadId, phone) => {
          setLeads((prev) =>
            prev.map((row) =>
              String(row.id) === leadId ? { ...row, phone } : row,
            ),
          );
        },
        onPhonePendingEnd: (leadId) => {
          setPhonePendingLeadIds((prev) => {
            const next = new Set(prev);
            next.delete(leadId);
            return next;
          });
        },
        onFinally: () => {
          setEnrichingLeadId(null);
          setEnrichingField(null);
        },
      });
    },
    [workspaceId, permissions?.canEdit],
  );

  const handleLeadStatusChange = useCallback(
    async (lead: any, newStatus: string) => {
      if (!workspaceId || lead.status === newStatus) return;
      const leadId = String(lead.id);
      const previousStatus = lead.status;
      setUpdatingStatusLeadId(leadId);
      setLeads((prev) =>
        prev.map((row) =>
          String(row.id) === leadId ? { ...row, status: newStatus } : row,
        ),
      );
      try {
        const updated = await apiClient.patch(
          `/v1/${workspaceId}/leads/${lead.slug || lead.id}/`,
          { status: newStatus },
        );
        setLeads((prev) =>
          prev.map((row) =>
            String(row.id) === leadId
              ? { ...row, status: updated?.status ?? newStatus }
              : row,
          ),
        );
      } catch (error: any) {
        setLeads((prev) =>
          prev.map((row) =>
            String(row.id) === leadId ? { ...row, status: previousStatus } : row,
          ),
        );
        toast.error(error?.message || "Failed to update status");
      } finally {
        setUpdatingStatusLeadId(null);
      }
    },
    [workspaceId],
  );

  const handleLeadTagsChange = useCallback(
    async (
      lead: any,
      nextTags: Array<{ tag_id: string; title: string; color: string }>,
    ) => {
      if (!workspaceId) return;
      const leadId = String(lead.id);
      const previousTags = Array.isArray(lead.tags) ? lead.tags : [];
      const payload = (nextTags || []).map((tag) => ({
        tag_id: tag.tag_id,
        title: tag.title,
        color: tag.color,
      }));
      setLeads((prev) =>
        prev.map((row) =>
          String(row.id) === leadId ? { ...row, tags: payload } : row,
        ),
      );
      try {
        const updated = await apiClient.patch(
          `/v1/${workspaceId}/leads/${lead.slug || lead.id}/`,
          { tags: payload },
        );
        setLeads((prev) =>
          prev.map((row) =>
            String(row.id) === leadId
              ? { ...row, tags: updated?.tags ?? payload }
              : row,
          ),
        );
      } catch (error: any) {
        setLeads((prev) =>
          prev.map((row) =>
            String(row.id) === leadId ? { ...row, tags: previousTags } : row,
          ),
        );
        toast.error(error?.message || "Failed to update tags");
      }
    },
    [workspaceId],
  );

  const handleNotesPreviewChange = useCallback(
    (leadId: string, preview: LeadNotesPreview) => {
      setLeads((prev) =>
        prev.map((row) =>
          String(row.id) === String(leadId)
            ? {
                ...row,
                notes_count: preview.notes_count,
                latest_note: preview.latest_note,
              }
            : row,
        ),
      );
    },
    [],
  );

  const handleRefreshLeadNotes = useCallback(
    async (leadId: string) => {
      if (!workspaceId || !leadId) return;
      try {
        const data = await apiClient.get(
          `/v1/${workspaceId}/leads/${leadId}/notes/`,
        );
        const list = Array.isArray(data)
          ? data
          : Array.isArray(data?.results)
            ? data.results
            : [];
        const sorted = [...list].sort((a, b) => {
          const ta = new Date(a?.created_at || 0).getTime();
          const tb = new Date(b?.created_at || 0).getTime();
          return ta - tb;
        });
        const latest = sorted.length ? sorted[sorted.length - 1] : null;
        handleNotesPreviewChange(leadId, {
          notes_count: sorted.length,
          latest_note: latest
            ? {
                id: latest.id,
                body: latest.body || "",
                created_at: latest.created_at,
                updated_at: latest.updated_at,
              }
            : null,
        });
      } catch {
        // best-effort
      }
    },
    [workspaceId, handleNotesPreviewChange],
  );

  const handleBulkAssign = useCallback(
    async (userId: string | null) => {
      if (!workspaceId || selectedLeadIds.length === 0 || bulkAssigning) return;
      setBulkAssigning(true);
      try {
        const res = await apiClient.post(
          `/v1/${workspaceId}/leads/bulk-assign/`,
          {
            lead_ids: selectedLeadIds,
            assigned_to_id: userId,
          },
        );
        toast.success(
          res?.message ||
            `Assigned ${res?.updated ?? selectedLeadIds.length} lead(s).`,
        );
        await fetchLeads();
        setSelectedLeadIds([]);
      } catch (error: any) {
        toast.error(error?.message || "Failed to assign leads");
      } finally {
        setBulkAssigning(false);
      }
    },
    [workspaceId, selectedLeadIds, bulkAssigning, fetchLeads],
  );

  const handleExportSelected = useCallback(async () => {
    if (!workspaceId || selectedLeadIds.length === 0 || exportingSelected) return;
    setExportingSelected(true);
    try {
      await downloadSelectedLeadsCsv(workspaceId, selectedLeadIds);
      toast.success(`Exported ${selectedLeadIds.length} selected lead(s)`);
    } catch (error: any) {
      toast.error(error?.message || "Failed to export selected leads");
    } finally {
      setExportingSelected(false);
    }
  }, [workspaceId, selectedLeadIds, exportingSelected]);

  const handleBulkDelete = useCallback(async () => {
    if (!workspaceId || selectedLeadIds.length === 0) return;
    const count = selectedLeadIds.length;
    if (
      !window.confirm(
        count === 1
          ? "Delete this lead? This cannot be undone."
          : `Delete ${count} selected leads? This cannot be undone.`,
      )
    ) {
      return;
    }
    try {
      const res = await apiClient.post(
        `/v1/${workspaceId}/leads/bulk-delete/`,
        { lead_ids: selectedLeadIds },
      );
      toast.success(res?.message || `Deleted ${res?.deleted ?? count} lead(s).`);
      setSelectedLeadIds([]);
      await fetchLeads();
    } catch (error: any) {
      toast.error(error?.message || "Failed to delete leads");
    }
  }, [workspaceId, selectedLeadIds, fetchLeads]);

  const { data: membersRaw } = useSWR(
    workspaceId && selectedCount > 0 && permissions?.canEdit
      ? `workspace-members-event-leads-bulk-${workspaceId}`
      : null,
    () => apiClient.getWorkspaceMembers(workspaceId),
  );
  const assigneeMembers = Array.isArray(membersRaw)
    ? membersRaw
    : membersRaw?.results || membersRaw?.data || [];

  const filterActiveCount = conditionFilters.filter((c) => {
    if (!operatorNeedsValue(c.operator)) return true;
    return Boolean(String(c.value || "").trim());
  }).length;

  const hasListFilters = filterActiveCount > 0 || debouncedSearch.length > 0;

  const goAudienceLeads = (attendeeType?: "new" | "returning") => {
    const params = new URLSearchParams({ event_id: String(eventId), page: "1" });
    if (attendeeType) params.set("attendee_type", attendeeType);
    void router.push(`${workspacePath(workspaceId, "/leads")}?${params.toString()}`);
  };

  if (loading && leads.length === 0 && totalCount === 0) {
    return <SectionLoader />;
  }

  const listTotal = totalCount || leads.length;
  const total = audienceStats?.total_attendees ?? listTotal;
  const newAttendees = audienceStats?.new_attendees ?? null;
  const returningAttendees = audienceStats?.returning_attendees ?? null;
  const newPct = audienceStats?.new_pct ?? null;
  const registeredCount = showCheckinStats
    ? (checkinStats?.registered_count ?? null)
    : null;
  const checkedInCount = showCheckinStats
    ? (checkinStats?.registered_checked_in_count ?? null)
    : null;
  const notCheckedInCount = showCheckinStats
    ? (checkinStats?.not_checked_in_count ?? null)
    : null;
  const checkedInPct = showCheckinStats
    ? (checkinStats?.checked_in_pct ?? null)
    : null;
  const hotCount = leads.filter(
    (l) => (l.lead_score ?? l.score ?? 0) >= 70,
  ).length;
  const demoCount = leads.filter(
    (l) => l.source === "demo_booked" || !!l.demo_booking_id,
  ).length;
  const pipelineWon = leads.filter((l) =>
    ["qualified", "converted"].includes(l.status?.toLowerCase() ?? ""),
  ).length;
  const conversionPct = total
    ? Math.round((pipelineWon / total) * 100)
    : 0;
  const scoreVals = leads.map((l) => Number(l.lead_score ?? l.score ?? 0));
  const avgScore = scoreVals.length
    ? Math.round(scoreVals.reduce((a, b) => a + b, 0) / scoreVals.length)
    : 0;

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <EventTabToolbar
        title={`Leads (${listTotal})`}
        actions={
          <>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="outline"
                  size="sm"
                  className="border-gray-200"
                  disabled={exporting}
                >
                  {exporting ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <Download className="mr-2 h-4 w-4" />
                  )}
                  Export / Import
                  <ChevronDown className="ml-2 h-4 w-4 opacity-60" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuItem
                  disabled={exporting || (totalCount === 0 && leads.length === 0)}
                  onSelect={() => void handleExportAllMatching()}
                >
                  {exportingMatching ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin text-gray-500" />
                  ) : (
                    <Download className="mr-2 h-4 w-4 text-gray-500" />
                  )}
                  {listTotal > 0
                    ? `Export all matching (${listTotal})`
                    : "Export all matching"}
                </DropdownMenuItem>
                <DropdownMenuItem
                  disabled={exporting || selectedLeadIds.length === 0}
                  onSelect={() => void handleExportSelected()}
                >
                  {exportingSelected ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin text-gray-500" />
                  ) : (
                    <Download className="mr-2 h-4 w-4 text-gray-500" />
                  )}
                  {selectedLeadIds.length > 0
                    ? `Export selected (${selectedLeadIds.length})`
                    : "Export selected"}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onSelect={() => {
                    if (contactsLimit.guard()) return;
                    setImportModalOpen(true);
                  }}
                >
                  <Upload className="mr-2 h-4 w-4 text-gray-500" />
                  Import CSV…
                </DropdownMenuItem>
                {permissions?.canCreate ? (
                  <DropdownMenuItem
                    onSelect={() => {
                      if (contactsLimit.guard()) return;
                      setCardScanModalOpen(true);
                    }}
                  >
                    <ScanLine className="mr-2 h-4 w-4" />
                    Scan cards & badges…
                  </DropdownMenuItem>
                ) : null}
              </DropdownMenuContent>
            </DropdownMenu>
            {permissions?.canCreate ? (
              <>
                <Button
                  variant="outline"
                  size="sm"
                  className="border-gray-200"
                  onClick={() => {
                    if (contactsLimit.guard()) return;
                    setCardScanModalOpen(true);
                  }}
                >
                  <ScanLine className="mr-2 h-4 w-4" />
                  Scan cards
                </Button>
                <Button size="sm" onClick={goCreateLead}>
                  <Plus className="mr-2 h-4 w-4" />
                  Add lead
                </Button>
              </>
            ) : null}
          </>
        }
      />

      <EventMetricGrid columns={5}>
        <EventMetricTile
          label="Total attendees"
          value={total}
          icon={HiOutlineUserGroup}
          onClick={() => goAudienceLeads()}
        />
        <EventMetricTile
          label="Hot leads"
          value={hotCount}
          icon={HiOutlineFire}
        />
        <EventMetricTile
          label="Demo bookings"
          value={demoCount}
          icon={HiOutlineCalendarDays}
        />
        <EventMetricTile
          label="Conversion"
          value={`${conversionPct}%`}
          icon={HiOutlineChartBar}
        />
        <EventMetricTile
          label="Avg. score"
          value={total ? avgScore : "—"}
          icon={HiOutlineChartBar}
        />
      </EventMetricGrid>

      {registeredCount !== null ? (
        <EventMetricGrid columns={4}>
          <EventMetricTile
            label="Registered"
            value={registeredCount}
            icon={HiOutlineIdentification}
          />
          <EventMetricTile
            label="Checked in"
            value={checkedInCount ?? 0}
            icon={HiOutlineCheckBadge}
            valueClassName="text-emerald-700"
          />
          <EventMetricTile
            label="Not checked in"
            value={notCheckedInCount ?? 0}
            icon={HiOutlineChartBar}
          />
          <EventMetricTile
            label="Check-in rate"
            value={checkedInPct !== null ? `${checkedInPct}%` : "—"}
            icon={HiOutlineCheckBadge}
            valueClassName="text-emerald-700"
          />
        </EventMetricGrid>
      ) : null}

      {newAttendees !== null && returningAttendees !== null ? (
        <EventMetricGrid columns={3}>
          <EventMetricTile
            label="New attendees"
            value={newAttendees}
            icon={UserPlus}
            valueClassName="text-emerald-700"
            onClick={() => goAudienceLeads("new")}
          />
          <EventMetricTile
            label="Returning attendees"
            value={returningAttendees}
            icon={HiOutlineUserGroup}
            onClick={() => goAudienceLeads("returning")}
          />
          <EventMetricTile
            label="New %"
            value={newPct !== null ? `${newPct}%` : "—"}
            icon={HiOutlineChartBar}
          />
        </EventMetricGrid>
      ) : null}

      <EventTabSection title="All leads">
        <div className="mb-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative w-full min-w-0 sm:max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
            <input
              type="text"
              placeholder="Search leads..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="h-9 w-full rounded-lg border border-[#e5e7eb] bg-white py-2 pl-9 pr-3 text-sm placeholder:text-gray-400 focus:border-gray-300 focus:outline-none focus:ring-2 focus:ring-gray-100"
            />
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-1">
            <LeadsColumnSettingsPopover
              columns={eventLeadColumns}
              visibility={columnState.visibility}
              displayOrder={
                columnState.order.length
                  ? columnState.order
                  : eventLeadColumns.map((c) => c.id)
              }
              labels={columnState.labels || {}}
              onVisibilityChange={handleColumnVisibilityChange}
              onOrderChange={handleColumnOrderChange}
              onLabelChange={handleColumnLabelChange}
              onSelectAll={handleSelectAllColumns}
              onDeselectAll={handleDeselectAllColumns}
              onReset={handleResetColumns}
              resetLabel="default columns"
            />
            <Button
              type="button"
              variant="ghost"
              className="h-9 gap-2 rounded-lg px-3 font-medium text-gray-600 hover:bg-gray-100/80 hover:text-gray-900"
              onClick={handleAddCondition}
            >
              <Filter className="h-4 w-4" />
              Filter
              {filterActiveCount > 0 ? (
                <span className="ml-1 flex min-h-[1.125rem] min-w-[1.125rem] items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold text-primary-foreground">
                  {filterActiveCount}
                </span>
              ) : null}
            </Button>
            <SortDropdown
              variant="ghost"
              ordering={ordering}
              options={LEAD_SORT_OPTIONS}
              onOrderingChange={setOrdering}
              menuClassName="w-56"
            />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-gray-600 transition-colors hover:bg-gray-100/80 hover:text-gray-900"
                  aria-label="Export leads"
                  disabled={exporting}
                >
                  {exporting ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <ArrowDownUp className="h-4 w-4" />
                  )}
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuItem
                  disabled={exporting || selectedLeadIds.length === 0}
                  onSelect={() => void handleExportSelected()}
                >
                  {exportingSelected ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin text-gray-500" />
                  ) : (
                    <Download className="mr-2 h-4 w-4 text-gray-500" />
                  )}
                  {selectedLeadIds.length > 0
                    ? `Export selected (${selectedLeadIds.length})`
                    : "Export selected"}
                </DropdownMenuItem>
                <DropdownMenuItem
                  disabled={exporting || listTotal === 0}
                  onSelect={() => void handleExportAllMatching()}
                >
                  {exportingMatching ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin text-gray-500" />
                  ) : (
                    <Download className="mr-2 h-4 w-4 text-gray-500" />
                  )}
                  {listTotal > 0
                    ? `Export all matching (${listTotal})`
                    : "Export all matching"}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>

        {conditionFilters.length > 0 ? (
          <div className="mb-3 min-w-0">
            <ConditionFilterBar
              fields={conditionFields}
              conditions={conditionFilters}
              onChange={handleConditionsChange}
              addLabel="Add filter"
            />
          </div>
        ) : null}

        {selectedCount > 0 ? (
          <div className="mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-primary/20 bg-primary/5 px-3 py-2">
            <span className="text-sm font-medium text-gray-900">
              {selectedCount} selected
            </span>
            {permissions?.canEdit ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={bulkAssigning}
                    className="h-8 gap-1.5 border-gray-200 bg-white"
                  >
                    {bulkAssigning ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <User className="h-3.5 w-3.5" />
                    )}
                    Assign
                    <ChevronDown className="h-3.5 w-3.5 opacity-50" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="start"
                  className="max-h-64 w-64 overflow-y-auto"
                >
                  <DropdownMenuLabel className="text-xs font-bold uppercase tracking-wider text-gray-400">
                    Assign to
                  </DropdownMenuLabel>
                  <DropdownMenuItem onSelect={() => void handleBulkAssign(null)}>
                    <span className="text-gray-500">Unassigned</span>
                  </DropdownMenuItem>
                  {assigneeMembers.map(
                    (member: {
                      user: string;
                      user_name?: string;
                      user_email?: string;
                      user_avatar_url?: string;
                    }) => (
                      <DropdownMenuItem
                        key={member.user}
                        className="gap-2"
                        onSelect={() => void handleBulkAssign(member.user)}
                      >
                        <UserAvatar
                          name={member.user_name || member.user_email}
                          email={member.user_email}
                          toneSeed={member.user_email || member.user_name}
                          src={member.user_avatar_url}
                          size="xs"
                          className="shrink-0"
                        />
                        <span className="truncate text-sm">
                          {member.user_name || member.user_email}
                        </span>
                      </DropdownMenuItem>
                    ),
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={exporting}
              className="h-8 gap-1.5 border-gray-200 bg-white"
              onClick={() => void handleExportSelected()}
            >
              {exportingSelected ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Download className="h-3.5 w-3.5" />
              )}
              Export
            </Button>
            {permissions?.canDelete ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 gap-1.5 border-red-200 bg-white text-red-600 hover:bg-red-50"
                onClick={() => void handleBulkDelete()}
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete
              </Button>
            ) : null}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-8 text-gray-600"
              onClick={() => setSelectedLeadIds([])}
            >
              Clear
            </Button>
          </div>
        ) : null}

        {filteredLeads.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-[#e5e7eb] bg-gray-50/40 py-10 text-center">
            <p className="text-sm font-medium text-gray-900">
              {hasListFilters ? "No matching leads" : "No leads yet"}
            </p>
            <p className="mt-1 text-xs text-gray-500">
              {hasListFilters
                ? "Try adjusting search or filters"
                : "Capture leads to track engagement at this event"}
            </p>
          </div>
        ) : (
          <div className="overflow-hidden rounded-lg border border-[#e5e7eb]">
            <div className="overflow-x-auto">
            <div
              className="[&>div]:rounded-none [&>div]:border-0"
              style={{
                minWidth: `${Math.max(48, 16 + visibleColumns.length * 9)}rem`,
              }}
            >
            <TooltipProvider delayDuration={200}>
            <Table>
              <TableHeader className="bg-gray-50">
                <TableRow>
                  <TableHead className="w-10 bg-gray-50 px-2">
                    <span className="sr-only">Quick summary</span>
                  </TableHead>
                  {showSelection ? (
                    <TableHead className="w-10 bg-gray-50 px-3">
                      <Checkbox
                        className={LEAD_TABLE_CHECKBOX_CLASS}
                        checked={
                          allOnPageSelected
                            ? true
                            : someOnPageSelected
                              ? "indeterminate"
                              : false
                        }
                        onCheckedChange={toggleAllLeadsOnPage}
                        aria-label="Select all leads"
                      />
                    </TableHead>
                  ) : null}
                  {visibleColumns.map((col) => {
                    const headLabel = col.sortField ? (
                      <SortableTableHead
                        label={col.label}
                        field={col.sortField}
                        sortField={sortField}
                        sortDirection={sortDirection}
                        onSort={handleSortClick}
                        buttonClassName={col.headerButtonClassName}
                      />
                    ) : (
                      <span className={col.headerButtonClassName || "text-sm"}>
                        {col.label}
                      </span>
                    );
                    return (
                    <TableHead key={col.id} className={col.headClassName}>
                      {col.originalLabel ? (
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <span className="inline-flex max-w-full">
                              {headLabel}
                            </span>
                          </TooltipTrigger>
                          <TooltipContent
                            side="top"
                            className="border-gray-900 bg-gray-900 px-2.5 py-1.5 text-white"
                          >
                            <div className="flex items-start gap-1.5">
                              <Tag className="mt-0.5 h-3 w-3 shrink-0 text-gray-300" />
                              <div className="min-w-0">
                                <p className="text-[10px] leading-tight text-gray-300">
                                  Column renamed
                                </p>
                                <p className="text-xs font-semibold leading-tight text-white">
                                  {col.originalLabel}
                                </p>
                              </div>
                            </div>
                          </TooltipContent>
                        </Tooltip>
                      ) : (
                        headLabel
                      )}
                    </TableHead>
                    );
                  })}
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredLeads.map((lead) => {
                  const leadId = String(lead.id);
                  const isSelected = selectedLeadIds.includes(leadId);
                  const rawScore = Number(lead.lead_score ?? lead.score ?? 0);
                  const scoreBarPct = Math.min(100, Math.max(0, rawScore));

                  return (
                    <TableRow
                      key={lead.id}
                      tabIndex={0}
                      onClick={() => navigateToLead(lead)}
                      onKeyDown={(e) => {
                        if ((e.key === "Enter" || e.key === " ") &&
                          permissions?.canView) {
                          e.preventDefault();
                          navigateToLead(lead);
                        }
                      }}
                      className={cn(
                        "group",
                        permissions?.canView ? "cursor-pointer" : "cursor-default",
                        "transition-colors",
                        isSelected
                          ? cn(
                              LEAD_TABLE_SELECTED_ROW_BG,
                              "hover:bg-[color-mix(in_srgb,hsl(var(--primary))_6%,white)]",
                            )
                          : "hover:bg-gray-50",
                      )}
                    >
                      <TableCell
                        className="w-10 px-2 py-3 align-middle"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={() => setSummaryLead(lead)}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-md text-gray-400 transition-colors hover:bg-primary/10 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
                          aria-label={`Quick summary for ${leadQuickSummaryName(lead)}`}
                          title="Quick summary"
                        >
                          <PanelRightOpen className="h-4 w-4" />
                        </button>
                      </TableCell>
                      {showSelection ? (
                        <TableCell
                          className="w-10 px-3 align-middle"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <Checkbox
                            className={LEAD_TABLE_CHECKBOX_CLASS}
                            checked={isSelected}
                            onCheckedChange={() => toggleLeadSelection(leadId)}
                            aria-label={`Select ${getLeadName(lead)}`}
                          />
                        </TableCell>
                      ) : null}
                      {visibleColumns.map((col) => {
                        if (col.id === "name") {
                          return (
                            <TableCell
                              key={col.id}
                              className="whitespace-nowrap py-3 align-middle font-medium text-gray-900"
                            >
                              <div className="flex min-w-0 items-center gap-2">
                                <UserAvatar
                                  name={
                                    lead.display_name ||
                                    lead.first_name ||
                                    lead.email
                                  }
                                  toneSeed={lead.email}
                                  src={lead.avatar_url}
                                  size="md"
                                  className="shrink-0"
                                />
                                <div className="min-w-0">
                                  <span className="block truncate">
                                    {getLeadName(lead)}
                                  </span>
                                  {(lead.job_title || lead.title) && (
                                    <span className="block truncate text-xs font-normal text-gray-500">
                                      {lead.job_title || lead.title}
                                    </span>
                                  )}
                                </div>
                              </div>
                            </TableCell>
                          );
                        }
                        if (col.id === "notes") {
                          return (
                            <TableCell
                              key={col.id}
                              className="w-[13rem] min-w-[13rem] max-w-[16rem] overflow-visible px-2 py-2 text-gray-700"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <LeadNotesTableCell
                                lead={lead}
                                workspaceId={workspaceId}
                                canEdit={Boolean(permissions?.canEdit)}
                                onOpenSheet={() => setNotesLead(lead)}
                                onPreviewChange={(preview) =>
                                  handleNotesPreviewChange(String(lead.id), preview)
                                }
                              />
                            </TableCell>
                          );
                        }
                        if (col.id === "lead_score") {
                          return (
                            <TableCell
                              key={col.id}
                              className="py-3 align-middle"
                            >
                              <div className="flex min-w-[6.5rem] items-center gap-2">
                                <div className="h-2 min-w-[3.5rem] max-w-[5rem] flex-1 overflow-hidden rounded-full bg-gray-100 ring-1 ring-inset ring-gray-200/80">
                                  <div
                                    className="h-full rounded-full bg-gradient-to-r from-primary to-primary/85"
                                    style={{ width: `${scoreBarPct}%` }}
                                  />
                                </div>
                                <span className="w-8 shrink-0 text-right text-sm font-semibold tabular-nums text-gray-900">
                                  {rawScore}
                                </span>
                              </div>
                            </TableCell>
                          );
                        }
                        return renderLeadTableCell(lead, col, {
                          statusMap,
                          statuses,
                          onStatusChange: permissions?.canEdit
                            ? handleLeadStatusChange
                            : undefined,
                          updatingStatusLeadId,
                          workspaceId,
                          onAssigneeChange: handleLeadAssigneeChange,
                          canEditAssignee: Boolean(permissions?.canEdit),
                          onTagsChange: handleLeadTagsChange,
                          canEditTags: Boolean(permissions?.canEdit),
                          rowSelected: isSelected,
                          onEnrichLead: permissions?.canEdit
                            ? handleLeadContactEnrich
                            : undefined,
                          enrichingLeadId,
                          enrichingField,
                          phonePendingLeadIds,
                          canEnrich: Boolean(permissions?.canEdit),
                        });
                      })}
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
            </TooltipProvider>
            </div>
          </div>

          <div className="flex flex-col gap-2 border-t border-gray-200 bg-white px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between">
            {selectedCount > 0 ? (
              <div className="text-sm text-gray-600">
                {selectedCount} selected
              </div>
            ) : (
              <div />
            )}
            <TableListPagination
              rangeStart={
                listTotal === 0 ? 0 : (currentPage - 1) * pageSize + 1
              }
              rangeEnd={Math.min(currentPage * pageSize, listTotal)}
              totalCount={listTotal}
              itemLabel="leads"
              onPrevPage={() => setCurrentPage((page) => Math.max(1, page - 1))}
              onNextPage={() => setCurrentPage((page) => page + 1)}
              prevDisabled={currentPage <= 1}
              nextDisabled={
                currentPage * pageSize >= listTotal || listTotal === 0
              }
              loading={loading && leads.length > 0}
              pageSize={pageSize}
              onPageSizeChange={(size) => {
                setPageSize(size);
                setCurrentPage(1);
              }}
            />
          </div>
        </div>
        )}
      </EventTabSection>

      <BulkImportModal
        isOpen={importModalOpen}
        onClose={() => setImportModalOpen(false)}
        workspaceId={workspaceId}
        eventId={eventId}
        onSuccess={() => {
          fetchLeads();
          setImportModalOpen(false);
        }}
        onContactLimit={contactsLimit.showLimit}
      />
      <IndividualContactsLimitDialog
        open={contactsLimit.open}
        onOpenChange={contactsLimit.setOpen}
        limit={contactsLimit.limit}
      />

      <BulkCardScanModal
        isOpen={cardScanModalOpen}
        onClose={() => setCardScanModalOpen(false)}
        workspaceId={workspaceId}
        eventId={eventId}
        lockEvent
        onSuccess={() => {
          fetchLeads();
        }}
      />

      <LeadQuickSummarySheet
        open={!!summaryLead}
        onOpenChange={(open) => !open && setSummaryLead(null)}
        lead={summaryLead}
        workspaceId={workspaceId}
      />

      <LeadNotesSheet
        open={Boolean(notesLead)}
        onOpenChange={(open) => {
          if (!open) {
            const closedId = notesLead?.id ? String(notesLead.id) : null;
            setNotesLead(null);
            if (closedId) void handleRefreshLeadNotes(closedId);
          }
        }}
        lead={notesLead}
        workspaceId={workspaceId}
        canEdit={Boolean(permissions?.canEdit)}
      />
    </div>
  );
}
