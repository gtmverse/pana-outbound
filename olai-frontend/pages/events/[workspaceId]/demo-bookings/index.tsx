// @ts-nocheck
import { useState, useEffect, useRef, useMemo, useCallback } from "react";
import {
  Search,
  Download,
  Filter,
  RefreshCw,
  Copy,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Plus,
  Calendar,
  Pencil,
  Trash2,
  MoreVertical,
  Tag,
} from "lucide-react";
import { InlineLoader, SectionLoader } from "@/components/ui/loader";
import { DeleteDialog } from "@/components/ui/delete-dialog";
import { usePermissions } from "@/lib/permissions";
import {
  LEAD_TABLE_SELECTED_ROW_BG,
  leadTableStickyCellClass,
} from "@/lib/leads-table-layout";
import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";
import { QRCodeCanvas } from "qrcode.react";
import MainLayout from "@/components/main-layout";
import { Card } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { SortableTableHead } from "@/components/ui/sortable-table-head";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import Link from "next/link";
import { useRouter } from "next/router";
import { cn } from "@/lib/utils";
import { UserAvatar } from "@/components/ui/user-avatar";
import { useHeader } from "@/lib/HeaderContext";
import apiClient from "@/lib/apiClient";
import { getPlanSegmentFromMe } from "@/lib/authConfig";
import { integrationsClient, useProviderConnected } from "@/lib/integrations";
import { getMeUserId } from "@/lib/meProfile";
import { mergeShallowQuery, workspacePath } from "@/lib/workspacePath";
import {
  getDemoModeLabel,
} from "@/lib/demo-meeting-modes";
import useSWR from "swr";
import toast from "react-hot-toast";
import { ViewSettingsModal } from "@/components/view-settings";
import { LeadsUnsavedViewSaveDialog } from "@/components/leads/LeadsUnsavedViewSaveDialog";
import {
  DEFAULT_DEMO_BOOKINGS_VIEW_ID,
  DEFAULT_DEMO_BOOKINGS_VIEW_LABEL,
  appendSavedDemoBookingsView,
  areDemoBookingsTableSnapshotsEqual,
  buildDemoBookingsTableSnapshot,
  createDemoBookingsViewConfigFromSnapshot,
  deleteSavedDemoBookingsView,
  duplicateSavedDemoBookingsView,
  emptyDemoBookingsListingState,
  getActiveDemoBookingsViewSnapshot,
  isDemoBookingsListingEmpty,
  normalizeDemoBookingsListingState,
  setActiveDemoBookingsView,
  updateSavedDemoBookingsView,
} from "@/lib/demo-bookings-table-views";
import { bulkDeleteDemoBookings, deleteDemoBooking, updateDemoBooking, toastExternalSyncWarnings } from "@/lib/demoBookingsService";
import ScheduleDemoModal from "@/components/leads/schedule-demo-modal";
import SalesRepRecordSelect from "@/components/demo-bookings/sales-rep-record-select";
import DemoStatusRecordSelect from "@/components/demo-bookings/demo-status-record-select";
import { DemoBookingsReports } from "@/components/demo-bookings/DemoBookingsReports";
import {
  parseModuleReportSegmentFromRouter,
  useModuleReportAccess,
  useModuleReportTab,
} from "@/components/reports/module-report-sub-nav";
import { ModuleReportAccessDenied } from "@/components/reports/module-report-access-denied";
import { navigateToDemoBookingDetail } from "@/lib/record-detail-ui";
import { SortDropdown } from "@/components/ui/sort-dropdown";
import { useListOrdering } from "@/hooks/useListOrdering";
import {
  DEFAULT_DEMO_BOOKINGS_ORDERING,
  DEMO_BOOKINGS_DESC_FIRST_FIELDS,
  DEMO_BOOKINGS_SORT_OPTIONS,
} from "@/lib/demo-bookings-sort-options";
import { ConditionFilterBar } from "@/components/filters/ConditionFilterBar";
import { useUrlConditionFilters } from "@/hooks/useUrlConditionFilters";
import {
  DEMO_BOOKING_CONDITION_FIELDS,
  conditionsToQueryParams,
} from "@/lib/filters";
import { LeadsColumnSettingsPopover } from "@/components/leads/LeadsColumnSettingsPopover";
import {
  DEMO_BOOKING_TABLE_COLUMNS,
  buildVisibleDemoBookingColumns,
  defaultDemoBookingColumnState,
  deselectOptionalDemoBookingColumns,
  loadDemoBookingColumnState,
  saveDemoBookingColumnState,
  selectAllDemoBookingColumns,
  toggleDemoBookingColumnVisibility,
} from "@/lib/demo-bookings-table-columns";

const LEAD_TABLE_CHECKBOX_CLASS =
  "h-4 w-4 rounded border-gray-300 shadow-none focus-visible:ring-2 focus-visible:ring-primary/30 focus-visible:ring-offset-0 data-[state=checked]:border-primary data-[state=checked]:bg-primary data-[state=checked]:text-primary-foreground";

const PAGE_SIZE = 10;
const DEMO_BOOKINGS_ORDERING_OPTIONS = {
  defaultOrdering: DEFAULT_DEMO_BOOKINGS_ORDERING,
  descFirstFields: DEMO_BOOKINGS_DESC_FIRST_FIELDS,
};
const DEFAULT_DEMO_BOOKINGS_FILTERS = {
  status: "all",
  source: "all",
  mode: "all",
  conversion: "all",
  sales_rep: "all",
  workspace_event_id: "all",
  start_date_from: "",
  start_date_to: "",
};

function parseDemoBookingsQuery(query: Record<string, any>) {
  const page = parseInt(String(query.page ?? "1"), 10);
  return {
    search: typeof query.search === "string" ? query.search : "",
    status: typeof query.status === "string" ? query.status : "all",
    source: typeof query.source === "string" ? query.source : "all",
    mode: typeof query.mode === "string" ? query.mode : "all",
    conversion:
      typeof query.conversion === "string" ? query.conversion : "all",
    sales_rep: typeof query.sales_rep === "string" ? query.sales_rep : "all",
    workspace_event_id:
      typeof query.workspace_event_id === "string"
        ? query.workspace_event_id
        : "all",
    start_date_from:
      typeof query.start_date_from === "string" ? query.start_date_from : "",
    start_date_to:
      typeof query.start_date_to === "string" ? query.start_date_to : "",
    ordering:
      typeof query.ordering === "string"
        ? query.ordering
        : DEFAULT_DEMO_BOOKINGS_ORDERING,
    page: Number.isFinite(page) && page > 0 ? page : 1,
  };
}

import { buildCalendlySchedulingUrlWithUtm } from "@/lib/calendlySchedulingUrl";

function DemoBookingNotesCell({ notes }: { notes?: string | null }) {
  const notesText =
    notes != null && String(notes).trim() !== ""
      ? String(notes).trim()
      : "";
  if (!notesText) {
    return <span className="text-gray-400">—</span>;
  }
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="block max-w-full cursor-default truncate text-left">
          {notesText}
        </span>
      </TooltipTrigger>
      <TooltipContent
        side="top"
        align="start"
        className="max-w-xs border-gray-200 sm:max-w-md"
      >
        <p className="whitespace-pre-wrap break-words text-left text-sm">
          {notesText}
        </p>
      </TooltipContent>
    </Tooltip>
  );
}

function DemoBookingSalesRepCell({
  booking,
  workspaceId,
  canEdit,
  onUpdated,
}) {
  return (
    <div className="min-w-[9rem] max-w-[12rem]" onClick={(e) => e.stopPropagation()}>
      <SalesRepRecordSelect
        workspaceId={workspaceId}
        value={booking.sales_rep}
        canEdit={canEdit}
        onSave={async (email) => {
          await updateDemoBooking(booking.id, { sales_rep: email ?? "" }, workspaceId);
          await onUpdated();
          toast.success("Sales rep updated");
        }}
      />
    </div>
  );
}

function DemoBookingsMoreMenu({
  syncing,
  onSync,
  hubspotSyncing,
  onHubSpotSync,
  isHubSpotConnected,
  eventTypes,
  selectedEventTypeUri,
  onEventTypeChange,
  autoConvertToLead,
  savingSettings,
  onAutoConvertToggle,
  integrationsHref,
  showConnectCalendly,
  showConnectGoogleCalendar,
  showConnectHubSpot,
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          className="h-9 w-9 p-0"
          aria-label="More options"
        >
          <MoreVertical className="h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72">
        {showConnectCalendly || showConnectGoogleCalendar || showConnectHubSpot ? (
          <>
            {showConnectCalendly ? (
              <DropdownMenuItem asChild>
                <Link href={integrationsHref} className="gap-2">
                  <Calendar className="h-4 w-4" />
                  Connect Calendly
                </Link>
              </DropdownMenuItem>
            ) : null}
            {showConnectGoogleCalendar ? (
              <DropdownMenuItem asChild>
                <Link href={integrationsHref} className="gap-2">
                  <Calendar className="h-4 w-4" />
                  Connect Google Calendar
                </Link>
              </DropdownMenuItem>
            ) : null}
            {showConnectHubSpot ? (
              <DropdownMenuItem asChild>
                <Link href={integrationsHref} className="gap-2">
                  <Calendar className="h-4 w-4" />
                  Connect HubSpot
                </Link>
              </DropdownMenuItem>
            ) : null}
            <DropdownMenuSeparator />
          </>
        ) : null}
        {eventTypes.length > 0 ? (
          <DropdownMenuSub>
            <DropdownMenuSubTrigger className="gap-2">
              <Calendar className="h-4 w-4" />
              Event type
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="max-h-64 overflow-y-auto">
              <DropdownMenuRadioGroup
                value={selectedEventTypeUri}
                onValueChange={onEventTypeChange}
              >
                {eventTypes.map((et) => (
                  <DropdownMenuRadioItem key={et.uri} value={et.uri}>
                    {et.name || et.slug || "Event type"}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        ) : (
          <DropdownMenuItem disabled className="text-muted-foreground">
            No event types — run sync
          </DropdownMenuItem>
        )}
        <DropdownMenuItem
          onClick={onSync}
          disabled={syncing}
          className="gap-2"
        >
          <RefreshCw className={cn("h-4 w-4", syncing && "animate-spin")} />
          {syncing ? "Syncing..." : "Sync Calendly"}
        </DropdownMenuItem>
        {isHubSpotConnected ? (
          <DropdownMenuItem
            onClick={onHubSpotSync}
            disabled={hubspotSyncing}
            className="gap-2"
          >
            <RefreshCw
              className={cn("h-4 w-4", hubspotSyncing && "animate-spin")}
            />
            {hubspotSyncing ? "Syncing..." : "Sync HubSpot meetings"}
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuSeparator />
        <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
          Settings
        </DropdownMenuLabel>
        <div
          className="flex items-center justify-between gap-3 rounded-sm px-2 py-2.5"
          onPointerDown={(e) => e.preventDefault()}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="min-w-0 flex-1">
            <label
              htmlFor="demo-auto-convert-leads"
              className="cursor-pointer text-sm font-medium leading-none"
            >
              Auto-convert to leads
            </label>
            <p className="mt-1 text-xs leading-snug text-muted-foreground">
              New bookings create leads automatically
            </p>
          </div>
          <Switch
            id="demo-auto-convert-leads"
            checked={autoConvertToLead}
            disabled={savingSettings}
            onCheckedChange={onAutoConvertToggle}
            aria-label="Auto-convert to leads"
          />
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export default function DemoBookingsPage() {
  const router = useRouter();
  const { setActions, clearHeader } = useHeader();
  const reportTab = useModuleReportTab();
  const isReportsTab = reportTab === "reports";
  const queryState = useMemo(
    () => parseDemoBookingsQuery(router.isReady ? router.query : {}),
    [router.isReady, router.query],
  );
  const {
    search,
    status,
    source,
    mode,
    conversion,
    sales_rep,
    workspace_event_id,
    start_date_from,
    start_date_to,
    ordering,
    page: currentPage,
  } = queryState;
  const filters = {
    status,
    source,
    mode,
    conversion,
    sales_rep,
    workspace_event_id,
    start_date_from,
    start_date_to,
  };
  const [searchInput, setSearchInput] = useState(search);
  const [debouncedSearch, setDebouncedSearch] = useState(search);
  const [demoBookingsUi, setDemoBookingsUi] = useState(
    emptyDemoBookingsListingState,
  );
  const [builtInDemoBookingsViewLabel, setBuiltInDemoBookingsViewLabel] =
    useState(DEFAULT_DEMO_BOOKINGS_VIEW_LABEL);
  const [viewSettingsOpen, setViewSettingsOpen] = useState(false);
  const [editingViewId, setEditingViewId] = useState<string | null>(null);
  const [viewActionsId, setViewActionsId] = useState<string | null>(null);
  const [unsavedSaveDialogOpen, setUnsavedSaveDialogOpen] = useState(false);
  const [unsavedSaveTargetView, setUnsavedSaveTargetView] = useState<any>(null);
  const [syncing, setSyncing] = useState(false);
  const [hubspotSyncing, setHubspotSyncing] = useState(false);
  const [autoSyncEnabled, setAutoSyncEnabled] = useState(true);
  const [qrDialogOpen, setQrDialogOpen] = useState(false);
  const [selectedEventTypeUri, setSelectedEventTypeUri] = useState("");
  const [selectedShareWorkspaceEventId, setSelectedShareWorkspaceEventId] =
    useState("");
  const [convertDialogOpen, setConvertDialogOpen] = useState(false);
  const [convertTargets, setConvertTargets] = useState([]);
  const [selectedBookingIds, setSelectedBookingIds] = useState(new Set());
  const [converting, setConverting] = useState(false);
  const [autoConvertToLead, setAutoConvertToLead] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [newDemoOpen, setNewDemoOpen] = useState(false);
  const [editingBooking, setEditingBooking] = useState(null);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [bookingPendingDelete, setBookingPendingDelete] = useState(null);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [columnState, setColumnState] = useState(() =>
    loadDemoBookingColumnState(""),
  );
  const queryStateRef = useRef(parseDemoBookingsQuery({}));

  const { data: userData } = useSWR("user-profile", () => apiClient.getMe());
  const isIndividualPlan = getPlanSegmentFromMe(userData) === "individual";
  const rawRouteWs = router.query.workspaceId;
  const pathWorkspaceId =
    typeof rawRouteWs === "string"
      ? rawRouteWs
      : Array.isArray(rawRouteWs)
        ? rawRouteWs[0]
        : undefined;
  const workspaceId = pathWorkspaceId || userData?.active_workspace?.id;

  useEffect(() => {
    if (!workspaceId) return;
    setColumnState(loadDemoBookingColumnState(workspaceId));
  }, [workspaceId]);

  const { canEdit, canDelete } = usePermissions(workspaceId);
  const { canViewReports, isLoading: reportAccessLoading } = useModuleReportAccess(
    "/events/[workspaceId]/demo-bookings",
    workspaceId,
  );
  const demoPermissions = {
    canEdit: canEdit("demo"),
    canDelete: canDelete("demo"),
  };
  const showRowActions = demoPermissions.canEdit || demoPermissions.canDelete;
  const showSelection = demoPermissions.canDelete;

  const currentUserId = getMeUserId(userData);
  const {
    connected: isCalendlyConnected,
    connection: calendlyConnection,
    isLoading: calendlyStatusLoading,
  } = useProviderConnected(workspaceId, "calendly", { userId: currentUserId });
  const { connected: isGoogleCalendarConnected } = useProviderConnected(
    workspaceId,
    "google-calendar",
    { userId: currentUserId },
  );
  const { connected: isHubSpotConnected } = useProviderConnected(
    workspaceId,
    "hubspot",
  );
  const calendlyStatusLoaded = !calendlyStatusLoading;
  const showCalendlyConnectOnly = calendlyStatusLoaded && !isCalendlyConnected;

  const pushQuery = useCallback(
    (patch: Record<string, any>) => {
      if (!router.isReady) return;
      if (parseModuleReportSegmentFromRouter(router) === "reports") return;
      const current = queryStateRef.current;
      const next = { ...current, ...patch };
      queryStateRef.current = next;
      const query: Record<string, string | string[]> = {};
      if (next.search) query.search = next.search;
      if (next.status !== "all") query.status = next.status;
      if (next.source !== "all") query.source = next.source;
      if (next.mode !== "all") query.mode = next.mode;
      if (next.conversion !== "all") query.conversion = next.conversion;
      if (next.sales_rep !== "all") query.sales_rep = next.sales_rep;
      if (next.workspace_event_id !== "all") {
        query.workspace_event_id = next.workspace_event_id;
      }
      if (next.start_date_from) query.start_date_from = next.start_date_from;
      if (next.start_date_to) query.start_date_to = next.start_date_to;
      if (next.ordering !== DEFAULT_DEMO_BOOKINGS_ORDERING) {
        query.ordering = next.ordering;
      }
      if (next.page > 1) query.page = String(next.page);
      // Condition filters (`flt`)
      if (Object.prototype.hasOwnProperty.call(patch, "flt")) {
        const flt = patch.flt;
        if (Array.isArray(flt) && flt.length > 0) query.flt = flt;
        else if (typeof flt === "string" && flt) query.flt = flt;
      } else if (router.query.flt) {
        query.flt = router.query.flt as string | string[];
      }
      if (!router.isReady) return;
      router.push(
        {
          pathname: router.pathname,
          query: mergeShallowQuery(router.pathname, router.query, query),
        },
        undefined,
        {
          shallow: true,
        },
      );
    },
    [router],
  );

  const {
    conditions: conditionFilters,
    handleChange: handleConditionsChange,
    handleAdd: handleAddCondition,
    activeCount: conditionActiveCount,
  } = useUrlConditionFilters({
    query: router.query,
    isReady: router.isReady,
    pushQuery,
    fields: DEMO_BOOKING_CONDITION_FIELDS,
  });

  const handleOrderingChange = useCallback(
    (newOrdering: string) => {
      pushQuery({ ordering: newOrdering, page: 1 });
    },
    [pushQuery],
  );

  const { sortField, sortDirection: sortDir, handleSortClick } = useListOrdering(
    ordering,
    handleOrderingChange,
    DEMO_BOOKINGS_ORDERING_OPTIONS,
  );

  useEffect(() => {
    queryStateRef.current = {
      search,
      status,
      source,
      mode,
      conversion,
      sales_rep,
      workspace_event_id,
      start_date_from,
      start_date_to,
      ordering,
      page: currentPage,
    };
  }, [
    search,
    status,
    source,
    mode,
    conversion,
    sales_rep,
    workspace_event_id,
    start_date_from,
    start_date_to,
    ordering,
    currentPage,
  ]);

  useEffect(() => {
    if (isReportsTab) return;
    const t = setTimeout(() => {
      const trimmed = searchInput.trim();
      setDebouncedSearch(trimmed);
      if (trimmed !== search) {
        pushQuery({ search: trimmed, page: 1 });
      }
    }, 300);
    return () => clearTimeout(t);
  }, [searchInput, search, pushQuery, isReportsTab]);

  useEffect(() => {
    setSearchInput(search);
  }, [search]);

  const conditionFltKey = useMemo(
    () =>
      conditionFilters
        .map((c) => `${c.field}|${c.operator}|${c.value}`)
        .join("\u0001"),
    [conditionFilters],
  );

  const listSwrKey = useMemo(() => {
    if (!workspaceId || isReportsTab) return null;
    const params = new URLSearchParams();
    params.set("workspace_id", workspaceId);
    params.set("page", String(currentPage));
    params.set("page_size", String(PAGE_SIZE));
    if (filters.status && filters.status !== "all")
      params.set("status", filters.status);
    if (filters.source && filters.source !== "all")
      params.set("source", filters.source);
    if (filters.mode && filters.mode !== "all")
      params.set("mode", filters.mode);
    if (filters.conversion && filters.conversion !== "all")
      params.set("conversion", filters.conversion);
    if (filters.sales_rep && filters.sales_rep !== "all")
      params.set("sales_rep", filters.sales_rep);
    if (filters.workspace_event_id && filters.workspace_event_id !== "all")
      params.set("workspace_event_id", filters.workspace_event_id);
    if (filters.start_date_from)
      params.set("start_date_from", filters.start_date_from);
    if (filters.start_date_to)
      params.set("start_date_to", filters.start_date_to);
    if (debouncedSearch) params.set("search", debouncedSearch);
    params.set("ordering", ordering);
    const { flt } = conditionsToQueryParams(conditionFilters);
    if (Array.isArray(flt)) {
      flt.forEach((token) => params.append("flt", token));
    } else if (typeof flt === "string" && flt) {
      params.append("flt", flt);
    }
    return `demo-bookings-${workspaceId}?${params.toString()}`;
  }, [
    workspaceId,
    isReportsTab,
    currentPage,
    debouncedSearch,
    filters,
    ordering,
    conditionFltKey,
    conditionFilters,
  ]);

  const {
    data: bookingsData,
    mutate,
    isLoading: swrLoading,
  } = useSWR(
    listSwrKey,
    async () => {
      if (!workspaceId) {
        return { results: [], count: 0, summary: null };
      }
      const params: Record<string, string | string[]> = {
        workspace_id: workspaceId,
        page: String(currentPage),
        page_size: String(PAGE_SIZE),
        ordering,
      };
      if (filters.status && filters.status !== "all")
        params.status = filters.status;
      if (filters.source && filters.source !== "all")
        params.source = filters.source;
      if (filters.mode && filters.mode !== "all") params.mode = filters.mode;
      if (filters.conversion && filters.conversion !== "all")
        params.conversion = filters.conversion;
      if (filters.sales_rep && filters.sales_rep !== "all")
        params.sales_rep = filters.sales_rep;
      if (filters.workspace_event_id && filters.workspace_event_id !== "all")
        params.workspace_event_id = filters.workspace_event_id;
      if (filters.start_date_from)
        params.start_date_from = filters.start_date_from;
      if (filters.start_date_to) params.start_date_to = filters.start_date_to;
      if (debouncedSearch) params.search = debouncedSearch;
      const { flt } = conditionsToQueryParams(conditionFilters);
      if (Array.isArray(flt) && flt.length > 0) {
        params.flt = flt;
      }
      const data = await apiClient.get("/v1/demo-bookings/", { params });
      if (data && Array.isArray(data.results)) {
        return {
          results: data.results,
          count: typeof data.count === "number" ? data.count : 0,
          summary: data.summary || null,
        };
      }
      if (Array.isArray(data)) {
        return {
          results: data,
          count: data.length,
          summary: null,
        };
      }
      return { results: [], count: 0, summary: null };
    },
    {
      refreshInterval: autoSyncEnabled ? 60000 : 0,
      revalidateOnFocus: true,
      revalidateOnReconnect: true,
      keepPreviousData: true,
    },
  );

  const persistDemoBookingsUi = async (nextUi: any) => {
    if (!workspaceId) return;
    try {
      await apiClient.patchWorkspaceMemberUiPreferences(workspaceId, {
        listings: { demo_bookings: nextUi },
      });
    } catch (e) {
      console.error("Failed to save demo bookings table views", e);
    }
  };

  useEffect(() => {
    if (!workspaceId) return;
    let cancelled = false;
    void (async () => {
      try {
        const res =
          await apiClient.getWorkspaceMemberUiPreferences(workspaceId);
        if (cancelled) return;
        if (!res) {
          setDemoBookingsUi(emptyDemoBookingsListingState());
          return;
        }
        const apiLabel = res?.listing_view_defaults?.demo_bookings?.label;
        if (typeof apiLabel === "string" && apiLabel.trim()) {
          setBuiltInDemoBookingsViewLabel(apiLabel.trim());
        } else {
          setBuiltInDemoBookingsViewLabel(DEFAULT_DEMO_BOOKINGS_VIEW_LABEL);
        }
        const raw = res?.ui_preferences?.listings?.demo_bookings;
        setDemoBookingsUi(
          isDemoBookingsListingEmpty(raw)
            ? emptyDemoBookingsListingState()
            : normalizeDemoBookingsListingState(raw),
        );
      } catch (e) {
        console.error("Failed to load demo bookings UI preferences", e);
        if (cancelled) return;
        setDemoBookingsUi(emptyDemoBookingsListingState());
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [workspaceId]);

  // Calendly event types — selected at top; QR always encodes this event type’s scheduling URL
  const { data: eventTypesData, mutate: mutateEventTypes } = useSWR(
    workspaceId ? ["calendly-event-types", workspaceId] : null,
    async () => {
      try {
        const r = await integrationsClient.getCalendlyEventTypes(workspaceId);
        return r?.event_types ?? [];
      } catch {
        return [];
      }
    },
    { revalidateOnFocus: true },
  );
  const eventTypes = useMemo(() => {
    const rows = Array.isArray(eventTypesData) ? eventTypesData : [];
    return rows.filter(
      (et) => typeof et.scheduling_url === "string" && et.scheduling_url.trim(),
    );
  }, [eventTypesData]);
  const qrCanvasRef = useRef<HTMLCanvasElement>(null);

  const { data: workspaceEventsPayload } = useSWR(
    workspaceId ? `demo-bookings-events-${workspaceId}` : null,
    async () => {
      const res = await apiClient.get(`/v1/${workspaceId}/events/`);
      if (Array.isArray(res)) return res;
      return res?.results ?? [];
    },
    { revalidateOnFocus: true },
  );
  const workspaceEventsList = Array.isArray(workspaceEventsPayload)
    ? workspaceEventsPayload
    : [];

  const bookings = bookingsData?.results ?? [];
  const totalCount =
    typeof bookingsData?.count === "number" ? bookingsData.count : 0;

  const { data: demoBookingSettings, mutate: mutateDemoBookingSettings } = useSWR(
    workspaceId ? ["demo-bookings-settings", workspaceId] : null,
    () =>
      apiClient.get("/v1/demo-bookings/settings/", {
        params: { workspace_id: workspaceId },
      }),
  );

  useEffect(() => {
    if (demoBookingSettings?.auto_convert_to_lead !== undefined) {
      setAutoConvertToLead(Boolean(demoBookingSettings.auto_convert_to_lead));
    }
  }, [demoBookingSettings]);

  const pageBookingIds = useMemo(
    () => bookings.map((b) => b.id),
    [bookings],
  );

  const handleColumnVisibilityChange = useCallback(
    (columnId: string, visible: boolean) => {
      if (!workspaceId) return;
      setColumnState((prev) => {
        const next = toggleDemoBookingColumnVisibility(prev, columnId, visible);
        saveDemoBookingColumnState(workspaceId, next);
        return next;
      });
    },
    [workspaceId],
  );

  const handleColumnOrderChange = useCallback(
    (nextOrder: string[]) => {
      if (!workspaceId) return;
      setColumnState((prev) => {
        const next = { ...prev, order: nextOrder };
        saveDemoBookingColumnState(workspaceId, next);
        return next;
      });
    },
    [workspaceId],
  );

  const handleColumnLabelChange = useCallback(
    (columnId: string, label: string) => {
      if (!workspaceId) return;
      setColumnState((prev) => {
        const base =
          DEMO_BOOKING_TABLE_COLUMNS.find((c) => c.id === columnId)?.label ||
          columnId;
        const trimmed = String(label || "").trim();
        const labels = { ...(prev.labels || {}) };
        if (!trimmed || trimmed === base) {
          delete labels[columnId];
        } else {
          labels[columnId] = trimmed;
        }
        const next = { ...prev, labels };
        saveDemoBookingColumnState(workspaceId, next);
        return next;
      });
    },
    [workspaceId],
  );

  const handleSelectAllColumns = useCallback(() => {
    if (!workspaceId) return;
    setColumnState((prev) => {
      const next = selectAllDemoBookingColumns(prev);
      saveDemoBookingColumnState(workspaceId, next);
      return next;
    });
  }, [workspaceId]);

  const handleDeselectAllColumns = useCallback(() => {
    if (!workspaceId) return;
    setColumnState((prev) => {
      const next = deselectOptionalDemoBookingColumns(prev);
      saveDemoBookingColumnState(workspaceId, next);
      return next;
    });
  }, [workspaceId]);

  const handleResetColumns = useCallback(() => {
    if (!workspaceId) return;
    const defaults = defaultDemoBookingColumnState();
    setColumnState(defaults);
    saveDemoBookingColumnState(workspaceId, defaults);
  }, [workspaceId]);

  const meetingColumns = useMemo(
    () =>
      isIndividualPlan
        ? DEMO_BOOKING_TABLE_COLUMNS.filter((column) => column.id !== "sales_rep")
        : DEMO_BOOKING_TABLE_COLUMNS,
    [isIndividualPlan],
  );

  const visibleColumns = useMemo(
    () =>
      buildVisibleDemoBookingColumns(
        columnState.visibility,
        columnState.order,
        columnState.labels || {},
      ).filter((column) => !isIndividualPlan || column.id !== "sales_rep"),
    [columnState, isIndividualPlan],
  );

  const tableColSpan =
    visibleColumns.length +
    (showSelection ? 1 : 0) +
    (showRowActions ? 1 : 0);

  const allOnPageSelected =
    pageBookingIds.length > 0 &&
    pageBookingIds.every((id) => selectedBookingIds.has(id));

  const someOnPageSelected =
    pageBookingIds.some((id) => selectedBookingIds.has(id)) &&
    !allOnPageSelected;

  const selectedCount = selectedBookingIds.size;

  const selectedUnconvertedCount = useMemo(
    () =>
      bookings.filter(
        (b) => selectedBookingIds.has(b.id) && !b.converted_to_lead,
      ).length,
    [bookings, selectedBookingIds],
  );
  const isLoading = swrLoading && bookingsData === undefined;
  const savedViews = demoBookingsUi?.views || [];
  const activeViewId =
    demoBookingsUi?.activeViewId || DEFAULT_DEMO_BOOKINGS_VIEW_ID;

  const activePersistedSnapshot = useMemo(
    () =>
      getActiveDemoBookingsViewSnapshot(demoBookingsUi, {
        filters: DEFAULT_DEMO_BOOKINGS_FILTERS,
        search: "",
        ordering: DEFAULT_DEMO_BOOKINGS_ORDERING,
      }),
    [demoBookingsUi],
  );

  const workingSnapshot = useMemo(
    () =>
      buildDemoBookingsTableSnapshot({
        filters,
        search,
        ordering,
      }),
    [filters, search, ordering],
  );

  const hasUnsavedViewChanges = useMemo(
    () =>
      !areDemoBookingsTableSnapshotsEqual(
        activePersistedSnapshot,
        workingSnapshot,
      ),
    [activePersistedSnapshot, workingSnapshot],
  );

  const editingView = useMemo(() => {
    if (!editingViewId) return null;
    return savedViews.find((v) => v.id === editingViewId) || null;
  }, [editingViewId, savedViews]);

  const activeViewLabel =
    activeViewId === DEFAULT_DEMO_BOOKINGS_VIEW_ID
      ? builtInDemoBookingsViewLabel
      : savedViews.find((v) => v.id === activeViewId)?.title || "View";

  const applySnapshotToQuery = useCallback((snapshot: any) => {
    const newFilters = snapshot?.filters
      ? {
          ...DEFAULT_DEMO_BOOKINGS_FILTERS,
          ...snapshot?.filters,
        }
      : DEFAULT_DEMO_BOOKINGS_FILTERS;
    const newSearch = snapshot?.search || "";
    const newOrdering =
      snapshot?.ordering || DEFAULT_DEMO_BOOKINGS_ORDERING;
    pushQuery({ ...newFilters, search: newSearch, ordering: newOrdering, page: 1 });
    setSearchInput(newSearch);
  }, [pushQuery]);

  useEffect(() => {
    if (isReportsTab) return;
    if (swrLoading && bookingsData === undefined) return;
    if (totalCount <= 0) {
      if (currentPage !== 1) pushQuery({ page: 1 });
      return;
    }
    const maxPage = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
    if (currentPage > maxPage) pushQuery({ page: maxPage });
  }, [totalCount, currentPage, pushQuery, isReportsTab, swrLoading, bookingsData]);

  useEffect(() => {
    setSelectedBookingIds(new Set());
  }, [currentPage]);

  const applyDefaultView = () => {
    if (hasUnsavedViewChanges) {
      toast("Unsaved changes were discarded.");
    }
    setDemoBookingsUi((prev) => {
      const next = setActiveDemoBookingsView(
        prev,
        DEFAULT_DEMO_BOOKINGS_VIEW_ID,
      );
      applySnapshotToQuery(
        getActiveDemoBookingsViewSnapshot(next, {
          filters: DEFAULT_DEMO_BOOKINGS_FILTERS,
          search: "",
          ordering: DEFAULT_DEMO_BOOKINGS_ORDERING,
        }),
      );
      persistDemoBookingsUi(next);
      return next;
    });
  };

  const applySavedView = (view: any) => {
    if (hasUnsavedViewChanges) {
      toast(`Unsaved changes were discarded. Switched to "${view.title}".`);
    }
    setDemoBookingsUi((prev) => {
      const next = setActiveDemoBookingsView(prev, view.id);
      applySnapshotToQuery(
        getActiveDemoBookingsViewSnapshot(next, {
          filters: DEFAULT_DEMO_BOOKINGS_FILTERS,
          search: "",
          ordering: DEFAULT_DEMO_BOOKINGS_ORDERING,
        }),
      );
      persistDemoBookingsUi(next);
      return next;
    });
  };

  const discardUnsavedViewChanges = () => {
    applySnapshotToQuery(activePersistedSnapshot);
    toast("Discarded unsaved changes.");
  };

  const handleViewSettingsSave = async (config: any) => {
    const editId = editingViewId;
    const snapshotConfig = editId
      ? {
          ...config,
          filters: editingView?.filters || {},
          search: editingView?.search || "",
          ordering: editingView?.ordering || DEFAULT_DEMO_BOOKINGS_ORDERING,
        }
      : createDemoBookingsViewConfigFromSnapshot(config, workingSnapshot);
    const next = editId
      ? updateSavedDemoBookingsView(demoBookingsUi, editId, snapshotConfig)
      : appendSavedDemoBookingsView(demoBookingsUi, snapshotConfig);
    setDemoBookingsUi(next);
    setEditingViewId(null);
    await persistDemoBookingsUi(next);
  };

  const handleUnsavedViewSave = async () => {
    const activeSavedView =
      activeViewId === DEFAULT_DEMO_BOOKINGS_VIEW_ID
        ? null
        : savedViews.find((v) => v.id === activeViewId) || null;

    if (activeSavedView) {
      setUnsavedSaveTargetView(activeSavedView);
      setUnsavedSaveDialogOpen(true);
      return;
    }

    setEditingViewId(null);
    setViewSettingsOpen(true);
  };

  const handleUpdateExistingUnsavedView = async () => {
    if (!unsavedSaveTargetView) return;
    const next = updateSavedDemoBookingsView(
      demoBookingsUi,
      unsavedSaveTargetView.id,
      createDemoBookingsViewConfigFromSnapshot(
        {
          title: unsavedSaveTargetView.title,
          description: unsavedSaveTargetView.description,
        },
        workingSnapshot,
      ),
    );
    setDemoBookingsUi(next);
    setUnsavedSaveDialogOpen(false);
    setUnsavedSaveTargetView(null);
    await persistDemoBookingsUi(next);
  };

  const handleCreateNewFromUnsavedDialog = () => {
    setUnsavedSaveDialogOpen(false);
    setUnsavedSaveTargetView(null);
    setEditingViewId(null);
    setViewSettingsOpen(true);
  };

  const duplicateDemoBookingsView = (view: any) => {
    setViewActionsId(null);
    setDemoBookingsUi((prev) => {
      const next = duplicateSavedDemoBookingsView(prev, view.id);
      persistDemoBookingsUi(next);
      return next;
    });
  };

  const deleteDemoBookingsView = (view: any) => {
    if (
      typeof window !== "undefined" &&
      !window.confirm(`Delete view "${view.title}"?`)
    ) {
      return;
    }
    setViewActionsId(null);
    setDemoBookingsUi((prev) => {
      const next = deleteSavedDemoBookingsView(prev, view.id);
      persistDemoBookingsUi(next);
      return next;
    });
  };

  // Manual sync: pull Calendly bookings and refresh event types
  const handleSync = async (showToast = true) => {
    if (!calendlyConnection?.id) {
      if (showToast) {
        toast.error("Calendly is not connected");
      }
      return;
    }
    setSyncing(true);
    try {
      const response = await integrationsClient.syncConnection(
        calendlyConnection.id,
      );
      if (showToast) {
        toast.success(
          response?.message ||
            `Synced ${response?.count ?? 0} bookings successfully`,
        );
      }
      await mutate();
      await mutateEventTypes();
    } catch (error: any) {
      if (showToast) {
        toast.error(error?.message || "Failed to sync Calendly bookings");
      }
    } finally {
      setSyncing(false);
    }
  };

  const handleHubSpotMeetingsSync = async (showToast = true) => {
    if (!isHubSpotConnected || !workspaceId) {
      if (showToast) {
        toast.error("HubSpot is not connected");
      }
      return;
    }
    setHubspotSyncing(true);
    try {
      const response = await integrationsClient.syncHubSpotMeetings(workspaceId);
      if (showToast) {
        if (response?.error) {
          toast.error(response.error, { duration: 8000 });
        } else {
          const stats = response?.demo_booking_sync;
          const created = stats?.created ?? 0;
          const updated = stats?.updated ?? 0;
          toast.success(
            stats
              ? `HubSpot meetings synced (${created} new, ${updated} updated)`
              : "HubSpot meetings synced",
          );
        }
      }
      await mutate();
    } catch (error: any) {
      if (showToast) {
        toast.error(error?.message || "Failed to sync HubSpot meetings");
      }
    } finally {
      setHubspotSyncing(false);
    }
  };

  // Auto-sync: Sync from Calendly every 5 minutes
  useEffect(() => {
    if (!autoSyncEnabled) return;

    // Initial sync check after 30 seconds
    const initialTimeout = setTimeout(() => {
      handleSync(false); // Silent sync
    }, 30000);

    // Then sync every 5 minutes (300000 ms)
    const interval = setInterval(() => {
      handleSync(false); // Silent sync
    }, 300000);

    return () => {
      clearTimeout(initialTimeout);
      clearInterval(interval);
    };
  }, [autoSyncEnabled]);

  // Default to first event type when the list loads or the selection is stale
  useEffect(() => {
    if (eventTypes.length === 0) {
      if (selectedEventTypeUri) setSelectedEventTypeUri("");
      return;
    }
    const stillExists = eventTypes.some((et) => et.uri === selectedEventTypeUri);
    if (!selectedEventTypeUri || !stillExists) {
      setSelectedEventTypeUri(eventTypes[0].uri);
    }
  }, [eventTypes, selectedEventTypeUri]);

  const formatDate = (dateString: string) => {
    const date = new Date(dateString);
    return {
      date: date.toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
      }),
      time: date.toLocaleTimeString("en-US", {
        hour: "numeric",
        minute: "2-digit",
        hour12: true,
      }),
    };
  };

  const getSourceLabel = (source: string) => {
    const sourceMap = {
      calendly: "Calendly",
      hubspot: "HubSpot",
      manual: "Manual",
      qr_form: "QR Form",
      badge_scan: "Badge Scan",
      imported: "Imported",
    };
    return sourceMap[source] || source;
  };

  const renderDemoBookingCell = (columnId: string, booking) => {
    switch (columnId) {
      case "lead":
        return (
          <div className="flex items-center gap-2">
            <UserAvatar
              name={booking.lead_name || booking.lead_email}
              toneSeed={`${booking.lead_name || ""}|${booking.lead_email || ""}`}
              size="md"
              className="shrink-0"
            />
            <span>{booking.lead_name || "-"}</span>
          </div>
        );
      case "event":
        return (
          <span className="line-clamp-2 text-sm leading-snug break-words">
            {booking.event_name || booking.company || "-"}
          </span>
        );
      case "demo_time": {
        const demoTime = formatDate(booking.start_time);
        return (
          <div className="flex items-center gap-1">
            <span>{demoTime.date}</span>
            <span className="h-1 w-1 shrink-0 rounded-full bg-gray-400" />
            <span>{demoTime.time}</span>
          </div>
        );
      }
      case "sales_rep":
        return workspaceId ? (
          <DemoBookingSalesRepCell
            booking={booking}
            workspaceId={workspaceId}
            canEdit={demoPermissions.canEdit}
            onUpdated={mutate}
          />
        ) : (
          booking.sales_rep || "-"
        );
      case "source":
        return getSourceLabel(booking.source);
      case "mode":
        return getDemoModeLabel(booking.mode);
      case "status":
        return (
          <div onClick={(e) => e.stopPropagation()}>
            <DemoStatusRecordSelect
              status={booking.status}
              canEdit={demoPermissions.canEdit}
              onSave={async (next) => {
                try {
                  const res = await updateDemoBooking(
                    booking.id,
                    { status: next },
                    workspaceId,
                  );
                  toast.success("Status updated");
                  toastExternalSyncWarnings(toast, res);
                  mutate();
                } catch (err: any) {
                  toast.error(err?.message || "Failed to update status");
                  throw err;
                }
              }}
            />
          </div>
        );
      case "notes":
        return <DemoBookingNotesCell notes={booking.notes} />;
      default:
        return null;
    }
  };

  const handleFilterChange = (key: string, value: string) => {
    pushQuery({ [key]: value, page: 1 });
  };

  const clearFilters = () => {
    setSearchInput("");
    pushQuery({
      ...DEFAULT_DEMO_BOOKINGS_FILTERS,
      search: "",
      page: 1,
      flt: [],
    });
  };

  const legacyFilterCount = Object.values(filters).filter(
    (v) => v && v !== "all",
  ).length;

  const hasLegacyActiveFilters =
    Object.entries(filters).some(([key, value]) =>
      key.includes("date_") ? Boolean(value) : value !== "all",
    ) || searchInput !== "";

  const hasActiveFilters =
    hasLegacyActiveFilters || conditionActiveCount > 0;

  const showConnectEmptyState =
    showCalendlyConnectOnly &&
    !isLoading &&
    totalCount === 0 &&
    !hasActiveFilters &&
    !debouncedSearch;

  const awaitingConnectEmpty =
    !hasActiveFilters &&
    !debouncedSearch &&
    (calendlyStatusLoading || (showCalendlyConnectOnly && isLoading));

  // QR always uses the event type selected at top (scheduling URL), not per-booking meeting link
  const selectedEventType =
    eventTypes.find((e) => e.uri === selectedEventTypeUri) || eventTypes[0];
  const qrUrl = selectedEventType?.scheduling_url || "";

  const selectedShareWorkspaceEvent = useMemo(() => {
    if (!selectedShareWorkspaceEventId) return null;
    return (
      workspaceEventsList.find(
        (ev) => String(ev.id) === String(selectedShareWorkspaceEventId),
      ) || null
    );
  }, [selectedShareWorkspaceEventId, workspaceEventsList]);

  const scheduleDemoAttributionEvent = useMemo(() => {
    const eventId =
      workspace_event_id && workspace_event_id !== "all"
        ? workspace_event_id
        : selectedShareWorkspaceEventId || null;
    if (!eventId) return null;
    const ev = workspaceEventsList.find(
      (item) => String(item.id) === String(eventId),
    );
    return ev
      ? { id: String(ev.id), name: ev.name || null }
      : { id: String(eventId), name: null };
  }, [
    workspace_event_id,
    selectedShareWorkspaceEventId,
    workspaceEventsList,
  ]);

  const shareQrUrl = useMemo(
    () => buildCalendlySchedulingUrlWithUtm(qrUrl, selectedShareWorkspaceEvent),
    [qrUrl, selectedShareWorkspaceEvent],
  );

  const copyQrUrl = () => {
    if (!shareQrUrl) return;
    navigator.clipboard.writeText(shareQrUrl).then(
      () => toast.success("Link copied"),
      () => toast.error("Could not copy"),
    );
  };

  const downloadQr = () => {
    const canvas = qrCanvasRef.current;
    if (!canvas || !shareQrUrl) return;
    const name = (selectedEventType?.name || selectedEventType?.slug || "demo")
      .replace(/\s+/g, "-")
      .toLowerCase();
    const a = document.createElement("a");
    a.download = `demo-qr-${name}.png`;
    a.href = canvas.toDataURL("image/png");
    a.click();
  };

  const toggleBookingSelection = (bookingId, checked) => {
    setSelectedBookingIds((prev) => {
      const next = new Set(prev);
      if (checked) next.add(bookingId);
      else next.delete(bookingId);
      return next;
    });
  };

  const toggleSelectAllOnPage = () => {
    if (allOnPageSelected) {
      setSelectedBookingIds((prev) => {
        const next = new Set(prev);
        pageBookingIds.forEach((id) => next.delete(id));
        return next;
      });
      return;
    }
    setSelectedBookingIds((prev) => {
      const next = new Set(prev);
      pageBookingIds.forEach((id) => next.add(id));
      return next;
    });
  };

  const handleConvertToLead = (booking) => {
    setConvertTargets([booking]);
    setConvertDialogOpen(true);
  };

  const handleBulkConvertToLead = () => {
    const targets = bookings.filter(
      (b) => selectedBookingIds.has(b.id) && !b.converted_to_lead,
    );
    if (!targets.length) {
      toast.error("Select at least one unconverted demo booking");
      return;
    }
    setConvertTargets(targets);
    setConvertDialogOpen(true);
  };

  const handleDeleteBooking = (booking) => {
    setBookingPendingDelete(booking);
    setDeleteDialogOpen(true);
  };

  const confirmDeleteBooking = async () => {
    if (!bookingPendingDelete?.id) return;
    try {
      const res = await deleteDemoBooking(bookingPendingDelete.id, workspaceId);
      toast.success("Demo booking deleted");
      toastExternalSyncWarnings(toast, res);
      setBookingPendingDelete(null);
      setSelectedBookingIds((prev) => {
        const next = new Set(prev);
        next.delete(bookingPendingDelete.id);
        return next;
      });
      await mutate();
    } catch {
      toast.error("Failed to delete demo booking");
      throw new Error("delete failed");
    }
  };

  const confirmBulkDelete = async () => {
    const ids = Array.from(selectedBookingIds);
    if (!ids.length) return;
    setBulkDeleting(true);
    try {
      const { deleted, failed } = await bulkDeleteDemoBookings(ids, workspaceId);
      if (failed > 0) {
        toast.error(`Deleted ${deleted}; ${failed} failed`);
      } else {
        toast.success(`Deleted ${deleted} booking${deleted === 1 ? "" : "s"}`);
      }
      setSelectedBookingIds(new Set());
      setBulkDeleteOpen(false);
      await mutate();
    } catch {
      toast.error("Failed to delete bookings");
    } finally {
      setBulkDeleting(false);
    }
  };

  const handleAutoConvertToggle = useCallback(
    async (enabled) => {
      if (!workspaceId) return;
      setSavingSettings(true);
      try {
        const updated = await apiClient.patch("/v1/demo-bookings/settings/", {
          workspace_id: workspaceId,
          auto_convert_to_lead: enabled,
        });
        setAutoConvertToLead(Boolean(updated?.auto_convert_to_lead));
        mutateDemoBookingSettings();
        toast.success(
          enabled
            ? "New demo bookings will auto-convert to leads"
            : "Auto-convert to leads disabled",
        );
      } catch (error) {
        toast.error(error?.message || "Failed to update settings");
      } finally {
        setSavingSettings(false);
      }
    },
    [workspaceId, mutateDemoBookingSettings],
  );

  const confirmConvertToLead = async () => {
    if (!convertTargets.length || !workspaceId) {
      return;
    }

    setConverting(true);
    try {
      if (convertTargets.length === 1) {
        const response = await apiClient.post(
          `/v1/demo-bookings/${convertTargets[0].id}/convert-to-lead/`,
          { workspace_id: workspaceId },
        );
        toast.success(response?.message || "Successfully converted to lead");
      } else {
        const response = await apiClient.post(
          "/v1/demo-bookings/bulk-convert-to-lead/",
          {
            workspace_id: workspaceId,
            booking_ids: convertTargets.map((b) => b.id),
          },
        );
        const converted = response?.converted?.length ?? 0;
        const skipped = response?.skipped?.length ?? 0;
        toast.success(
          response?.message ||
            `Converted ${converted} booking(s)${skipped ? `, ${skipped} skipped` : ""}`,
        );
      }
      setConvertDialogOpen(false);
      setConvertTargets([]);
      setSelectedBookingIds(new Set());
      await mutate();
    } catch (error: any) {
      toast.error(
        error?.error || error?.message || "Failed to convert to lead",
      );
    } finally {
      setConverting(false);
    }
  };

  const integrationsHref = workspaceId
    ? workspacePath(workspaceId, "/settings/integrations")
    : "/";

  // Toolbar in layout header (single title from MainLayout; avoids duplicate h1 + misalignment)
  useEffect(() => {
    if (isReportsTab) {
      setActions(
        <div className="flex items-center justify-end gap-2">
          <Button size="sm" className="gap-1.5" onClick={() => setNewDemoOpen(true)}>
            <Plus className="h-4 w-4" />
            New demo
          </Button>
          <DemoBookingsMoreMenu
            syncing={syncing}
            onSync={() => handleSync(true)}
            hubspotSyncing={hubspotSyncing}
            onHubSpotSync={() => handleHubSpotMeetingsSync(true)}
            isHubSpotConnected={isHubSpotConnected}
            eventTypes={eventTypes}
            selectedEventTypeUri={selectedEventTypeUri || selectedEventType?.uri || ""}
            onEventTypeChange={setSelectedEventTypeUri}
            autoConvertToLead={autoConvertToLead}
            savingSettings={savingSettings}
            onAutoConvertToggle={handleAutoConvertToggle}
            integrationsHref={integrationsHref}
            showConnectCalendly={!isCalendlyConnected}
            showConnectGoogleCalendar={!isGoogleCalendarConnected}
            showConnectHubSpot={!isHubSpotConnected}
          />
        </div>,
      );
      return () => setActions(null);
    }

    setActions(
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button
          size="sm"
          className="gap-1.5"
          onClick={() => setNewDemoOpen(true)}
        >
          <Plus className="h-4 w-4" />
          New demo
        </Button>
        <DemoBookingsMoreMenu
          syncing={syncing}
          onSync={() => handleSync(true)}
          hubspotSyncing={hubspotSyncing}
          onHubSpotSync={() => handleHubSpotMeetingsSync(true)}
          isHubSpotConnected={isHubSpotConnected}
          eventTypes={eventTypes}
          selectedEventTypeUri={selectedEventTypeUri || selectedEventType?.uri || ""}
          onEventTypeChange={setSelectedEventTypeUri}
          autoConvertToLead={autoConvertToLead}
          savingSettings={savingSettings}
          onAutoConvertToggle={handleAutoConvertToggle}
          integrationsHref={integrationsHref}
          showConnectCalendly={!isCalendlyConnected}
          showConnectGoogleCalendar={!isGoogleCalendarConnected}
          showConnectHubSpot={!isHubSpotConnected}
        />
      </div>,
    );
    return () => setActions(null);
  }, [
    syncing,
    hubspotSyncing,
    selectedEventTypeUri,
    selectedEventType,
    eventTypes,
    eventTypesData,
    isCalendlyConnected,
    isGoogleCalendarConnected,
    isHubSpotConnected,
    workspaceId,
    integrationsHref,
    autoConvertToLead,
    savingSettings,
    handleAutoConvertToggle,
    isReportsTab,
  ]);

  useEffect(() => {
    return () => clearHeader();
  }, []);

  if (isReportsTab && workspaceId) {
    if (reportAccessLoading) return null;
    if (!canViewReports) {
      return (
        <div className="flex h-full min-h-0 w-full flex-col bg-white px-4 py-8 lg:px-6">
          <ModuleReportAccessDenied moduleLabel="demo booking reports" />
        </div>
      );
    }
    return (
      <>
        <div className="flex h-full min-h-0 w-full flex-col bg-white">
          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-4 pb-4 pt-4 lg:px-6 lg:pb-6">
            <DemoBookingsReports workspaceId={workspaceId} />
          </div>
        </div>
        <ScheduleDemoModal
          isOpen={newDemoOpen}
          onClose={() => setNewDemoOpen(false)}
          workspaceId={workspaceId}
          attributionEvent={scheduleDemoAttributionEvent}
          onSuccess={() => {}}
        />
      </>
    );
  }

  return (
    <>
      <div className="flex h-full min-h-0 w-full flex-col bg-white">
        {showConnectEmptyState ? (
          <div className="flex min-h-0 flex-1 flex-col px-4 pb-4 pt-4 lg:px-6 lg:pb-6">
            <Card className="mt-2 border border-dashed border-gray-200 bg-white shadow-sm">
            <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
              <div className="mb-4 rounded-full bg-primary/10 p-4">
                <Calendar className="h-8 w-8 text-primary" />
              </div>
              <h2 className="text-lg font-semibold text-gray-900">
                No demo bookings yet
              </h2>
              <p className="mt-2 max-w-md text-sm text-gray-500">
                Connect Calendly to sync scheduled demos automatically, or create
                a demo manually.
              </p>
              <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                <Button
                  className="gap-2"
                  onClick={() => setNewDemoOpen(true)}
                >
                  <Plus className="h-4 w-4" />
                  New demo
                </Button>
                <Link href={integrationsHref}>
                  <Button variant="outline">Connect</Button>
                </Link>
              </div>
            </div>
          </Card>
          </div>
        ) : awaitingConnectEmpty ? (
          <SectionLoader className="min-h-[40vh] flex-1" />
        ) : (
        <div className="flex min-h-0 flex-1 flex-col px-4 pb-4 pt-4 lg:px-6 lg:pb-6">
        <TooltipProvider delayDuration={200}>
        <div className="flex w-full min-w-0 flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="relative min-w-[200px] w-full sm:w-72 sm:max-w-xs">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
              <Input
                type="search"
                placeholder="Search bookings..."
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                autoComplete="off"
                className="h-9 w-full rounded-md border border-[#e5e7eb] bg-white pl-9 pr-3 text-sm text-gray-900 placeholder:text-gray-400 focus:border-gray-300 focus:outline-none focus:ring-1 focus:ring-gray-200"
              />
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2">
              {hasUnsavedViewChanges && (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    className="h-9 rounded-xl text-xs font-semibold"
                    onClick={discardUnsavedViewChanges}
                  >
                    Discard changes
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    className="h-9 rounded-xl border-primary/20 bg-primary/10 text-xs font-semibold text-primary hover:bg-primary/20"
                    onClick={handleUnsavedViewSave}
                  >
                    Save this view
                  </Button>
                </>
              )}
              <DropdownMenu modal={false}>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    className="flex h-9 max-w-[11rem] items-center gap-2 rounded-md border border-[#e5e7eb] bg-white px-3 text-sm font-medium text-gray-700 shadow-none transition-colors hover:bg-gray-50"
                    aria-label="Table views"
                  >
                    <span className="truncate">{activeViewLabel}</span>
                    <ChevronDown className="w-4 h-4 shrink-0 opacity-60" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="w-72">
                  <DropdownMenuLabel className="text-xs text-gray-400 font-bold uppercase tracking-wider">
                    Views
                  </DropdownMenuLabel>

                  <DropdownMenuItem
                    className="gap-2"
                    onSelect={applyDefaultView}
                  >
                    {activeViewId === DEFAULT_DEMO_BOOKINGS_VIEW_ID ? "✓ " : ""}
                    {builtInDemoBookingsViewLabel}
                  </DropdownMenuItem>
                  {savedViews.map((v) => (
                    <div
                      key={v.id}
                      className="flex w-full items-center gap-0.5"
                    >
                      <DropdownMenuItem
                        className="min-w-0 flex-1 gap-2 pr-0"
                        onSelect={() => applySavedView(v)}
                      >
                        {activeViewId === v.id ? "✓ " : ""}
                        <span className="truncate">{v.title}</span>
                      </DropdownMenuItem>
                      <Popover
                        open={viewActionsId === v.id}
                        onOpenChange={(open) =>
                          setViewActionsId(open ? v.id : null)
                        }
                      >
                        <PopoverTrigger asChild>
                          <button
                            type="button"
                            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-gray-500 outline-none hover:bg-gray-100 hover:text-gray-900"
                            onPointerDown={(e) => e.preventDefault()}
                            aria-label={`Actions for ${v.title}`}
                          >
                            •••
                          </button>
                        </PopoverTrigger>
                        <PopoverContent
                          className="w-44 p-1"
                          align="end"
                          side="right"
                        >
                          <button
                            type="button"
                            className="flex w-full items-center rounded-sm px-2 py-1.5 text-left text-sm text-gray-900 hover:bg-gray-100"
                            onClick={() => {
                              setViewActionsId(null);
                              setEditingViewId(v.id);
                              setViewSettingsOpen(true);
                            }}
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            className="flex w-full items-center rounded-sm px-2 py-1.5 text-left text-sm text-gray-900 hover:bg-gray-100"
                            onClick={() => duplicateDemoBookingsView(v)}
                          >
                            Duplicate
                          </button>
                          <div className="my-1 h-px bg-gray-100" />
                          <button
                            type="button"
                            className="flex w-full items-center rounded-sm px-2 py-1.5 text-left text-sm text-red-600 hover:bg-red-50"
                            onClick={() => deleteDemoBookingsView(v)}
                          >
                            Delete
                          </button>
                        </PopoverContent>
                      </Popover>
                    </div>
                  ))}
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    className="font-semibold"
                    onSelect={() => {
                      setEditingViewId(null);
                      setViewSettingsOpen(true);
                    }}
                  >
                    Save current as new view
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
                <LeadsColumnSettingsPopover
                  columns={meetingColumns}
                  visibility={columnState.visibility}
                  displayOrder={
                    columnState.order.length
                      ? columnState.order.filter(
                          (id) => !isIndividualPlan || id !== "sales_rep",
                        )
                      : meetingColumns.map((c) => c.id)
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
                <SortDropdown
                  ordering={ordering}
                  options={DEMO_BOOKINGS_SORT_OPTIONS}
                  onOrderingChange={handleOrderingChange}
                />
                <button
                  type="button"
                  className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-md border border-[#e5e7eb] bg-white px-3 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-50"
                  onClick={handleAddCondition}
                >
                  <Filter className="h-4 w-4" />
                  Filters
                  {conditionActiveCount + legacyFilterCount > 0 && (
                    <span className="ml-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-primary text-[10px] font-bold text-primary-foreground">
                      {conditionActiveCount + legacyFilterCount}
                    </span>
                  )}
                </button>
                {selectedCount > 0 && selectedUnconvertedCount > 0 && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-9 shrink-0 gap-1.5 border-[#e5e7eb] text-sm"
                    onClick={handleBulkConvertToLead}
                  >
                    <ArrowRight className="h-4 w-4" />
                    Convert ({selectedUnconvertedCount})
                  </Button>
                )}
                {selectedCount > 0 && demoPermissions.canDelete && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={bulkDeleting}
                    className="h-9 shrink-0 gap-1.5 border-red-200 text-sm text-red-600 hover:bg-red-50 hover:text-red-700"
                    onClick={() => setBulkDeleteOpen(true)}
                  >
                    <Trash2 className="h-4 w-4" />
                    Delete ({selectedCount})
                  </Button>
                )}
            </div>
          </div>

          {hasLegacyActiveFilters && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[10px] font-semibold uppercase tracking-widest text-gray-400">
                Filters Applied:
              </span>
              {Object.entries(filters).map(([key, value]) => {
                if (!value || value === "all") return null;
                const displayValue =
                  key === "conversion"
                    ? value === "converted"
                      ? "Converted"
                      : value === "unconverted"
                        ? "Unconverted"
                        : String(value)
                    : String(value);
                return (
                  <Badge
                    key={key}
                    variant="secondary"
                    className="gap-1.5 border-none"
                  >
                    <span className="text-[10px] uppercase opacity-60">
                      {key.replace(/_/g, " ")}
                    </span>
                    <span className="font-semibold">{displayValue}</span>
                    <button
                      onClick={() =>
                        handleFilterChange(
                          key,
                          key.includes("date_") ? "" : "all",
                        )
                      }
                    >
                      &times;
                    </button>
                  </Badge>
                );
              })}
              {searchInput && (
                <Badge variant="secondary" className="gap-1.5 border-none">
                  <Search className="h-3 w-3 opacity-50" />
                  <span>"{searchInput}"</span>
                  <button onClick={() => setSearchInput("")}>&times;</button>
                </Badge>
              )}
              <button
                onClick={clearFilters}
                className="rounded-lg px-2 py-1 text-xs font-bold text-red-500 hover:bg-red-50 hover:text-red-700"
              >
                Clear All
              </button>
            </div>
          )}

          {conditionFilters.length > 0 ? (
            <div className="min-w-0 pb-2">
              <ConditionFilterBar
                fields={DEMO_BOOKING_CONDITION_FIELDS}
                conditions={conditionFilters}
                onChange={handleConditionsChange}
                addLabel="Add filter"
              />
            </div>
          ) : null}

          <div className="relative min-w-0 w-full overflow-x-auto">
            {swrLoading && bookings.length > 0 ? (
              <div className="absolute inset-0 z-40 flex items-center justify-center bg-white/75 backdrop-blur-[1px]">
                <InlineLoader className="scale-150" />
              </div>
            ) : null}
            <Table
              className={cn(
                swrLoading && bookings.length > 0 && "pointer-events-none select-none opacity-50",
              )}
            >
              <TableHeader className="bg-gray-50">
                <TableRow>
                  {showSelection && (
                    <TableHead className="sticky left-0 z-20 w-10 bg-gray-50 px-3">
                      <Checkbox
                        className={LEAD_TABLE_CHECKBOX_CLASS}
                        checked={
                          allOnPageSelected
                            ? true
                            : someOnPageSelected
                              ? "indeterminate"
                              : false
                        }
                        disabled={pageBookingIds.length === 0}
                        onCheckedChange={toggleSelectAllOnPage}
                        aria-label="Select all demos on this page"
                      />
                    </TableHead>
                  )}
                  {visibleColumns.map((col) => (
                    <TableHead key={col.id} className={col.headClassName}>
                      {col.originalLabel ? (
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <span className="inline-flex max-w-full">
                              {col.sortField ? (
                                <SortableTableHead
                                  label={col.label}
                                  field={col.sortField}
                                  sortField={sortField}
                                  sortDirection={sortDir}
                                  onSort={handleSortClick}
                                  buttonClassName={col.headerButtonClassName}
                                />
                              ) : (
                                <span
                                  className={
                                    col.headerButtonClassName || "text-xs"
                                  }
                                >
                                  {col.label}
                                </span>
                              )}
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
                      ) : col.sortField ? (
                        <SortableTableHead
                          label={col.label}
                          field={col.sortField}
                          sortField={sortField}
                          sortDirection={sortDir}
                          onSort={handleSortClick}
                          buttonClassName={col.headerButtonClassName}
                        />
                      ) : (
                        <span className={col.headerButtonClassName || "text-xs"}>
                          {col.label}
                        </span>
                      )}
                    </TableHead>
                  ))}
                  {showRowActions && (
                    <TableHead className="sticky right-0 z-30 w-[4.5rem] bg-gray-50 px-2 text-right">
                      <span className="sr-only">Actions</span>
                    </TableHead>
                  )}
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoading ? (
                  <TableRow>
                    <TableCell
                      colSpan={tableColSpan}
                      className="p-8 text-center text-gray-500"
                    >
                      Loading bookings...
                    </TableCell>
                  </TableRow>
                ) : totalCount === 0 ? (
                  <TableRow>
                    <TableCell colSpan={tableColSpan} className="p-12">
                      <div className="flex flex-col items-center justify-center gap-3 text-center">
                        {hasActiveFilters || debouncedSearch ? (
                          <>
                            <p className="text-sm font-medium text-gray-600">
                              No bookings match your filters.
                            </p>
                            <p className="text-xs text-gray-500">
                              Try adjusting search or filters.
                            </p>
                          </>
                        ) : (
                          <>
                            <p className="text-sm text-gray-600">
                              No demo bookings yet.
                            </p>
                            <p className="text-sm text-gray-500">
                              Connect Calendly to sync your demo bookings, or
                              create one manually.
                            </p>
                            <div className="flex flex-wrap items-center justify-center gap-2">
                              <Button
                                size="sm"
                                className="gap-2"
                                onClick={() => setNewDemoOpen(true)}
                              >
                                <Plus className="h-4 w-4" />
                                New demo
                              </Button>
                              <Link href={integrationsHref}>
                                <Button size="sm" variant="outline">
                                  Connect
                                </Button>
                              </Link>
                            </div>
                          </>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ) : (
                  bookings.map((booking) => {
                    const isSelected = selectedBookingIds.has(booking.id);
                    return (
                      <TableRow
                        key={booking.id}
                        className={cn(
                          "group cursor-pointer transition-colors",
                          isSelected
                            ? cn(
                                LEAD_TABLE_SELECTED_ROW_BG,
                                "hover:bg-[color-mix(in_srgb,hsl(var(--primary))_6%,white)]",
                              )
                            : "hover:bg-gray-50",
                        )}
                        onClick={() =>
                          navigateToDemoBookingDetail(
                            router,
                            workspaceId,
                            String(booking.id),
                          )
                        }
                      >
                        {showSelection && (
                          <TableCell
                            className={cn(
                              "w-10 px-3 align-middle",
                              leadTableStickyCellClass(isSelected, "left"),
                            )}
                            onClick={(e) => e.stopPropagation()}
                          >
                            <Checkbox
                              className={LEAD_TABLE_CHECKBOX_CLASS}
                              checked={isSelected}
                              onCheckedChange={(checked) =>
                                toggleBookingSelection(booking.id, Boolean(checked))
                              }
                              aria-label={`Select demo for ${booking.lead_name || booking.lead_email}`}
                            />
                          </TableCell>
                        )}
                        {visibleColumns.map((col) => (
                          <TableCell key={col.id} className={col.cellClassName}>
                            {renderDemoBookingCell(col.id, booking)}
                          </TableCell>
                        ))}
                        {showRowActions && (
                          <TableCell
                            className={cn(
                              "w-[4.5rem] px-2 text-right align-middle",
                              leadTableStickyCellClass(isSelected, "right"),
                            )}
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div className="inline-flex items-center justify-end gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
                              {demoPermissions.canEdit && (
                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <button
                                      type="button"
                                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-gray-500 transition-colors hover:bg-gray-100 hover:text-gray-900"
                                      aria-label={`Edit demo for ${booking.lead_name || "lead"}`}
                                      onClick={() => setEditingBooking(booking)}
                                    >
                                      <Pencil className="h-4 w-4" />
                                    </button>
                                  </TooltipTrigger>
                                  <TooltipContent side="top">Edit demo</TooltipContent>
                                </Tooltip>
                              )}
                              {demoPermissions.canDelete && (
                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <button
                                      type="button"
                                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-gray-500 transition-colors hover:bg-red-50 hover:text-red-600"
                                      aria-label={`Delete demo for ${booking.lead_name || "lead"}`}
                                      onClick={() => handleDeleteBooking(booking)}
                                    >
                                      <Trash2 className="h-4 w-4" />
                                    </button>
                                  </TooltipTrigger>
                                  <TooltipContent side="top">Delete demo</TooltipContent>
                                </Tooltip>
                              )}
                            </div>
                          </TableCell>
                        )}
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </div>
            {totalCount > 0 && (
              <div className="mt-3 flex justify-end">
                <div className="inline-flex items-center gap-2">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 rounded-md text-gray-600 hover:bg-gray-50 hover:text-gray-900 disabled:opacity-40"
                    disabled={currentPage <= 1 || swrLoading}
                    onClick={() => pushQuery({ page: Math.max(1, currentPage - 1) })}
                    aria-label="Previous page"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </Button>
                  <span className="min-w-[10rem] px-2 text-center text-sm text-gray-500">
                    {swrLoading && bookings.length > 0 ? (
                      <span className="inline-flex items-center justify-center gap-2 font-medium text-gray-600">
                        <InlineLoader />
                        Loading…
                      </span>
                    ) : (
                      <>
                        Showing{" "}
                        <span className="font-medium tabular-nums text-gray-900">
                          {(currentPage - 1) * PAGE_SIZE + 1}–
                          {Math.min(currentPage * PAGE_SIZE, totalCount)}
                        </span>{" "}
                        of{" "}
                        <span className="font-medium tabular-nums text-gray-900">
                          {totalCount}
                        </span>{" "}
                        bookings
                      </>
                    )}
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 rounded-md text-gray-600 hover:bg-gray-50 hover:text-gray-900 disabled:opacity-40"
                    disabled={
                      swrLoading ||
                      currentPage * PAGE_SIZE >= totalCount ||
                      totalCount === 0
                    }
                    onClick={() => pushQuery({ page: currentPage + 1 })}
                    aria-label="Next page"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            )}
        </div>
        </TooltipProvider>
        </div>
        )}
      </div>

      {workspaceId && (
        <ScheduleDemoModal
          isOpen={newDemoOpen}
          onClose={() => setNewDemoOpen(false)}
          workspaceId={workspaceId}
          attributionEvent={scheduleDemoAttributionEvent}
          onSuccess={() => mutate()}
        />
      )}

      {workspaceId && editingBooking && (
        <ScheduleDemoModal
          isOpen={Boolean(editingBooking)}
          onClose={() => setEditingBooking(null)}
          workspaceId={workspaceId}
          editingBooking={editingBooking}
          attributionEvent={scheduleDemoAttributionEvent}
          onSuccess={() => {
            setEditingBooking(null);
            mutate();
          }}
        />
      )}

      <DeleteDialog
        open={deleteDialogOpen}
        onOpenChange={(open) => {
          setDeleteDialogOpen(open);
          if (!open) setBookingPendingDelete(null);
        }}
        onConfirm={confirmDeleteBooking}
        title="Delete this demo booking?"
        description={
          bookingPendingDelete
            ? `"${bookingPendingDelete.lead_name || bookingPendingDelete.event_name || "This booking"}" will be permanently removed.`
            : "This booking will be permanently removed."
        }
        confirmText="Delete booking"
      />

      <DeleteDialog
        open={bulkDeleteOpen}
        onOpenChange={setBulkDeleteOpen}
        onConfirm={confirmBulkDelete}
        title={`Delete ${selectedCount} booking${selectedCount === 1 ? "" : "s"}?`}
        description="Selected demo bookings will be permanently removed."
        confirmText={`Delete ${selectedCount} booking${selectedCount === 1 ? "" : "s"}`}
      />

      <Dialog
        open={qrDialogOpen}
        onOpenChange={(open) => {
          if (!open) setQrDialogOpen(false);
        }}
      >
        <DialogContent className="gap-0 overflow-hidden p-0 sm:max-w-[440px]">
          <DialogHeader className="border-b px-6 py-5 text-left">
            <DialogTitle className="text-lg font-semibold tracking-tight">
              Share booking link
            </DialogTitle>
            {qrUrl ? (
              <p className="text-sm text-muted-foreground">
                {selectedEventType?.name || "Calendly meeting"}
              </p>
            ) : null}
          </DialogHeader>
          {qrUrl ? (
            <div className="space-y-6 px-6 py-6">
              <div className="space-y-2">
                <Label
                  htmlFor="share-workspace-event"
                  className="text-sm font-medium text-foreground"
                >
                  Tag to workspace event
                  <span className="font-normal text-muted-foreground">
                    {" "}
                    (optional)
                  </span>
                </Label>
                <Select
                  value={selectedShareWorkspaceEventId || "__none__"}
                  onValueChange={(v) =>
                    setSelectedShareWorkspaceEventId(v === "__none__" ? "" : v)
                  }
                >
                  <SelectTrigger
                    id="share-workspace-event"
                    className="h-10 w-full bg-white"
                  >
                    <SelectValue placeholder="No event tag" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">No event tag</SelectItem>
                    {workspaceEventsList.map((ev) => (
                      <SelectItem key={ev.id} value={String(ev.id)}>
                        {ev.name || ev.id}
                        {ev.start_date ? ` · ${ev.start_date}` : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="flex justify-center">
                <div className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
                  <QRCodeCanvas
                    ref={qrCanvasRef}
                    value={shareQrUrl}
                    size={200}
                    level="H"
                    fgColor="#111827"
                    bgColor="#FFFFFF"
                  />
                </div>
              </div>

              <div className="space-y-3">
                <Label className="text-sm font-medium text-foreground">
                  Booking URL
                </Label>
                <div className="rounded-lg border border-gray-200 bg-gray-50/80 px-3 py-3">
                  <p
                    className="break-all text-[13px] leading-relaxed text-gray-700"
                    title={shareQrUrl}
                  >
                    {shareQrUrl}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="gap-1.5"
                    onClick={copyQrUrl}
                  >
                    <Copy className="h-4 w-4" />
                    Copy link
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="gap-1.5"
                    onClick={downloadQr}
                  >
                    <Download className="h-4 w-4" />
                    Download QR
                  </Button>
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-4 px-6 py-10 text-center">
              <p className="text-sm text-muted-foreground">
                {!isCalendlyConnected
                  ? "Connect Calendly to generate a shareable booking link."
                  : "Sync Calendly to load your meeting types."}
              </p>
              {!isCalendlyConnected ? (
                <Button asChild size="sm" variant="outline">
                  <Link href={integrationsHref}>Connect Calendly</Link>
                </Button>
              ) : (
                <Button
                  size="sm"
                  variant="outline"
                  className="gap-1.5"
                  onClick={() => handleSync(true)}
                  disabled={syncing}
                >
                  <RefreshCw className={cn("h-4 w-4", syncing && "animate-spin")} />
                  {syncing ? "Syncing..." : "Sync Calendly"}
                </Button>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>

      <ViewSettingsModal
        key={editingViewId || "create"}
        open={viewSettingsOpen}
        onOpenChange={(open) => {
          setViewSettingsOpen(open);
          if (!open) setEditingViewId(null);
        }}
        availableColumns={[{ key: "view_scope", label: "View scope" }]}
        defaultSelectedColumns={["view_scope"]}
        defaultTitle={editingView?.title}
        defaultDescription={editingView?.description}
        entityName="Demo Bookings"
        collectColumns={false}
        onSave={handleViewSettingsSave}
      />

      <LeadsUnsavedViewSaveDialog
        open={unsavedSaveDialogOpen}
        onOpenChange={(open) => {
          setUnsavedSaveDialogOpen(open);
          if (!open) setUnsavedSaveTargetView(null);
        }}
        targetViewTitle={unsavedSaveTargetView?.title}
        onCreateNew={handleCreateNewFromUnsavedDialog}
        onUpdateCurrent={handleUpdateExistingUnsavedView}
      />

      {/* Convert to Lead Dialog */}
      <Dialog
        open={convertDialogOpen}
        onOpenChange={(open) => {
          if (!open) {
            setConvertDialogOpen(false);
            setConvertTargets([]);
          }
        }}
      >
        <DialogContent className="gap-0 overflow-hidden p-0 sm:max-w-[420px]">
          <DialogHeader className="border-b px-6 py-5 text-left">
            <DialogTitle className="text-lg font-semibold tracking-tight">
              {convertTargets.length > 1
                ? `Convert ${convertTargets.length} demos`
                : "Convert to lead"}
            </DialogTitle>
          </DialogHeader>
          <div className="px-6 py-5">
            {convertTargets.length === 1 ? (
              <div className="flex items-center gap-3 rounded-xl border border-gray-200 bg-gray-50/80 px-4 py-4">
                <UserAvatar
                  name={convertTargets[0].lead_name || convertTargets[0].lead_email}
                  toneSeed={`${convertTargets[0].lead_name || ""}|${convertTargets[0].lead_email || ""}`}
                  size="lg"
                  className="shrink-0"
                />
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-gray-900">
                    {convertTargets[0].lead_name || "—"}
                  </p>
                  <p className="truncate text-sm text-gray-500">
                    {convertTargets[0].lead_email}
                  </p>
                  {convertTargets[0].company ? (
                    <p className="mt-0.5 truncate text-xs text-gray-400">
                      {convertTargets[0].company}
                    </p>
                  ) : null}
                </div>
              </div>
            ) : (
              <div className="max-h-48 overflow-y-auto rounded-xl border border-gray-200 bg-gray-50/80">
                <ul className="divide-y divide-gray-200/80">
                  {convertTargets.map((b) => (
                    <li
                      key={b.id}
                      className="flex items-center gap-3 px-4 py-3"
                    >
                      <UserAvatar
                        name={b.lead_name || b.lead_email}
                        toneSeed={`${b.lead_name || ""}|${b.lead_email || ""}`}
                        size="sm"
                        className="shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-gray-900">
                          {b.lead_name || "—"}
                        </p>
                        <p className="truncate text-xs text-gray-500">
                          {b.lead_email}
                        </p>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
          <DialogFooter className="border-t px-6 py-4 sm:justify-end">
            <Button
              variant="outline"
              onClick={() => {
                setConvertDialogOpen(false);
                setConvertTargets([]);
              }}
              disabled={converting}
            >
              Cancel
            </Button>
            <Button onClick={confirmConvertToLead} disabled={converting}>
              {converting
                ? "Converting..."
                : convertTargets.length > 1
                  ? `Convert ${convertTargets.length}`
                  : "Convert"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

DemoBookingsPage.getLayout = function getLayout(page) {
  return <MainLayout>{page}</MainLayout>;
};
