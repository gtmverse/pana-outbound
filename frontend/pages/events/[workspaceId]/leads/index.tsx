import { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { useRouter } from "next/router";
import { Download, ScanLine, Upload } from "lucide-react";
import MainLayout from "@/components/main-layout";
import { SplitActionButton } from "@/components/ui/split-action-button";
import { useHeader } from "@/lib/HeaderContext";
import apiClient from "@/lib/apiClient";
import useSWR from "swr";
import toast from "react-hot-toast";
import { showCrmPushToast, showCrmPushErrorToast } from "@/lib/crmPush";
import { countLeadsMissingEmailForCrmPush } from "@/lib/leadCrm";
import BulkImportModal from "@/components/leads/BulkImportModal";
import BulkCardScanModal from "@/components/leads/BulkCardScanModal";
import BulkEnrichDialog from "@/components/leads/BulkEnrichDialog";
import { LeadsTableContent } from "@/components/leads/LeadsTableContent";
import {
  DEFAULT_PAGE_SIZE,
  PAGE_SIZE_OPTIONS,
} from "@/components/ui/table-list-pagination";
import { leadTableActionsColumnLayout } from "@/lib/leads-table-layout";
import { LeadsToolbar } from "@/components/leads/LeadsToolbar";
import { LeadsUnsavedViewSaveDialog } from "@/components/leads/LeadsUnsavedViewSaveDialog";
import { DeleteDialog } from "@/components/ui/delete-dialog";
import { SectionLoader } from "@/components/ui/loader";
import { renderLeadTableCell } from "@/components/leads/renderLeadTableCell";
import { useLeadStatuses } from "@/hooks/useLeadStatuses";
import { statusLabel } from "@/lib/lead-statuses";
import {
  INTEREST_LEVEL_OPTIONS,
  labelForOption,
} from "@/lib/leadFieldOptions";
import {
  panaLifecycleLabel,
  resolvePanaLifecycleStage,
} from "@/lib/panaLifecycle";
import {
  isFilterableLeadCustomField,
  parseLeadCustomFieldFilters,
} from "@/lib/leads-custom-field-filters";
import {
  LEAD_CONDITION_FIELDS,
  conditionsToQueryParams,
  parseConditionsFromQuery,
} from "@/lib/filters";
import {
  defaultOperatorForType,
  type FilterCondition,
  type FilterFieldDef,
} from "@/lib/filters/types";
import { ConditionFilterBar } from "@/components/filters/ConditionFilterBar";
import { LEAD_SOURCE_FILTER_OPTIONS, leadSourceLabel } from "@/lib/leadSource";
import { useLeadSources } from "@/hooks/useLeadSources";
import { buildLeadAttributionListColumns } from "@/lib/leadSource";
import { buildLeadLocationListColumns } from "@/lib/leadLocationColumns";
import { buildLeadCustomFieldColumns } from "@/lib/leads-table-custom-columns";
import {
  buildLeadExportParams,
  downloadAllMatchingLeadsCsv,
  downloadSelectedLeadsCsv,
} from "@/lib/leads-csv-export";
import { ViewSettingsModal } from "@/components/view-settings";
import {
  buildAllVisibleLeadsColumnState,
  buildDefaultLeadsColumnState,
  buildRequiredOnlyLeadsColumnState,
  toggleLeadsColumnState,
} from "@/lib/leads-table-state-handlers";
import {
  DEFAULT_LEADS_VIEW_ID,
  DEFAULT_LEADS_VIEW_LABEL,
  PREDEFINED_LEADS_VIEWS,
  LEADS_FILTER_DEFAULTS,
  appendSavedLeadsView,
  areLeadsTableSnapshotsEqual,
  buildLeadsTableSnapshot,
  buildVisibleColumnsOrdered,
  createLeadsViewConfigFromSnapshot,
  deleteSavedLeadsView,
  deriveLeadsColumnState,
  duplicateSavedLeadsView,
  emptyLeadsListingState,
  getActiveLeadsViewSnapshot,
  getPredefinedLeadsViewTitle,
  isPredefinedLeadsViewId,
  isLeadsListingEmpty,
  leadsListingFromPreferences,
  leadsListingPatch,
  migrateLocalStorageToLeadsListing,
  normalizeLeadsListingState,
  resolvePredefinedLeadsViewFilters,
  saveDefaultLeadsColumnOverrides,
  setActiveLeadsView,
  updateSavedLeadsView,
} from "@/lib/leads-table-views";
import { mergeShallowQuery, workspacePath } from "@/lib/workspacePath";
import { saveListReturnUrl } from "@/lib/listReturnUrl";
import {
  useModuleReportTab,
  useModuleReportAccess,
} from "@/components/reports/module-report-sub-nav";
import { ModuleReportAccessDenied } from "@/components/reports/module-report-access-denied";
import { LeadsReports } from "@/components/leads/LeadsReports";
import LeadsMyTasks from "@/components/leads/LeadsMyTasks";
import { usePermissions } from "@/lib/permissions";
import { useIntegrations } from "@/lib/integrations";
import { listEvents } from "@/lib/eventsService";
import { normalizeEventsList } from "@/lib/useDashboardActiveEvents";
import {
  DEFAULT_LEADS_ORDERING,
  LEADS_DESC_FIRST_FIELDS,
} from "@/lib/leads-sort-options";
import { useListOrdering } from "@/hooks/useListOrdering";
import { useWorkspaceBilling } from "@/lib/useWorkspaceBilling";
import { contactsLimitReachedMessage, quotaEnforced } from "@/lib/planUsage";
import { PlanQuotaBanner } from "@/components/billing/PlanUpgradePanel";
import {
  applyPersistedLeadEnrichment,
  enrichSavedLeadContact,
  hasLeadContactValue,
} from "@/lib/leadContactEnrich";

const DEFAULT_LEADS_FILTERS = { ...LEADS_FILTER_DEFAULTS };

/** DB field names accepted by GET .../leads/?ordering= */
const LEADS_ORDERING_OPTIONS = {
  defaultOrdering: DEFAULT_LEADS_ORDERING,
  descFirstFields: LEADS_DESC_FIRST_FIELDS,
};

/** Parse filter/search/ordering/page from URL query params with safe defaults. */
function parseLeadsQuery(query) {
  const page = parseInt(query.page, 10);
  const pageSize = parseInt(query.page_size, 10);
  return {
    search: typeof query.search === "string" ? query.search : "",
    status: typeof query.status === "string" ? query.status : "all",
    pana_lifecycle_stage:
      typeof query.pana_lifecycle_stage === "string"
        ? query.pana_lifecycle_stage
        : "all",
    source: typeof query.source === "string" ? query.source : "all",
    industry: typeof query.industry === "string" ? query.industry : "all",
    interest_level:
      typeof query.interest_level === "string" ? query.interest_level : "all",
    score_range:
      typeof query.score_range === "string" ? query.score_range : "all",
    company_size:
      typeof query.company_size === "string" ? query.company_size : "all",
    annual_revenue:
      typeof query.annual_revenue === "string" ? query.annual_revenue : "all",
    team_id: typeof query.team_id === "string" ? query.team_id : "all",
    event_id: typeof query.event_id === "string" ? query.event_id : "all",
    attendee_type:
      typeof query.attendee_type === "string" ? query.attendee_type : "all",
    assigned_to:
      typeof query.assigned_to === "string" ? query.assigned_to : "all",
    created_from:
      typeof query.created_from === "string" ? query.created_from : "",
    created_to: typeof query.created_to === "string" ? query.created_to : "",
    ordering:
      typeof query.ordering === "string" ? query.ordering : DEFAULT_LEADS_ORDERING,
    page: Number.isFinite(page) && page > 0 ? page : 1,
    page_size: (PAGE_SIZE_OPTIONS as readonly number[]).includes(pageSize)
      ? pageSize
      : DEFAULT_PAGE_SIZE,
  };
}

/** Query keys that only route the page; anything else is list state. */
const LEADS_ROUTING_QUERY_KEYS = new Set(["workspaceId", "segment"]);

/** True when the URL already sets filters, search, sort or page. */
function hasLeadsListQueryState(query) {
  return Object.entries(query || {}).some(([key, value]) => {
    if (LEADS_ROUTING_QUERY_KEYS.has(key)) return false;
    if (Array.isArray(value)) return value.some((v) => String(v) !== "");
    return value !== undefined && value !== null && String(value) !== "";
  });
}

function normalizeRouterQueryRecord(query) {
  const out = {};
  for (const [key, raw] of Object.entries(query || {})) {
    if (raw === undefined || raw === null || raw === "") continue;
    if (Array.isArray(raw)) {
      const items = raw.map(String).filter((v) => v !== "");
      if (!items.length) continue;
      // Keep all values — collapsing to [0] made multi-`flt` adds look unchanged.
      out[key] = items.join("\u0001");
    } else {
      out[key] = String(raw);
    }
  }
  return JSON.stringify(
    Object.keys(out)
      .sort()
      .map((key) => [key, out[key]]),
  );
}

function buildLeadsUrlQuery(patch, router) {
  const current = parseLeadsQuery(router.query);
  const cfCurrent = parseLeadCustomFieldFilters(router.query);
  const next = { ...current, ...cfCurrent, ...patch };
  const q = {};
  if (next.search) q.search = next.search;
  if (next.status !== "all") q.status = next.status;
  if (next.pana_lifecycle_stage !== "all") {
    q.pana_lifecycle_stage = next.pana_lifecycle_stage;
  }
  if (next.source !== "all") q.source = next.source;
  if (next.industry !== "all") q.industry = next.industry;
  if (next.interest_level !== "all") q.interest_level = next.interest_level;
  if (next.score_range !== "all") q.score_range = next.score_range;
  if (next.company_size !== "all") q.company_size = next.company_size;
  if (next.annual_revenue !== "all") q.annual_revenue = next.annual_revenue;
  if (next.team_id !== "all") q.team_id = next.team_id;
  if (next.event_id !== "all") q.event_id = next.event_id;
  if (next.attendee_type !== "all") q.attendee_type = next.attendee_type;
  if (next.assigned_to !== "all") q.assigned_to = next.assigned_to;
  if (next.created_from) q.created_from = next.created_from;
  if (next.created_to) q.created_to = next.created_to;
  if (next.ordering !== DEFAULT_LEADS_ORDERING) q.ordering = next.ordering;
  if (next.page > 1) q.page = String(next.page);
  if (next.page_size !== DEFAULT_PAGE_SIZE) {
    q.page_size = String(next.page_size);
  }
  for (const [key, value] of Object.entries(next)) {
    if (!key.startsWith("cf_")) continue;
    if (value && value !== "all") {
      q[key] = String(value);
    }
  }
  // Condition filters (`flt`)
  if (Object.prototype.hasOwnProperty.call(patch, "flt")) {
    const flt = patch.flt;
    if (Array.isArray(flt) && flt.length > 0) q.flt = flt;
    else if (typeof flt === "string" && flt) q.flt = flt;
  } else if (router.query.flt) {
    q.flt = router.query.flt;
  }
  const nextQuery = mergeShallowQuery(router.pathname, router.query, q);
  return nextQuery;
}

/** Column ids must match sortField where applicable for ordering. */
const LEAD_BASE_LIST_COLUMNS = [
  {
    id: "name",
    label: "Lead",
    sortField: "display_name",
    alwaysVisible: true,
    defaultVisible: true,
    headClassName: "min-w-[9rem] whitespace-nowrap text-gray-700 font-semibold",
    headerButtonClassName:
      "inline-flex items-center rounded-md px-1 py-0.5 -ml-1 hover:bg-gray-200/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40",
  },
  {
    id: "company",
    label: "Company",
    sortField: "company",
    alwaysVisible: false,
    defaultVisible: true,
    headClassName:
      "min-w-[11rem] whitespace-nowrap text-gray-700 font-semibold",
    headerButtonClassName:
      "inline-flex items-center rounded-md px-1 py-0.5 -ml-1 hover:bg-gray-200/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40",
  },
  {
    id: "job_title",
    label: "Job Title",
    sortField: "job_title",
    alwaysVisible: false,
    defaultVisible: false,
    headClassName:
      "min-w-[12rem] whitespace-nowrap text-gray-700 font-semibold",
    headerButtonClassName:
      "inline-flex items-center rounded-md px-1 py-0.5 -ml-1 hover:bg-gray-200/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40",
  },
  {
    id: "email",
    label: "Email",
    sortField: "email",
    alwaysVisible: false,
    defaultVisible: true,
    headClassName:
      "min-w-[14rem] whitespace-nowrap text-gray-700 font-semibold",
    headerButtonClassName:
      "inline-flex items-center rounded-md px-1 py-0.5 -ml-1 hover:bg-gray-200/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40",
  },
  {
    id: "phone",
    label: "Phone",
    sortField: "phone",
    alwaysVisible: false,
    defaultVisible: true,
    headClassName:
      "min-w-[9.5rem] whitespace-nowrap text-gray-700 font-semibold",
    headerButtonClassName:
      "inline-flex items-center rounded-md px-1 py-0.5 -ml-1 hover:bg-gray-200/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40",
  },
  {
    id: "linkedin_url",
    label: "LinkedIn",
    sortField: "linkedin_url",
    alwaysVisible: false,
    defaultVisible: true,
    headClassName:
      "min-w-[9.5rem] whitespace-nowrap text-gray-700 font-semibold",
    headerButtonClassName:
      "inline-flex items-center rounded-md px-1 py-0.5 -ml-1 hover:bg-gray-200/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40",
  },
  {
    id: "consent_given",
    label: "Marketing consent",
    sortField: "consent_given",
    alwaysVisible: false,
    defaultVisible: true,
    headClassName: "whitespace-nowrap px-2 text-gray-700 font-semibold",
    headerButtonClassName:
      "inline-flex items-center rounded-md px-1 py-0.5 -ml-1 hover:bg-gray-200/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40",
  },
  {
    id: "notes",
    label: "Notes",
    sortField: "notes",
    alwaysVisible: false,
    defaultVisible: true,
    headClassName:
      "w-[13rem] min-w-[13rem] max-w-[16rem] whitespace-nowrap px-2 text-gray-700 font-semibold",
    headerButtonClassName:
      "inline-flex items-center rounded-md px-1 py-0.5 -ml-1 hover:bg-gray-200/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40",
  },
  {
    id: "tags",
    label: "Tags",
    sortField: "tags",
    alwaysVisible: false,
    defaultVisible: true,
    headClassName:
      "min-w-[12rem] whitespace-nowrap px-2 text-gray-700 font-semibold",
    headerButtonClassName:
      "inline-flex items-center rounded-md px-1 py-0.5 -ml-1 hover:bg-gray-200/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40",
  },
  {
    id: "event_name",
    label: "Event",
    sortField: "event_name",
    alwaysVisible: false,
    defaultVisible: true,
    headClassName:
      "min-w-[11rem] whitespace-nowrap text-gray-700 font-semibold",
    headerButtonClassName:
      "inline-flex items-center rounded-md px-1 py-0.5 -ml-1 hover:bg-gray-200/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40",
  },
  {
    id: "activations_attended",
    label: "Activities",
    sortField: "activations_attended",
    alwaysVisible: false,
    defaultVisible: true,
    columnGroup: "attribution",
    headClassName:
      "min-w-[12rem] whitespace-nowrap text-gray-700 font-semibold",
    headerButtonClassName:
      "inline-flex items-center rounded-md px-1 py-0.5 -ml-1 hover:bg-gray-200/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40",
  },
  {
    id: "pana_lifecycle_stage",
    label: "Lifecycle",
    sortField: "pana_lifecycle_stage",
    alwaysVisible: false,
    defaultVisible: true,
    headClassName:
      "min-w-[8.5rem] whitespace-nowrap px-2 text-gray-700 font-semibold",
    headerButtonClassName:
      "inline-flex items-center rounded-md px-1 py-0.5 -ml-1 hover:bg-gray-200/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40",
  },
  {
    id: "status",
    label: "Status",
    sortField: "status",
    alwaysVisible: false,
    defaultVisible: true,
    headClassName:
      "min-w-[8.5rem] whitespace-nowrap px-2 text-gray-700 font-semibold",
    headerButtonClassName:
      "inline-flex items-center rounded-md px-1 py-0.5 -ml-1 hover:bg-gray-200/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40",
  },
  {
    id: "event_interest_level",
    label: "Lead Type",
    sortField: "event_interest_level",
    alwaysVisible: false,
    defaultVisible: true,
    headClassName:
      "min-w-[8.5rem] whitespace-nowrap px-2 text-gray-700 font-semibold",
    headerButtonClassName:
      "inline-flex items-center rounded-md px-1 py-0.5 -ml-1 hover:bg-gray-200/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40",
  },
  {
    id: "next_follow_up_date",
    label: "Next Follow Up",
    sortField: "next_follow_up_date",
    alwaysVisible: false,
    defaultVisible: true,
    headClassName:
      "min-w-[10rem] whitespace-nowrap text-gray-700 font-semibold",
    headerButtonClassName:
      "inline-flex items-center rounded-md px-1 py-0.5 -ml-1 hover:bg-gray-200/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40",
  },
  {
    id: "source",
    label: "Source",
    sortField: "source",
    alwaysVisible: false,
    defaultVisible: true,
    headClassName:
      "min-w-[8.5rem] whitespace-nowrap px-2 text-gray-700 font-semibold",
    headerButtonClassName:
      "inline-flex items-center rounded-md px-1 py-0.5 -ml-1 hover:bg-gray-200/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40",
  },
  {
    id: "assigned_to",
    label: "Assigned to",
    sortField: "assigned_to",
    alwaysVisible: false,
    defaultVisible: true,
    columnGroup: "people",
    headClassName:
      "min-w-[10rem] whitespace-nowrap text-gray-700 font-semibold",
    headerButtonClassName:
      "inline-flex items-center rounded-md px-1 py-0.5 -ml-1 hover:bg-gray-200/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40",
  },
  {
    id: "captured_by",
    label: "Created by",
    sortField: "captured_by",
    alwaysVisible: false,
    defaultVisible: false,
    columnGroup: "people",
    headClassName:
      "min-w-[10rem] whitespace-nowrap text-gray-700 font-semibold",
    headerButtonClassName:
      "inline-flex items-center rounded-md px-1 py-0.5 -ml-1 hover:bg-gray-200/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40",
  },
  ...buildLeadAttributionListColumns(),
  ...buildLeadLocationListColumns(),
  {
    id: "captured_at",
    label: "Captured",
    sortField: "captured_at",
    alwaysVisible: false,
    defaultVisible: false,
    headClassName:
      "min-w-[10rem] whitespace-nowrap text-gray-700 font-semibold",
    headerButtonClassName:
      "inline-flex items-center rounded-md px-1 py-0.5 -ml-1 hover:bg-gray-200/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40",
  },
  {
    id: "created_at",
    label: "Created",
    sortField: "created_at",
    alwaysVisible: false,
    defaultVisible: true,
    headClassName:
      "min-w-[10rem] whitespace-nowrap text-gray-700 font-semibold",
    headerButtonClassName:
      "inline-flex items-center rounded-md px-1 py-0.5 -ml-1 hover:bg-gray-200/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40",
  },
  {
    id: "updated_at",
    label: "Last updated",
    sortField: "updated_at",
    alwaysVisible: false,
    defaultVisible: true,
    headClassName:
      "min-w-[12rem] whitespace-nowrap text-gray-700 font-semibold",
    headerButtonClassName:
      "inline-flex items-center rounded-md px-1 py-0.5 -ml-1 hover:bg-gray-200/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40",
  },
];

export default function Leads() {
  const router = useRouter();
  const reportTab = useModuleReportTab();
  const { data: userData, isLoading: profileLoading } = useSWR(
    "user-profile",
    () => apiClient.getMe(),
  );
  const pathWorkspaceId =
    router.isReady && router.query.workspaceId
      ? String(
          Array.isArray(router.query.workspaceId)
            ? router.query.workspaceId[0]
            : router.query.workspaceId,
        )
      : null;
  const workspaceId = pathWorkspaceId || userData?.active_workspace?.id;
  const { canViewReports, isLoading: reportAccessLoading } = useModuleReportAccess(
    "/events/[workspaceId]/leads",
    workspaceId,
  );

  if (reportTab === "reports" && workspaceId) {
    if (reportAccessLoading) {
      return (
        <div className="flex h-full min-h-[min(480px,70vh)] min-w-0 w-full flex-col rounded-lg bg-white">
          <SectionLoader className="min-h-[min(480px,70vh)] flex-1" />
        </div>
      );
    }
    if (!canViewReports) {
      return (
        <div className="flex h-full min-h-0 w-full flex-col bg-white px-4 py-8 lg:px-6">
          <ModuleReportAccessDenied moduleLabel="lead reports" />
        </div>
      );
    }
    return (
      <div className="flex h-full min-h-0 w-full flex-col bg-white">
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-4 pb-4 pt-4 lg:px-6 lg:pb-6">
          <LeadsReports workspaceId={workspaceId} />
        </div>
      </div>
    );
  }

  if (reportTab === "tasks" && workspaceId) {
    return (
      <div className="flex h-full min-h-0 w-full flex-col bg-white">
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-4 pb-4 pt-4 lg:px-6 lg:pb-6">
          <LeadsMyTasks workspaceId={workspaceId} />
        </div>
      </div>
    );
  }

  if (!workspaceId) {
    return (
      <div className="flex h-full min-h-[min(480px,70vh)] min-w-0 w-full flex-col rounded-lg bg-white">
        <SectionLoader className="min-h-[min(480px,70vh)] flex-1" />
      </div>
    );
  }

  return (
    <LeadsListPage
      workspaceId={workspaceId}
      profileLoading={profileLoading}
      currentUserId={
        userData?.user?.id ? String(userData.user.id) : null
      }
    />
  );
}

function LeadsListPage({ workspaceId, profileLoading, currentUserId }) {
  const router = useRouter();
  const { setActions, clearHeader } = useHeader();
  const [leads, setLeads] = useState([]);
  const [loading, setLoading] = useState(true);
  const [accessDenied, setAccessDenied] = useState(false);
  const [totalCount, setTotalCount] = useState(0);

  const {
    canView,
    canCreate,
    canDelete,
    canEdit,
    isLoading: permissionsLoading,
  } = usePermissions(workspaceId);

  const {
    isQuotaAtLimit,
    usage: planUsage,
    entitlements,
    billingLoaded,
    shiftUsage,
    mutate: mutateBilling,
  } = useWorkspaceBilling(workspaceId);
  const contactsLimitReached =
    billingLoaded &&
    quotaEnforced(entitlements) &&
    isQuotaAtLimit("contacts");
  const contactsLimitMessage = contactsLimitReachedMessage(planUsage?.contacts);

  const permissions = {
    canCreate: canCreate("lead"),
    canEdit: canEdit("lead"),
    canDelete: canDelete("lead"),
    canView: canView("lead"),
  };

  const canLoadLeadData =
    Boolean(workspaceId) && !permissionsLoading && permissions.canView;

  // Wait for router.isReady so query params are stable (avoids a duplicate fetch).
  const {
    search,
    status,
    pana_lifecycle_stage,
    source,
    industry,
    interest_level,
    score_range,
    company_size,
    annual_revenue,
    team_id,
    event_id,
    attendee_type,
    assigned_to,
    created_from,
    created_to,
    ordering,
    page: currentPage,
    page_size: pageSize,
  } = useMemo(
    () => parseLeadsQuery(router.isReady ? router.query : {}),
    [router.isReady, router.query],
  );

  const customFieldFilters = useMemo(
    () => parseLeadCustomFieldFilters(router.isReady ? router.query : {}),
    [router.isReady, router.query],
  );

  const customFieldFiltersKey = useMemo(
    () => JSON.stringify(customFieldFilters),
    [customFieldFilters],
  );

  // Persist page/filters in session so detail "back" restores this list URL.
  useEffect(() => {
    if (!router.isReady || !workspaceId) return;
    if (router.pathname !== "/events/[workspaceId]/leads") return;
    if (String(router.query.segment || "") === "reports") return;
    saveListReturnUrl(workspaceId, "/leads", router.asPath);
  }, [
    router.isReady,
    router.pathname,
    router.asPath,
    router.query.segment,
    workspaceId,
  ]);

  const conditionFilters = useMemo(
    () => parseConditionsFromQuery(router.isReady ? router.query : {}),
    [router.isReady, router.query],
  );

  const conditionFiltersKey = useMemo(
    () => JSON.stringify(conditionFilters.map((c) => [c.field, c.operator, c.value])),
    [conditionFilters],
  );

  const filters = {
    status,
    pana_lifecycle_stage,
    source,
    industry,
    interest_level,
    score_range,
    company_size,
    annual_revenue,
    team_id,
    event_id,
    attendee_type,
    assigned_to,
    created_from,
    created_to,
    ...customFieldFilters,
  };

  const [searchInput, setSearchInput] = useState(search);

  const [debouncedSearch, setDebouncedSearch] = useState(search);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [isCardScanModalOpen, setIsCardScanModalOpen] = useState(false);
  const [exportingLeads, setExportingLeads] = useState(false);
  const [bulkAssigning, setBulkAssigning] = useState(false);
  const [bulkPushingHubspot, setBulkPushingHubspot] = useState(false);
  const [bulkPushingPipedrive, setBulkPushingPipedrive] = useState(false);
  const [bulkPushingZohoCrm, setBulkPushingZohoCrm] = useState(false);
  const [bulkPushingDynamics, setBulkPushingDynamics] = useState(false);
  const [bulkPushingSalesforce, setBulkPushingSalesforce] = useState(false);
  const [bulkPushingAttio, setBulkPushingAttio] = useState(false);
  const [pushingHubspotLeadId, setPushingHubspotLeadId] = useState<string | null>(null);
  const [pushingPipedriveLeadId, setPushingPipedriveLeadId] = useState<string | null>(null);
  const [pushingZohoCrmLeadId, setPushingZohoCrmLeadId] = useState<string | null>(null);
  const [pushingDynamicsLeadId, setPushingDynamicsLeadId] = useState<string | null>(null);
  const [pushingSalesforceLeadId, setPushingSalesforceLeadId] = useState<string | null>(null);
  const [pushingAttioLeadId, setPushingAttioLeadId] = useState<string | null>(null);
  const [selectedLeadIds, setSelectedLeadIds] = useState<string[]>([]);
  // Snapshot of the selection when bulk Enrich opens (selection may change later).
  const [bulkEnrichIds, setBulkEnrichIds] = useState<string[] | null>(null);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deleteTargetIds, setDeleteTargetIds] = useState<string[]>([]);
  const [updatingStatusLeadId, setUpdatingStatusLeadId] = useState<string | null>(
    null,
  );
  const [updatingLifecycleLeadId, setUpdatingLifecycleLeadId] = useState<
    string | null
  >(null);
  const [updatingConsentLeadId, setUpdatingConsentLeadId] = useState<
    string | null
  >(null);
  const [updatingLeadTypeLeadId, setUpdatingLeadTypeLeadId] = useState<
    string | null
  >(null);
  const [updatingSourceLeadId, setUpdatingSourceLeadId] = useState<
    string | null
  >(null);
  const [updatingEventLeadId, setUpdatingEventLeadId] = useState<
    string | null
  >(null);
  const [enrichingLeadId, setEnrichingLeadId] = useState<string | null>(null);
  const [enrichingField, setEnrichingField] = useState<"email" | "phone" | "linkedin" | null>(
    null,
  );
  const [phonePendingLeadIds, setPhonePendingLeadIds] = useState<Set<string>>(
    () => new Set(),
  );

  const pushQuery = useCallback(
    (patch) => {
      if (!router.isReady) return;
      const nextQuery = buildLeadsUrlQuery(patch, router);
      if (
        normalizeRouterQueryRecord(router.query) ===
        normalizeRouterQueryRecord(nextQuery)
      ) {
        return;
      }
      router.push(
        {
          pathname: router.pathname,
          query: nextQuery,
        },
        undefined,
        {
          shallow: true,
        },
      );
    },
    [router],
  );

  const [viewSettingsOpen, setViewSettingsOpen] = useState(false);
  const [editingViewId, setEditingViewId] = useState<string | null>(null);
  // Saved views arrive async; restoring the active view waits for them. Keyed
  // by workspace so a workspace switch never restores the previous one's view.
  const [leadsPrefsWorkspaceId, setLeadsPrefsWorkspaceId] = useState<
    string | null
  >(null);
  const [viewActionsId, setViewActionsId] = useState(null);
  const [unsavedSaveDialogOpen, setUnsavedSaveDialogOpen] = useState(false);
  const [unsavedSaveTargetView, setUnsavedSaveTargetView] = useState(null);
  const [leadsTableUi, setLeadsTableUi] = useState(emptyLeadsListingState);
  const [builtInLeadsViewLabel, setBuiltInLeadsViewLabel] = useState(
    DEFAULT_LEADS_VIEW_LABEL,
  );
  const [workingColumnVisibility, setWorkingColumnVisibility] = useState({});
  const [workingColumnDisplayOrder, setWorkingColumnDisplayOrder] = useState(
    [],
  );
  const [workingColumnLabels, setWorkingColumnLabels] = useState<
    Record<string, string>
  >({});

  const pathWorkspaceId =
    router.isReady && router.query.workspaceId
      ? String(
          Array.isArray(router.query.workspaceId)
            ? router.query.workspaceId[0]
            : router.query.workspaceId,
        )
      : null;

  // Drop stale rows immediately when the workspace segment in the URL changes.
  useEffect(() => {
    if (!pathWorkspaceId) return;
    setLeads([]);
    setTotalCount(0);
    setSelectedLeadIds([]);
    setLoading(true);
  }, [pathWorkspaceId]);

  const { data: leadCustomFieldData } = useSWR(
    canLoadLeadData ? `custom-fields-lead-table-${workspaceId}` : null,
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

  const filterableCustomFields = useMemo(
    () => leadCustomFieldDefinitions.filter(isFilterableLeadCustomField),
    [leadCustomFieldDefinitions],
  );

  const leadListColumns = useMemo(() => {
    return [
      ...LEAD_BASE_LIST_COLUMNS,
      ...buildLeadCustomFieldColumns(leadCustomFieldDefinitions),
    ];
  }, [leadCustomFieldDefinitions]);

  const { savedViews, activeViewId } = useMemo(
    () => deriveLeadsColumnState(leadsTableUi, leadListColumns),
    [leadsTableUi, leadListColumns],
  );

  const predefinedViewContext = useMemo(
    () => ({ userId: currentUserId }),
    [currentUserId],
  );

  const prefsHydratedRef = useRef(false);

  useEffect(() => {
    prefsHydratedRef.current = false;
  }, [workspaceId]);

  const visibleColumnsOrdered = useMemo(
    () =>
      buildVisibleColumnsOrdered(
        workingColumnDisplayOrder,
        workingColumnVisibility,
        leadListColumns,
        workingColumnLabels,
      ),
    [workingColumnDisplayOrder, workingColumnVisibility, workingColumnLabels, leadListColumns],
  );

  const leadViewColumnDefs = useMemo(
    () =>
      leadListColumns.map((c) => ({
        key: c.id,
        label: c.label,
      })),
    [leadListColumns],
  );

  const defaultSelectedLeadViewColumns = useMemo(
    () =>
      leadListColumns.filter((c) => workingColumnVisibility[c.id]).map(
        (c) => c.id,
      ),
    [workingColumnVisibility, leadListColumns],
  );

  // Keep local search + debounced value in sync when URL changes (back/forward, filters).
  useEffect(() => {
    setSearchInput(search);
    setDebouncedSearch(search);
  }, [search]);

  useEffect(() => {
    const timer = setTimeout(() => {
      const trimmed = searchInput.trim();
      setDebouncedSearch(trimmed);
      if (trimmed !== search) {
        pushQuery({ search: trimmed, page: 1 });
      }
    }, 500);
    return () => clearTimeout(timer);
  }, [searchInput, search, pushQuery]);

  const { statuses, statusMap } = useLeadStatuses(workspaceId, {
    enabled: canLoadLeadData,
  });
  const { sources: apiLeadSources, sourceMap: apiLeadSourceMap } =
    useLeadSources();

  const { data: workspaceEventsData } = useSWR(
    canLoadLeadData ? `leads-filter-events-${workspaceId}` : null,
    () => listEvents(workspaceId, { segment: "all", page_size: 500 }),
    { shouldRetryOnError: false, revalidateOnFocus: false, errorRetryCount: 0 },
  );
  const workspaceEventsList = useMemo(
    () => normalizeEventsList(workspaceEventsData),
    [workspaceEventsData],
  );

  const conditionFields: FilterFieldDef[] = useMemo(() => {
    const statusOptions = (statuses || []).map((s) => ({
      value: s.slug,
      label: s.name || s.label || s.slug,
    }));
    const sourceOptions = apiLeadSources
      .filter((o) => o.value !== "all")
      .map((o) => ({ value: o.value, label: o.label }));
    const eventOptions = workspaceEventsList
      .map((event) => ({
        value: String(event.id),
        label: String(event.name || "").trim() || "Untitled event",
      }))
      .filter((opt) => opt.value);

    return LEAD_CONDITION_FIELDS.map((field) => {
      if (field.key === "status") {
        return { ...field, options: statusOptions };
      }
      if (field.key === "source") {
        return { ...field, options: sourceOptions };
      }
      if (field.key === "event") {
        return { ...field, options: eventOptions };
      }
      return field;
    });
  }, [statuses, workspaceEventsList, apiLeadSources]);

  const handleConditionsChange = useCallback(
    (next: FilterCondition[]) => {
      const { flt } = conditionsToQueryParams(next);
      pushQuery({ flt, page: 1 });
    },
    [pushQuery],
  );

  const handleAddCondition = useCallback(() => {
    const field = conditionFields[0];
    const next: FilterCondition = {
      id: `c-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      field: field?.key || "company",
      operator: field ? defaultOperatorForType(field.type) : "contains",
      value: "",
    };
    handleConditionsChange([...conditionFilters, next]);
  }, [conditionFields, conditionFilters, handleConditionsChange]);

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
        await apiClient.patch(`/v1/${workspaceId}/leads/${lead.slug || lead.id}/`, {
          status: newStatus,
        });
        toast.success(
          `Status updated to ${statusLabel(newStatus, statusMap)}`,
        );
      } catch (error: any) {
        setLeads((prev) =>
          prev.map((row) =>
            String(row.id) === leadId
              ? { ...row, status: previousStatus }
              : row,
          ),
        );
        toast.error(error?.message || "Failed to update status");
      } finally {
        setUpdatingStatusLeadId(null);
      }
    },
    [workspaceId, statusMap],
  );

  const handleLeadLifecycleChange = useCallback(
    async (lead: any, newStage: string) => {
      if (!workspaceId) return;
      const previousStage = resolvePanaLifecycleStage(lead);
      if (previousStage === newStage) return;

      const leadId = String(lead.id);
      setUpdatingLifecycleLeadId(leadId);
      setLeads((prev) =>
        prev.map((row) =>
          String(row.id) === leadId
            ? {
                ...row,
                contact: {
                  ...(row.contact || {}),
                  pana_lifecycle_stage: newStage,
                },
              }
            : row,
        ),
      );

      try {
        const updated = await apiClient.patch(
          `/v1/${workspaceId}/leads/${lead.slug || lead.id}/`,
          { pana_lifecycle_stage: newStage },
        );
        setLeads((prev) =>
          prev.map((row) =>
            String(row.id) === leadId
              ? {
                  ...row,
                  contact: updated?.contact ?? {
                    ...(row.contact || {}),
                    pana_lifecycle_stage: newStage,
                  },
                }
              : row,
          ),
        );
        toast.success(`Lifecycle updated to ${panaLifecycleLabel(newStage)}`);
      } catch (error: any) {
        setLeads((prev) =>
          prev.map((row) =>
            String(row.id) === leadId
              ? {
                  ...row,
                  contact: {
                    ...(row.contact || {}),
                    pana_lifecycle_stage: previousStage,
                  },
                }
              : row,
          ),
        );
        toast.error(error?.message || "Failed to update lifecycle");
      } finally {
        setUpdatingLifecycleLeadId(null);
      }
    },
    [workspaceId],
  );

  const handleLeadConsentChange = useCallback(
    async (lead: any, given: boolean) => {
      if (!workspaceId || Boolean(lead.consent_given) === given) return;

      const leadId = String(lead.id);
      const previous = {
        consent_given: Boolean(lead.consent_given),
        consent_at: lead.consent_at ?? null,
      };
      setUpdatingConsentLeadId(leadId);
      setLeads((prev) =>
        prev.map((row) =>
          String(row.id) === leadId ? { ...row, consent_given: given } : row,
        ),
      );

      try {
        const updated = await apiClient.patch(
          `/v1/${workspaceId}/leads/${lead.slug || lead.id}/`,
          { consent_given: given },
        );
        setLeads((prev) =>
          prev.map((row) =>
            String(row.id) === leadId
              ? {
                  ...row,
                  consent_given: updated?.consent_given ?? given,
                  consent_at: updated?.consent_at ?? null,
                }
              : row,
          ),
        );
        toast.success(
          given ? "Marketing consent recorded" : "Marketing consent removed",
        );
      } catch (error: any) {
        setLeads((prev) =>
          prev.map((row) =>
            String(row.id) === leadId ? { ...row, ...previous } : row,
          ),
        );
        toast.error(error?.message || "Failed to update marketing consent");
      } finally {
        setUpdatingConsentLeadId(null);
      }
    },
    [workspaceId],
  );

  const handleLeadTypeChange = useCallback(
    async (lead: any, newLevel: string) => {
      if (!workspaceId) return;
      const nextLevel = (newLevel || "").trim().toLowerCase();
      const previousLevel = (lead.event_interest_level || "").trim().toLowerCase();
      if (previousLevel === nextLevel) return;

      const leadId = String(lead.id);
      const previousScore = lead.lead_score;
      setUpdatingLeadTypeLeadId(leadId);
      setLeads((prev) =>
        prev.map((row) =>
          String(row.id) === leadId
            ? { ...row, event_interest_level: nextLevel || null }
            : row,
        ),
      );

      try {
        const updated = await apiClient.patch(
          `/v1/${workspaceId}/leads/${lead.slug || lead.id}/`,
          { event_interest_level: nextLevel },
        );
        setLeads((prev) =>
          prev.map((row) =>
            String(row.id) === leadId
              ? {
                  ...row,
                  event_interest_level:
                    updated?.event_interest_level ?? (nextLevel || null),
                  lead_score:
                    updated?.lead_score !== undefined
                      ? updated.lead_score
                      : row.lead_score,
                }
              : row,
          ),
        );
        toast.success(
          nextLevel
            ? `Lead type updated to ${labelForOption(nextLevel, INTEREST_LEVEL_OPTIONS)}`
            : "Lead type cleared",
        );
      } catch (error: any) {
        setLeads((prev) =>
          prev.map((row) =>
            String(row.id) === leadId
              ? {
                  ...row,
                  event_interest_level: previousLevel || null,
                  lead_score: previousScore,
                }
              : row,
          ),
        );
        toast.error(error?.message || "Failed to update lead type");
      } finally {
        setUpdatingLeadTypeLeadId(null);
      }
    },
    [workspaceId],
  );

  const handleLeadSourceChange = useCallback(
    async (lead: any, newSource: string) => {
      if (!workspaceId) return;
      const leadId = String(lead.id);
      const previousSource = lead.source;
      if (previousSource === newSource) return;

      setUpdatingSourceLeadId(leadId);
      setLeads((prev) =>
        prev.map((row) =>
          String(row.id) === leadId ? { ...row, source: newSource } : row,
        ),
      );

      try {
        const updated = await apiClient.patch(
          `/v1/${workspaceId}/leads/${lead.slug || lead.id}/`,
          { source: newSource },
        );
        setLeads((prev) =>
          prev.map((row) =>
            String(row.id) === leadId
              ? { ...row, source: updated?.source ?? newSource }
              : row,
          ),
        );
        const label =
          apiLeadSourceMap.get(newSource) ||
          leadSourceLabel(newSource, lead.raw_payload, lead.event_channel, apiLeadSourceMap);
        toast.success(`Source updated to ${label}`);
      } catch (error: any) {
        setLeads((prev) =>
          prev.map((row) =>
            String(row.id) === leadId ? { ...row, source: previousSource } : row,
          ),
        );
        toast.error(error?.message || "Failed to update source");
      } finally {
        setUpdatingSourceLeadId(null);
      }
    },
    [workspaceId, apiLeadSourceMap],
  );

  const handleLeadEventChange = useCallback(
    async (lead: any, eventId: string | null) => {
      if (!workspaceId) return;
      const leadId = String(lead.id);
      const previousEvent = lead.event ?? null;
      const nextEvent = eventId
        ? workspaceEventsList.find((e: any) => String(e.id) === eventId) || {
            id: eventId,
          }
        : null;

      setUpdatingEventLeadId(leadId);
      setLeads((prev) =>
        prev.map((row) =>
          String(row.id) === leadId ? { ...row, event: nextEvent } : row,
        ),
      );

      try {
        const updated = await apiClient.patch(
          `/v1/${workspaceId}/leads/${lead.slug || lead.id}/`,
          { event_id: eventId },
        );
        setLeads((prev) =>
          prev.map((row) =>
            String(row.id) === leadId
              ? { ...row, event: updated?.event ?? nextEvent }
              : row,
          ),
        );
        toast.success(
          nextEvent?.name ? `Event updated to ${nextEvent.name}` : "Event removed",
        );
      } catch (error: any) {
        setLeads((prev) =>
          prev.map((row) =>
            String(row.id) === leadId ? { ...row, event: previousEvent } : row,
          ),
        );
        toast.error(error?.message || "Failed to update event");
      } finally {
        setUpdatingEventLeadId(null);
      }
    },
    [workspaceId, workspaceEventsList],
  );

  const handleLeadAssigneeChange = useCallback(
    async (lead: any, userId: string | null) => {
      if (!workspaceId) return;

      const leadId = String(lead.id);
      const previousAssignee = lead.assigned_to ?? null;
      const nextAssigneeId = userId ? String(userId) : null;
      const currentAssigneeId = previousAssignee?.id
        ? String(previousAssignee.id)
        : null;
      if (currentAssigneeId === nextAssigneeId) return;

      setLeads((prev) =>
        prev.map((row) =>
          String(row.id) === leadId
            ? {
                ...row,
                assigned_to: userId ? { id: userId } : null,
              }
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
                  assigned_to: updated?.assigned_to ?? (userId ? { id: userId } : null),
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

  const handleLeadTagsChange = useCallback(
    async (lead: any, nextTags: Array<{ tag_id: string; title: string; color: string }>) => {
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
    (leadId: string, preview: { notes_count: number; latest_note: any }) => {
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

  const handleLeadContactEnrich = useCallback(
    async (lead: any, field?: "email" | "phone" | "linkedin") => {
      if (!workspaceId || !permissions.canEdit) return;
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
    [workspaceId, permissions.canEdit],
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
        // Preview refresh is best-effort after sheet close.
      }
    },
    [workspaceId, handleNotesPreviewChange],
  );

  const {
    isHubSpotConnected,
    isPipedriveConnected,
    isZohoCrmConnected,
    isDynamicsConnected,
    isSalesforceConnected,
    isAttioConnected,
  } = useIntegrations(workspaceId, {
    loadExtendedStatus: false,
  });


  const leadDetailHref = useCallback(
    (lead: any) =>
      workspacePath(workspaceId, `/leads/${lead.slug || lead.id}`),
    [workspaceId],
  );

  const navigateToLead = useCallback(
    (lead: any) => {
      if (!workspaceId || !permissions.canView) return;
      void router.push({
        pathname: "/events/[workspaceId]/leads/[id]",
        query: {
          workspaceId,
          id: String(lead.slug || lead.id),
        },
      });
    },
    [router, workspaceId, permissions.canView],
  );

  const renderLeadTableCellWithStatus = useCallback(
    (
      lead: any,
      col: any,
      rowOpts?: {
        rowSelected?: boolean;
        statusStickyRightClass?: string;
        nameStickyLeftClass?: string;
      },
    ) => {
      const showCrmPush =
        permissions.canEdit &&
        (isHubSpotConnected ||
          isPipedriveConnected ||
          isZohoCrmConnected ||
          isDynamicsConnected ||
          isSalesforceConnected ||
          isAttioConnected);
      const actionsLayout = leadTableActionsColumnLayout({
        canEdit: permissions.canEdit,
        canDelete: permissions.canDelete,
        showPushMenu: Boolean(showCrmPush),
      });
      return renderLeadTableCell(lead, col, {
        statusMap,
        statuses,
        onStatusChange: handleLeadStatusChange,
        updatingStatusLeadId,
        onLifecycleChange: permissions.canEdit
          ? handleLeadLifecycleChange
          : undefined,
        updatingLifecycleLeadId,
        onConsentChange: permissions.canEdit
          ? handleLeadConsentChange
          : undefined,
        updatingConsentLeadId,
        onLeadTypeChange: permissions.canEdit
          ? handleLeadTypeChange
          : undefined,
        updatingLeadTypeLeadId,
        onSourceChange: permissions.canEdit
          ? handleLeadSourceChange
          : undefined,
        updatingSourceLeadId,
        leadSources: apiLeadSources,
        leadSourceMap: apiLeadSourceMap,
        events: workspaceEventsList,
        onEventChange: permissions.canEdit ? handleLeadEventChange : undefined,
        updatingEventLeadId,
        workspaceId,
        onAssigneeChange: handleLeadAssigneeChange,
        canEditAssignee: permissions.canEdit,
        onTagsChange: handleLeadTagsChange,
        canEditTags: permissions.canEdit,
        showRowActions: Boolean(
          permissions.canEdit || permissions.canDelete || showCrmPush,
        ),
        statusStickyRightClass:
          rowOpts?.statusStickyRightClass || actionsLayout.statusRightClass,
        nameStickyLeftClass: rowOpts?.nameStickyLeftClass,
        rowSelected: rowOpts?.rowSelected,
        leadDetailHref: permissions.canView ? leadDetailHref : undefined,
        onEnrichLead: permissions.canEdit ? handleLeadContactEnrich : undefined,
        enrichingLeadId,
        enrichingField,
        phonePendingLeadIds,
        canEnrich: permissions.canEdit,
      });
    },
    [
      statusMap,
      statuses,
      handleLeadStatusChange,
      handleLeadLifecycleChange,
      handleLeadConsentChange,
      handleLeadTypeChange,
      handleLeadSourceChange,
      handleLeadEventChange,
      handleLeadAssigneeChange,
      handleLeadTagsChange,
      updatingStatusLeadId,
      updatingLifecycleLeadId,
      updatingConsentLeadId,
      updatingLeadTypeLeadId,
      updatingSourceLeadId,
      updatingEventLeadId,
      workspaceEventsList,
      apiLeadSources,
      apiLeadSourceMap,
      workspaceId,
      permissions.canEdit,
      permissions.canDelete,
      permissions.canView,
      leadDetailHref,
      isHubSpotConnected,
      isPipedriveConnected,
      isZohoCrmConnected,
      isDynamicsConnected,
      isSalesforceConnected,
      isAttioConnected,
      handleLeadContactEnrich,
      enrichingLeadId,
      enrichingField,
      phonePendingLeadIds,
    ],
  );

  const { data: teamsRaw } = useSWR(
    workspaceId ? `workspace-teams-${workspaceId}` : null,
    () => apiClient.listTeams(workspaceId),
  );
  const teamsList = Array.isArray(teamsRaw)
    ? teamsRaw
    : teamsRaw?.results || [];

  const persistLeadsTableUi = async (nextUi) => {
    if (!workspaceId) return;
    try {
      await apiClient.patchWorkspaceMemberUiPreferences(
        workspaceId,
        leadsListingPatch(nextUi),
      );
    } catch (e) {
      console.error("Failed to save table views", e);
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
          setLeadsTableUi(emptyLeadsListingState());
          setLeadsPrefsWorkspaceId(workspaceId);
          return;
        }
        const apiLabel = res?.listing_view_defaults?.leads?.label;
        if (typeof apiLabel === "string" && apiLabel.trim()) {
          setBuiltInLeadsViewLabel(apiLabel.trim());
        } else {
          setBuiltInLeadsViewLabel(DEFAULT_LEADS_VIEW_LABEL);
        }
        const fromPrefs = leadsListingFromPreferences(res?.ui_preferences);
        let raw = fromPrefs.raw;
        if (fromPrefs.seeded) {
          // One-time copy into this product's key; if saving it fails, still
          // show the views now and retry on the next visit.
          try {
            await apiClient.patchWorkspaceMemberUiPreferences(
              workspaceId,
              leadsListingPatch(raw),
            );
          } catch (seedError) {
            console.warn("Failed to save copied table views", seedError);
          }
        }
        if (isLeadsListingEmpty(raw)) {
          const migrated = migrateLocalStorageToLeadsListing(
            workspaceId,
            leadListColumns,
          );
          if (migrated) {
            await apiClient.patchWorkspaceMemberUiPreferences(
              workspaceId,
              leadsListingPatch(migrated),
            );
            raw = migrated;
          }
        }
        if (cancelled) return;
        setLeadsTableUi(normalizeLeadsListingState(raw, leadListColumns));
        setLeadsPrefsWorkspaceId(workspaceId);
      } catch (e) {
        // Falls back to local/default views below; warn so dev doesn't show an error overlay.
        console.warn("Failed to load UI preferences", e);
        if (cancelled) return;
        const migrated = migrateLocalStorageToLeadsListing(
          workspaceId,
          leadListColumns,
        );
        setLeadsTableUi(migrated || emptyLeadsListingState());
        setLeadsPrefsWorkspaceId(workspaceId);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [workspaceId]);

  useEffect(() => {
    setLeadsTableUi((prev) => normalizeLeadsListingState(prev, leadListColumns));
  }, [leadListColumns]);

  const activePersistedSnapshot = useMemo(
    () =>
      getActiveLeadsViewSnapshot(
        leadsTableUi,
        leadListColumns,
        {
          filters: DEFAULT_LEADS_FILTERS,
          search: "",
          ordering: DEFAULT_LEADS_ORDERING,
        },
        predefinedViewContext,
      ),
    [leadsTableUi, leadListColumns, predefinedViewContext],
  );

  const workingSnapshot = useMemo(() => {
    const flt = conditionsToQueryParams(conditionFilters).flt;
    return buildLeadsTableSnapshot({
      // Merge defaults so new filter keys (e.g. pana_lifecycle_stage) match
      // predefined/default view snapshots even when absent from the URL.
      // Include `flt` so ConditionFilterBar changes mark the view dirty.
      filters: {
        ...DEFAULT_LEADS_FILTERS,
        ...filters,
        flt: Array.isArray(flt) ? flt : [],
      },
      search,
      ordering,
      columnDisplayOrder: workingColumnDisplayOrder,
      columnVisibility: workingColumnVisibility,
      columnLabels: workingColumnLabels,
      columns: leadListColumns,
    });
  }, [
    filters,
    conditionFilters,
    search,
    ordering,
    workingColumnDisplayOrder,
    workingColumnVisibility,
    workingColumnLabels,
    leadListColumns,
  ]);

  const hasUnsavedViewChanges = useMemo(
    () =>
      !areLeadsTableSnapshotsEqual(activePersistedSnapshot, workingSnapshot),
    [activePersistedSnapshot, workingSnapshot],
  );

  // Filters, search or sort changed (column changes ignored). All Leads only
  // stores column overrides, so these can only be kept in a new view.
  const hasUnsavedQueryChanges = useMemo(
    () =>
      !areLeadsTableSnapshotsEqual(activePersistedSnapshot, {
        ...workingSnapshot,
        order: activePersistedSnapshot.order,
        columnLabels: activePersistedSnapshot.columnLabels,
      }),
    [activePersistedSnapshot, workingSnapshot],
  );

  // Built-in views are read-only, so saving opens the new-view dialog.
  const unsavedSaveCreatesNewView =
    isPredefinedLeadsViewId(activeViewId) &&
    (activeViewId !== DEFAULT_LEADS_VIEW_ID || hasUnsavedQueryChanges);

  useEffect(() => {
    const viewState = deriveLeadsColumnState(leadsTableUi, leadListColumns);
    setWorkingColumnVisibility((prev) => {
      const next = viewState.columnVisibility;
      const prevKeys = Object.keys(prev);
      const nextKeys = Object.keys(next);
      if (
        prevKeys.length === nextKeys.length &&
        nextKeys.every((key) => prev[key] === next[key])
      ) {
        return prev;
      }
      return next;
    });
    setWorkingColumnDisplayOrder((prev) => {
      const next = viewState.columnDisplayOrder;
      if (
        prev.length === next.length &&
        prev.every((value, index) => value === next[index])
      ) {
        return prev;
      }
      return next;
    });
    setWorkingColumnLabels((prev) => {
      const next = viewState.columnLabels || {};
      const prevKeys = Object.keys(prev);
      const nextKeys = Object.keys(next);
      if (
        prevKeys.length === nextKeys.length &&
        nextKeys.every((key) => prev[key] === next[key])
      ) {
        return prev;
      }
      return next;
    });
  }, [activeViewId, leadsTableUi, leadListColumns]);

  const applySnapshotToQuery = useCallback(
    (snapshot) => {
      if (!router.isReady) return;
      const snapFilters =
        snapshot?.filters && typeof snapshot.filters === "object"
          ? snapshot.filters
          : {};
      const newFilters = { ...DEFAULT_LEADS_FILTERS, ...snapFilters };
      const newSearch = snapshot?.search || "";
      const newOrdering = snapshot?.ordering || DEFAULT_LEADS_ORDERING;
      pushQuery({
        ...newFilters,
        search: newSearch,
        ordering: newOrdering,
        page: 1,
        // Always set `flt` so discard/apply clears condition filters when absent.
        flt: Array.isArray(snapFilters.flt) ? snapFilters.flt : [],
      });
      setSearchInput(newSearch);
    },
    [pushQuery, router],
  );

  const leadsPrefsLoaded =
    Boolean(workspaceId) && leadsPrefsWorkspaceId === workspaceId;

  // Opening the list restores the active view's filters, search and sort (saved
  // or predefined). A URL that already carries list state (a shared link, or
  // "back" from a lead) is kept as it is.
  useEffect(() => {
    if (!router.isReady || !leadsPrefsLoaded || prefsHydratedRef.current) {
      return;
    }
    prefsHydratedRef.current = true;
    if (leadsTableUi.activeViewId === DEFAULT_LEADS_VIEW_ID) return;
    if (hasLeadsListQueryState(router.query)) return;
    applySnapshotToQuery(activePersistedSnapshot);
  }, [
    router.isReady,
    router.query,
    leadsPrefsLoaded,
    leadsTableUi.activeViewId,
    activePersistedSnapshot,
    applySnapshotToQuery,
  ]);

  const handleColumnVisibilityChange = (columnId, checked) => {
    setWorkingColumnVisibility((prevVisibility) => {
      const { nextVisibility, nextOrder } = toggleLeadsColumnState(
        prevVisibility,
        workingColumnDisplayOrder,
        columnId,
        checked === true,
      );
      setWorkingColumnDisplayOrder(nextOrder);
      return nextVisibility;
    });
  };

  const resetLeadsColumnVisibility = () => {
    const { visibility, order } = buildDefaultLeadsColumnState(leadListColumns);
    setWorkingColumnVisibility(visibility);
    setWorkingColumnDisplayOrder(order);
    setWorkingColumnLabels({});
  };

  const handleColumnLabelChange = (columnId: string, label: string) => {
    const base =
      leadListColumns.find((c) => c.id === columnId)?.label || columnId;
    const trimmed = String(label || "").trim();
    setWorkingColumnLabels((prev) => {
      const next = { ...prev };
      if (!trimmed || trimmed === base) {
        delete next[columnId];
      } else {
        next[columnId] = trimmed;
      }
      return next;
    });
  };

  const selectAllLeadsOptionalColumns = () => {
    const { visibility, order } = buildAllVisibleLeadsColumnState(leadListColumns);
    setWorkingColumnVisibility(visibility);
    setWorkingColumnDisplayOrder(order);
  };

  const deselectAllLeadsOptionalColumns = () => {
    const { visibility, order } = buildRequiredOnlyLeadsColumnState(leadListColumns);
    setWorkingColumnVisibility(visibility);
    setWorkingColumnDisplayOrder(order);
  };

  const applyPredefinedView = (view) => {
    if (hasUnsavedViewChanges) {
      toast(`Unsaved changes were discarded. Switched to "${view.title}".`);
    }
    const next = setActiveLeadsView(leadsTableUi, view.id);
    setLeadsTableUi(next);
    void persistLeadsTableUi(next);
    applySnapshotToQuery({
      filters: resolvePredefinedLeadsViewFilters(view.id, predefinedViewContext),
      search: "",
      ordering: DEFAULT_LEADS_ORDERING,
    });
  };

  const applySavedView = (view) => {
    if (hasUnsavedViewChanges) {
      toast(`Unsaved changes were discarded. Switched to "${view.title}".`);
    }
    const next = setActiveLeadsView(leadsTableUi, view.id);
    setLeadsTableUi(next);
    void persistLeadsTableUi(next);
    applySnapshotToQuery({
      filters: view.filters,
      search: view.search,
      ordering: view.ordering,
    });
  };

  const discardUnsavedViewChanges = () => {
    const viewState = deriveLeadsColumnState(leadsTableUi, leadListColumns);
    setWorkingColumnVisibility(viewState.columnVisibility);
    setWorkingColumnDisplayOrder(viewState.columnDisplayOrder);
    setWorkingColumnLabels(viewState.columnLabels || {});
    applySnapshotToQuery(activePersistedSnapshot);
    toast("Discarded unsaved changes.");
  };

  const handleViewSettingsSave = async (config) => {
    const editId = editingViewId;
    const editingTarget = editId
      ? savedViews.find((v) => v.id === editId) || null
      : null;
    const snapshotConfig = editId
      ? {
          ...config,
          filters: editingTarget?.filters || {},
          search: editingTarget?.search || "",
          ordering: editingTarget?.ordering || DEFAULT_LEADS_ORDERING,
          columnLabels: editingTarget?.columnLabels || workingColumnLabels || {},
        }
      : createLeadsViewConfigFromSnapshot(config, workingSnapshot);
    const next = editId
      ? updateSavedLeadsView(
          leadsTableUi,
          editId,
          snapshotConfig,
          leadListColumns,
        )
      : appendSavedLeadsView(leadsTableUi, snapshotConfig, leadListColumns);
    setLeadsTableUi(next);
    setEditingViewId(null);
    await persistLeadsTableUi(next);
  };

  const handleUnsavedViewSave = async () => {
    if (activeViewId === DEFAULT_LEADS_VIEW_ID && !hasUnsavedQueryChanges) {
      const next = saveDefaultLeadsColumnOverrides(
        leadsTableUi,
        {
          visibility: workingColumnVisibility,
          order: workingColumnDisplayOrder,
          columnLabels: workingColumnLabels,
        },
        leadListColumns,
      );
      setLeadsTableUi(next);
      await persistLeadsTableUi(next);
      toast.success("View settings saved");
      return;
    }

    const activeSavedView = isPredefinedLeadsViewId(activeViewId)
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
    const next = updateSavedLeadsView(
      leadsTableUi,
      unsavedSaveTargetView.id,
      createLeadsViewConfigFromSnapshot(
        {
          title: unsavedSaveTargetView.title,
          description: unsavedSaveTargetView.description,
        },
        workingSnapshot,
      ),
      leadListColumns,
    );
    setLeadsTableUi(next);
    setUnsavedSaveDialogOpen(false);
    setUnsavedSaveTargetView(null);
    await persistLeadsTableUi(next);
  };

  const handleCreateNewFromUnsavedDialog = () => {
    setUnsavedSaveDialogOpen(false);
    setUnsavedSaveTargetView(null);
    setEditingViewId(null);
    setViewSettingsOpen(true);
  };

  const duplicateLeadsView = (v) => {
    setViewActionsId(null);
    setLeadsTableUi((prev) => {
      const next = duplicateSavedLeadsView(prev, v.id);
      persistLeadsTableUi(next);
      return next;
    });
  };

  const deleteLeadsView = (v) => {
    if (
      typeof window !== "undefined" &&
      !window.confirm(`Delete view "${v.title}"?`)
    ) {
      return;
    }
    setViewActionsId(null);
    const wasActive = v.id === activeViewId;
    setLeadsTableUi((prev) => {
      const next = deleteSavedLeadsView(prev, v.id);
      persistLeadsTableUi(next);
      return next;
    });
    if (wasActive) {
      // Back to the built-in view, without the deleted view's filters.
      applySnapshotToQuery({
        filters: resolvePredefinedLeadsViewFilters(
          DEFAULT_LEADS_VIEW_ID,
          predefinedViewContext,
        ),
        search: "",
        ordering: DEFAULT_LEADS_ORDERING,
      });
    }
  };

  const editingView = useMemo(() => {
    if (!editingViewId) return null;
    return savedViews.find((v) => v.id === editingViewId) ?? null;
  }, [editingViewId, savedViews]);

  const activeViewLabel =
    activeViewId === DEFAULT_LEADS_VIEW_ID
      ? builtInLeadsViewLabel
      : getPredefinedLeadsViewTitle(activeViewId) ||
        savedViews.find((v) => v.id === activeViewId)?.title ||
        "View";

  useEffect(() => {
    setSelectedLeadIds([]);
  }, [
    debouncedSearch,
    status,
    pana_lifecycle_stage,
    source,
    industry,
    interest_level,
    score_range,
    company_size,
    annual_revenue,
    team_id,
    event_id,
    attendee_type,
    assigned_to,
    created_from,
    created_to,
    ordering,
    customFieldFiltersKey,
  ]);

  useEffect(() => {
    if (!router.isReady || !workspaceId) {
      if (!workspaceId && !profileLoading) {
        setLoading(false);
      }
      return;
    }
    if (permissionsLoading) {
      return;
    }
    if (!permissions.canView) {
      setAccessDenied(true);
      setLeads([]);
      setTotalCount(0);
      setLoading(false);
      return;
    }

    let cancelled = false;
    fetchLeads(currentPage, () => cancelled);
    return () => {
      cancelled = true;
    };
  }, [
    router.isReady,
    workspaceId,
    currentPage,
    pageSize,
    debouncedSearch,
    status,
    pana_lifecycle_stage,
    source,
    industry,
    interest_level,
    score_range,
    company_size,
    annual_revenue,
    team_id,
    event_id,
    attendee_type,
    assigned_to,
    created_from,
    created_to,
    ordering,
    customFieldFiltersKey,
    permissionsLoading,
    permissions.canView,
    conditionFiltersKey,
  ]);

  const pageLeadIds = useMemo(
    () => leads.map((l) => String(l.id)),
    [leads],
  );

  const allOnPageSelected =
    pageLeadIds.length > 0 &&
    pageLeadIds.every((id) => selectedLeadIds.includes(id));
  const someOnPageSelected =
    pageLeadIds.some((id) => selectedLeadIds.includes(id)) && !allOnPageSelected;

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
      const merged = new Set([...prev, ...pageLeadIds]);
      return Array.from(merged);
    });
  }, [allOnPageSelected, pageLeadIds]);

  const openBulkDeleteDialog = useCallback(() => {
    if (selectedLeadIds.length === 0) return;
    setDeleteTargetIds(selectedLeadIds);
    setDeleteDialogOpen(true);
  }, [selectedLeadIds]);

  const openDeleteLeadDialog = useCallback((lead: { id: string | number }) => {
    setDeleteTargetIds([String(lead.id)]);
    setDeleteDialogOpen(true);
  }, []);

  const confirmDeleteLeads = useCallback(async () => {
    if (!workspaceId || deleteTargetIds.length === 0) return;
    const count = deleteTargetIds.length;
    try {
      const res = await apiClient.post(
        `/v1/${workspaceId}/leads/bulk-delete/`,
        { lead_ids: deleteTargetIds },
      );
      const deleted = res?.deleted ?? count;
      toast.success(res?.message || `Deleted ${deleted} lead(s).`);
      setSelectedLeadIds((prev) =>
        prev.filter((id) => !deleteTargetIds.includes(id)),
      );
      setDeleteTargetIds([]);
      void shiftUsage("contacts", -deleted);
      await fetchLeads(currentPage);
    } catch (error) {
      const msg =
        error instanceof Error ? error.message : "Failed to delete leads";
      toast.error(msg);
      throw error;
    }
  }, [workspaceId, deleteTargetIds, currentPage, shiftUsage]);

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
        await fetchLeads(currentPage);
      } catch (error) {
        const msg =
          error instanceof Error ? error.message : "Failed to assign leads";
        toast.error(msg);
      } finally {
        setBulkAssigning(false);
      }
    },
    [workspaceId, selectedLeadIds, bulkAssigning, currentPage],
  );

  const handlePushLeadToHubspot = useCallback(
    async (lead: { id: string }) => {
      if (!workspaceId || !lead?.id || pushingHubspotLeadId) return;
      setPushingHubspotLeadId(lead.id);
      try {
        const res = await apiClient.post(
          `/v1/${workspaceId}/leads/${lead.id}/push-hubspot/`,
        );
        showCrmPushToast(toast, "HubSpot", res, "Failed to push lead to HubSpot");
        await fetchLeads(currentPage);
      } catch (error) {
        showCrmPushErrorToast(toast, error, "HubSpot", "Failed to push lead to HubSpot");
      } finally {
        setPushingHubspotLeadId(null);
      }
    },
    [workspaceId, pushingHubspotLeadId, currentPage],
  );

  const handlePushLeadToPipedrive = useCallback(
    async (lead: { id: string }) => {
      if (!workspaceId || !lead?.id || pushingPipedriveLeadId) return;
      setPushingPipedriveLeadId(lead.id);
      try {
        const res = await apiClient.post(
          `/v1/${workspaceId}/leads/${lead.id}/push-pipedrive/`,
        );
        showCrmPushToast(toast, "Pipedrive", res, "Failed to push lead to Pipedrive");
        await fetchLeads(currentPage);
      } catch (error) {
        showCrmPushErrorToast(toast, error, "Pipedrive", "Failed to push lead to Pipedrive");
      } finally {
        setPushingPipedriveLeadId(null);
      }
    },
    [workspaceId, pushingPipedriveLeadId, currentPage],
  );

  const handlePushLeadToZohoCrm = useCallback(
    async (lead: { id: string }) => {
      if (!workspaceId || !lead?.id || pushingZohoCrmLeadId) return;
      setPushingZohoCrmLeadId(lead.id);
      try {
        const res = await apiClient.post(
          `/v1/${workspaceId}/leads/${lead.id}/push-zoho-crm/`,
        );
        toast.success(res?.message || "Lead pushed to Zoho CRM.");
        await fetchLeads(currentPage);
      } catch (error) {
        const msg =
          error instanceof Error ? error.message : "Failed to push lead to Zoho CRM";
        toast.error(msg);
      } finally {
        setPushingZohoCrmLeadId(null);
      }
    },
    [workspaceId, pushingZohoCrmLeadId, currentPage],
  );

  const handlePushLeadToAttio = useCallback(
    async (lead: { id: string }) => {
      if (!workspaceId || !lead?.id || pushingAttioLeadId) return;
      setPushingAttioLeadId(lead.id);
      try {
        const res = await apiClient.post(
          `/v1/${workspaceId}/leads/${lead.id}/push-attio/`,
        );
        toast.success(res?.message || "Lead pushed to Attio.");
        await fetchLeads(currentPage);
      } catch (error) {
        const msg =
          error instanceof Error ? error.message : "Failed to push lead to Attio";
        toast.error(msg);
      } finally {
        setPushingAttioLeadId(null);
      }
    },
    [workspaceId, pushingAttioLeadId, currentPage],
  );

  const handlePushLeadToDynamics = useCallback(
    async (lead: { id: string }) => {
      if (!workspaceId || !lead?.id || pushingDynamicsLeadId) return;
      setPushingDynamicsLeadId(lead.id);
      try {
        const res = await apiClient.post(
          `/v1/${workspaceId}/leads/${lead.id}/push-microsoft-dynamics-365/`,
        );
        toast.success(res?.message || "Lead pushed to Microsoft Dynamics 365.");
        await fetchLeads(currentPage);
      } catch (error) {
        const msg =
          error instanceof Error ? error.message : "Failed to push lead to Microsoft Dynamics 365";
        toast.error(msg);
      } finally {
        setPushingDynamicsLeadId(null);
      }
    },
    [workspaceId, pushingDynamicsLeadId, currentPage],
  );

  const handlePushLeadToSalesforce = useCallback(
    async (lead: { id: string }) => {
      if (!workspaceId || !lead?.id || pushingSalesforceLeadId) return;
      setPushingSalesforceLeadId(lead.id);
      try {
        const res = await apiClient.post(
          `/v1/${workspaceId}/leads/${lead.id}/push-crm/salesforce/`,
        );
        toast.success(res?.message || "Lead pushed to Salesforce.");
        await fetchLeads(currentPage);
      } catch (error) {
        const msg =
          error instanceof Error ? error.message : "Failed to push lead to Salesforce";
        toast.error(msg);
      } finally {
        setPushingSalesforceLeadId(null);
      }
    },
    [workspaceId, pushingSalesforceLeadId, currentPage],
  );

  const handleBulkPushToHubspot = useCallback(async () => {
    if (
      !workspaceId ||
      selectedLeadIds.length === 0 ||
      bulkPushingHubspot ||
      !isHubSpotConnected
    ) {
      return;
    }
    const selectedLeads = leads.filter((lead: { id: string }) =>
      selectedLeadIds.includes(lead.id),
    );
    const missingEmail = countLeadsMissingEmailForCrmPush(selectedLeads, "hubspot");
    if (missingEmail === selectedLeads.length) {
      toast(
        `All ${missingEmail} selected lead(s) have no email. Add an email to push to HubSpot.`,
      );
      return;
    }
    if (missingEmail > 0) {
      toast(
        `${missingEmail} of ${selectedLeads.length} selected lead(s) have no email and will be skipped.`,
      );
    }
    setBulkPushingHubspot(true);
    try {
      const res = await apiClient.post(
        `/v1/${workspaceId}/leads/bulk-push-hubspot/`,
        { lead_ids: selectedLeadIds },
      );
      showCrmPushToast(toast, "HubSpot", res, "Failed to push leads to HubSpot");
      await fetchLeads(currentPage);
    } catch (error) {
      showCrmPushErrorToast(toast, error, "HubSpot", "Failed to push leads to HubSpot");
    } finally {
      setBulkPushingHubspot(false);
    }
  }, [
    workspaceId,
    selectedLeadIds,
    bulkPushingHubspot,
    isHubSpotConnected,
    currentPage,
    leads,
  ]);

  const handleBulkPushToPipedrive = useCallback(async () => {
    if (
      !workspaceId ||
      selectedLeadIds.length === 0 ||
      bulkPushingPipedrive ||
      !isPipedriveConnected
    ) {
      return;
    }
    const selectedLeads = leads.filter((lead: { id: string }) =>
      selectedLeadIds.includes(lead.id),
    );
    const missingEmail = countLeadsMissingEmailForCrmPush(selectedLeads, "pipedrive");
    if (missingEmail === selectedLeads.length) {
      toast(
        `All ${missingEmail} selected lead(s) have no email. Add an email to push to Pipedrive.`,
      );
      return;
    }
    if (missingEmail > 0) {
      toast(
        `${missingEmail} of ${selectedLeads.length} selected lead(s) have no email and will be skipped.`,
      );
    }
    setBulkPushingPipedrive(true);
    try {
      const res = await apiClient.post(
        `/v1/${workspaceId}/leads/bulk-push-pipedrive/`,
        { lead_ids: selectedLeadIds },
      );
      showCrmPushToast(toast, "Pipedrive", res, "Failed to push leads to Pipedrive");
      await fetchLeads(currentPage);
    } catch (error) {
      showCrmPushErrorToast(toast, error, "Pipedrive", "Failed to push leads to Pipedrive");
    } finally {
      setBulkPushingPipedrive(false);
    }
  }, [
    workspaceId,
    selectedLeadIds,
    bulkPushingPipedrive,
    isPipedriveConnected,
    currentPage,
    leads,
  ]);

  const handleBulkPushToZohoCrm = useCallback(async () => {
    if (
      !workspaceId ||
      selectedLeadIds.length === 0 ||
      bulkPushingZohoCrm ||
      !isZohoCrmConnected
    ) {
      return;
    }
    setBulkPushingZohoCrm(true);
    try {
      const res = await apiClient.post(
        `/v1/${workspaceId}/leads/bulk-push-zoho-crm/`,
        { lead_ids: selectedLeadIds },
      );
      const pushed = res?.pushed ?? 0;
      const failed = res?.failed ?? 0;
      if (failed > 0 && pushed === 0) {
        toast.error(res?.message || res?.error || "Failed to push leads to Zoho CRM");
      } else if (failed > 0) {
        toast(res?.message || `Pushed ${pushed} lead(s); ${failed} failed.`);
      } else {
        toast.success(res?.message || `Pushed ${pushed} lead(s) to Zoho CRM.`);
      }
      await fetchLeads(currentPage);
    } catch (error) {
      const msg =
        error instanceof Error ? error.message : "Failed to push leads to Zoho CRM";
      toast.error(msg);
    } finally {
      setBulkPushingZohoCrm(false);
    }
  }, [
    workspaceId,
    selectedLeadIds,
    bulkPushingZohoCrm,
    isZohoCrmConnected,
    currentPage,
  ]);

  const handleBulkPushToAttio = useCallback(async () => {
    if (
      !workspaceId ||
      selectedLeadIds.length === 0 ||
      bulkPushingAttio ||
      !isAttioConnected
    ) {
      return;
    }
    setBulkPushingAttio(true);
    try {
      const res = await apiClient.post(
        `/v1/${workspaceId}/leads/bulk-push-attio/`,
        { lead_ids: selectedLeadIds },
      );
      const pushed = res?.pushed ?? 0;
      const failed = res?.failed ?? 0;
      if (failed > 0 && pushed === 0) {
        toast.error(res?.message || res?.error || "Failed to push leads to Attio");
      } else if (failed > 0) {
        toast(res?.message || `Pushed ${pushed} lead(s); ${failed} failed.`);
      } else {
        toast.success(res?.message || `Pushed ${pushed} lead(s) to Attio.`);
      }
      await fetchLeads(currentPage);
    } catch (error) {
      const msg =
        error instanceof Error ? error.message : "Failed to push leads to Attio";
      toast.error(msg);
    } finally {
      setBulkPushingAttio(false);
    }
  }, [
    workspaceId,
    selectedLeadIds,
    bulkPushingAttio,
    isAttioConnected,
    currentPage,
  ]);

  const handleBulkPushToDynamics = useCallback(async () => {
    if (
      !workspaceId ||
      selectedLeadIds.length === 0 ||
      bulkPushingDynamics ||
      !isDynamicsConnected
    ) {
      return;
    }
    setBulkPushingDynamics(true);
    try {
      const res = await apiClient.post(
        `/v1/${workspaceId}/leads/bulk-push-microsoft-dynamics-365/`,
        { lead_ids: selectedLeadIds },
      );
      const pushed = res?.pushed ?? 0;
      const failed = res?.failed ?? 0;
      if (failed > 0 && pushed === 0) {
        toast.error(res?.message || res?.error || "Failed to push leads to Microsoft Dynamics 365");
      } else if (failed > 0) {
        toast(res?.message || `Pushed ${pushed} lead(s); ${failed} failed.`);
      } else {
        toast.success(res?.message || `Pushed ${pushed} lead(s) to Microsoft Dynamics 365.`);
      }
      await fetchLeads(currentPage);
    } catch (error) {
      const msg =
        error instanceof Error ? error.message : "Failed to push leads to Microsoft Dynamics 365";
      toast.error(msg);
    } finally {
      setBulkPushingDynamics(false);
    }
  }, [
    workspaceId,
    selectedLeadIds,
    bulkPushingDynamics,
    isDynamicsConnected,
    currentPage,
  ]);

  const handleBulkPushToSalesforce = useCallback(async () => {
    if (
      !workspaceId ||
      selectedLeadIds.length === 0 ||
      bulkPushingSalesforce ||
      !isSalesforceConnected
    ) {
      return;
    }
    setBulkPushingSalesforce(true);
    try {
      const res = await apiClient.post(
        `/v1/${workspaceId}/leads/bulk-push-crm/salesforce/`,
        { lead_ids: selectedLeadIds },
      );
      const pushed = res?.pushed ?? 0;
      const failed = res?.failed ?? 0;
      if (failed > 0 && pushed === 0) {
        toast.error(res?.message || res?.error || "Failed to push leads to Salesforce");
      } else if (failed > 0) {
        toast(res?.message || `Pushed ${pushed} lead(s); ${failed} failed.`);
      } else {
        toast.success(res?.message || `Pushed ${pushed} lead(s) to Salesforce.`);
      }
      await fetchLeads(currentPage);
    } catch (error) {
      const msg =
        error instanceof Error ? error.message : "Failed to push leads to Salesforce";
      toast.error(msg);
    } finally {
      setBulkPushingSalesforce(false);
    }
  }, [
    workspaceId,
    selectedLeadIds,
    bulkPushingSalesforce,
    isSalesforceConnected,
    currentPage,
  ]);

  const handleExportSelectedLeads = useCallback(async () => {
    if (!workspaceId || exportingLeads || selectedLeadIds.length === 0) return;
    setExportingLeads(true);
    try {
      await downloadSelectedLeadsCsv(workspaceId, selectedLeadIds);
      toast.success(`Exported ${selectedLeadIds.length} selected lead(s)`);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to export leads";
      toast.error(message);
    } finally {
      setExportingLeads(false);
    }
  }, [workspaceId, exportingLeads, selectedLeadIds]);

  const handleExportAllMatchingLeads = useCallback(async () => {
    if (!workspaceId || exportingLeads) return;
    setExportingLeads(true);
    try {
      const params = buildLeadExportParams({
        search: debouncedSearch,
        ordering,
        filters,
        flt: conditionsToQueryParams(conditionFilters).flt as string[],
      });
      await downloadAllMatchingLeadsCsv(workspaceId, params);
      toast.success(
        totalCount > 0
          ? `Exported ${totalCount} lead(s) matching your filters`
          : "Leads exported to CSV",
      );
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to export leads";
      toast.error(message);
    } finally {
      setExportingLeads(false);
    }
  }, [
    workspaceId,
    exportingLeads,
    debouncedSearch,
    ordering,
    filters,
    conditionFilters,
    totalCount,
  ]);

  // Top bar: Add Lead, with import / scan / export in its dropdown (not on the page itself).
  // Handlers go through refs: `filters` is rebuilt every render, so depending on them loops setActions.
  const selectedLeadCount = selectedLeadIds.length;
  const exportSelectedRef = useRef(handleExportSelectedLeads);
  const exportAllRef = useRef(handleExportAllMatchingLeads);
  exportSelectedRef.current = handleExportSelectedLeads;
  exportAllRef.current = handleExportAllMatchingLeads;
  useEffect(() => {
    if (!workspaceId) return;
    const importItems = permissions.canCreate
      ? [
          {
            label: "Import CSV",
            icon: Upload,
            onSelect: () => setIsImportModalOpen(true),
            disabled: contactsLimitReached,
          },
          {
            label: "Scan cards & badges",
            icon: ScanLine,
            onSelect: () => setIsCardScanModalOpen(true),
            disabled: contactsLimitReached,
          },
        ]
      : [];
    const exportItems = [
      {
        label: selectedLeadCount > 0 ? `Export selected (${selectedLeadCount})` : "Export selected",
        icon: Download,
        onSelect: () => exportSelectedRef.current(),
        disabled: exportingLeads || selectedLeadCount === 0,
        loading: exportingLeads,
        separatorBefore: importItems.length > 0,
      },
      {
        label: totalCount > 0 ? `Export all matching (${totalCount})` : "Export all matching",
        icon: Download,
        onSelect: () => exportAllRef.current(),
        disabled: exportingLeads || totalCount === 0,
      },
    ];

    setActions(
      <SplitActionButton
        label="Add Lead"
        href={workspacePath(workspaceId, "/leads/create")}
        disabled={!permissions.canCreate || contactsLimitReached}
        items={[...importItems, ...exportItems]}
      />,
    );

    return () => clearHeader();
  }, [
    workspaceId,
    permissions.canCreate,
    contactsLimitReached,
    selectedLeadCount,
    totalCount,
    exportingLeads,
    setActions,
    clearHeader,
  ]);

  async function fetchLeads(page = 1, isCancelled = () => false) {
    if (!permissions.canView) return;
    try {
      setLoading(true);
      setAccessDenied(false);
      const params = {
        search: debouncedSearch,
        page,
        page_size: pageSize,
        ordering,
      };
      for (const [key, value] of Object.entries(filters)) {
        if (value && value !== "all") {
          params[key] = value;
        }
      }
      const { flt } = conditionsToQueryParams(conditionFilters);
      if (Array.isArray(flt) && flt.length > 0) {
        params.flt = flt;
      }

      const response = await apiClient.get(`/v1/${workspaceId}/leads/`, {
        params,
        silent403: true,
      });

      if (isCancelled()) return;

      const data = response.results || response.data || response;
      const list = Array.isArray(data) ? data : (data?.results ?? []);

      if (Array.isArray(data)) {
        setLeads(data);
      } else if (data && Array.isArray(data.results)) {
        setLeads(data.results);
      } else {
        setLeads([]);
      }
      setTotalCount(
        typeof response.count === "number" ? response.count : list.length,
      );
    } catch (error) {
      if (isCancelled()) return;
      if (error?.status === 403) {
        setAccessDenied(true);
        setLeads([]);
        setTotalCount(0);
        return;
      }
      console.error("Failed to fetch leads", error);
      setLeads([]);
    } finally {
      if (!isCancelled()) {
        setLoading(false);
      }
    }
  }

  // Helper to get unique industries from leads for the filter
  const industries = Array.from(
    new Set(leads.map((l) => l.industry).filter(Boolean)),
  ).sort();

  const handleOrderingChange = (newOrdering: string) => {
    pushQuery({ ordering: newOrdering, page: 1 });
  };

  const { sortField, sortDirection, handleSortClick } = useListOrdering(
    ordering,
    handleOrderingChange,
    LEADS_ORDERING_OPTIONS,
  );

  const handleFilterChange = (key, value) => {
    pushQuery({ [key]: value, page: 1 });
  };

  const clearFilters = () => {
    setSearchInput("");
    const clearPatch = { ...DEFAULT_LEADS_FILTERS, search: "", page: 1, flt: [] };
    for (const key of Object.keys(router.query)) {
      if (key.startsWith("cf_")) {
        clearPatch[key] = "all";
      }
    }
    pushQuery(clearPatch);
  };

  const hasActiveFilters =
    Object.values(filters).some((v) => v && v !== "all") ||
    searchInput !== "" ||
    conditionFilters.some(
      (c) =>
        c.operator === "empty" ||
        c.operator === "not_empty" ||
        Boolean(String(c.value || "").trim()),
    );

  if (profileLoading || !router.isReady) {
    return (
      <div className="flex h-full min-h-[min(480px,70vh)] min-w-0 w-full flex-col rounded-lg bg-white">
        <SectionLoader className="min-h-[min(480px,70vh)] flex-1" />
      </div>
    );
  }

  return (
    <div className="flex h-full min-w-0 w-full flex-col rounded-lg bg-white">
      <div className="min-w-0 px-4 pb-4 pt-4 lg:px-6 lg:pb-6">
        {contactsLimitReached && workspaceId ? (
          <PlanQuotaBanner
            workspaceId={workspaceId}
            message={contactsLimitMessage}
            className="mb-4"
          />
        ) : null}
        {!permissionsLoading && permissions.canView && (
        <LeadsToolbar
          hasUnsavedViewChanges={hasUnsavedViewChanges}
          unsavedSaveCreatesNewView={unsavedSaveCreatesNewView}
          activeViewLabel={activeViewLabel}
          activeViewId={activeViewId}
          defaultViewId={DEFAULT_LEADS_VIEW_ID}
          builtInViewLabel={builtInLeadsViewLabel}
          predefinedViews={PREDEFINED_LEADS_VIEWS}
          workspaceId={workspaceId}
          teams={teamsList}
          workspaceEvents={workspaceEventsList}
          savedViews={savedViews}
          viewActionsId={viewActionsId}
          setViewActionsId={setViewActionsId}
          onDiscardUnsavedViewChanges={discardUnsavedViewChanges}
          onUnsavedViewSave={handleUnsavedViewSave}
          onApplyPredefinedView={applyPredefinedView}
          onApplySavedView={applySavedView}
          onEditView={(viewId) => {
            setViewActionsId(null);
            setEditingViewId(viewId);
            setViewSettingsOpen(true);
          }}
          onDuplicateView={duplicateLeadsView}
          onDeleteView={deleteLeadsView}
          columns={leadListColumns}
          workingColumnVisibility={workingColumnVisibility}
          workingColumnDisplayOrder={workingColumnDisplayOrder}
          workingColumnLabels={workingColumnLabels}
          onColumnVisibilityChange={handleColumnVisibilityChange}
          onColumnOrderChange={setWorkingColumnDisplayOrder}
          onColumnLabelChange={handleColumnLabelChange}
          onSelectAllColumns={selectAllLeadsOptionalColumns}
          onDeselectAllColumns={deselectAllLeadsOptionalColumns}
          onResetColumns={resetLeadsColumnVisibility}
          search={searchInput}
          setSearch={setSearchInput}
          ordering={ordering}
          onOrderingChange={handleOrderingChange}
          filters={filters}
          filterableCustomFields={filterableCustomFields}
          industries={industries}
          hasActiveFilters={hasActiveFilters}
          onFilterChange={handleFilterChange}
          onClearFilters={clearFilters}
          selectedLeadIds={selectedLeadIds}
          canBulkAssign={permissions.canEdit}
          bulkAssigning={bulkAssigning}
          onBulkAssign={handleBulkAssign}
          hubspotConnected={isHubSpotConnected}
          bulkPushingHubspot={bulkPushingHubspot}
          onBulkPushHubspot={
            permissions.canEdit ? handleBulkPushToHubspot : undefined
          }
          pipedriveConnected={isPipedriveConnected}
          bulkPushingPipedrive={bulkPushingPipedrive}
          onBulkPushPipedrive={
            permissions.canEdit ? handleBulkPushToPipedrive : undefined
          }
          zohoCrmConnected={isZohoCrmConnected}
          bulkPushingZohoCrm={bulkPushingZohoCrm}
          onBulkPushZohoCrm={
            permissions.canEdit ? handleBulkPushToZohoCrm : undefined
          }
          dynamicsConnected={isDynamicsConnected}
          bulkPushingDynamics={bulkPushingDynamics}
          onBulkPushDynamics={
            permissions.canEdit ? handleBulkPushToDynamics : undefined
          }
          salesforceConnected={isSalesforceConnected}
          bulkPushingSalesforce={bulkPushingSalesforce}
          onBulkPushSalesforce={
            permissions.canEdit ? handleBulkPushToSalesforce : undefined
          }
          attioConnected={isAttioConnected}
          bulkPushingAttio={bulkPushingAttio}
          onBulkPushAttio={
            permissions.canEdit ? handleBulkPushToAttio : undefined
          }
          onBulkDeleteLeads={openBulkDeleteDialog}
          onBulkEnrich={
            permissions.canEdit
              ? () => setBulkEnrichIds([...selectedLeadIds])
              : undefined
          }
          conditionFilters={conditionFilters}
          onAddCondition={handleAddCondition}
        />
        )}

        {!permissionsLoading &&
        permissions.canView &&
        conditionFields.length > 0 &&
        conditionFilters.length > 0 ? (
          <div className="min-w-0 pb-2">
            <ConditionFilterBar
              fields={conditionFields}
              conditions={conditionFilters}
              onChange={handleConditionsChange}
              addLabel="Add filter"
            />
          </div>
        ) : null}

        <LeadsTableContent
          workspaceId={workspaceId}
          loading={loading}
          permissionsLoading={permissionsLoading}
          accessDenied={
            accessDenied || (!permissionsLoading && !permissions.canView)
          }
          leads={leads}
          filters={filters}
          search={searchInput}
          hasActiveFilters={hasActiveFilters}
          visibleColumnsOrdered={visibleColumnsOrdered}
          sortField={sortField}
          sortDirection={sortDirection}
          handleSortClick={handleSortClick}
          renderLeadTableCell={renderLeadTableCellWithStatus}
          onRowClick={navigateToLead}
          onFilterChange={handleFilterChange}
          clearFilters={clearFilters}
          setSearch={setSearchInput}
          currentPage={currentPage}
          pageSize={pageSize}
          totalCount={totalCount}
          onPrevPage={() => pushQuery({ page: Math.max(1, currentPage - 1) })}
          onNextPage={() => pushQuery({ page: currentPage + 1 })}
          onPageSizeChange={(size) => pushQuery({ page_size: size, page: 1 })}
          permissions={permissions}
          contactsLimitReached={contactsLimitReached}
          onDeleteLead={openDeleteLeadDialog}
          selectedLeadIds={selectedLeadIds}
          onToggleLeadSelection={toggleLeadSelection}
          onToggleAllLeadsOnPage={toggleAllLeadsOnPage}
          allOnPageSelected={allOnPageSelected}
          someOnPageSelected={someOnPageSelected}
          hubspotConnected={isHubSpotConnected}
          onPushLeadToHubspot={
            permissions.canEdit ? handlePushLeadToHubspot : undefined
          }
          pushingHubspotLeadId={pushingHubspotLeadId}
          pipedriveConnected={isPipedriveConnected}
          onPushLeadToPipedrive={
            permissions.canEdit ? handlePushLeadToPipedrive : undefined
          }
          pushingPipedriveLeadId={pushingPipedriveLeadId}
          zohoCrmConnected={isZohoCrmConnected}
          onPushLeadToZohoCrm={
            permissions.canEdit ? handlePushLeadToZohoCrm : undefined
          }
          pushingZohoCrmLeadId={pushingZohoCrmLeadId}
          dynamicsConnected={isDynamicsConnected}
          onPushLeadToDynamics={
            permissions.canEdit ? handlePushLeadToDynamics : undefined
          }
          pushingDynamicsLeadId={pushingDynamicsLeadId}
          salesforceConnected={isSalesforceConnected}
          onPushLeadToSalesforce={
            permissions.canEdit ? handlePushLeadToSalesforce : undefined
          }
          pushingSalesforceLeadId={pushingSalesforceLeadId}
          attioConnected={isAttioConnected}
          onPushLeadToAttio={
            permissions.canEdit ? handlePushLeadToAttio : undefined
          }
          pushingAttioLeadId={pushingAttioLeadId}
          workspaceEvents={workspaceEventsList}
          teams={teamsList}
          leadStatuses={statuses}
          filterableCustomFields={filterableCustomFields}
          onNotesPreviewChange={handleNotesPreviewChange}
          onRefreshLeadNotes={handleRefreshLeadNotes}
        />
      </div>
      {workspaceId && (
        <BulkImportModal
          isOpen={isImportModalOpen}
          onClose={() => setIsImportModalOpen(false)}
          workspaceId={workspaceId}
          onSuccess={() => {
            void mutateBilling();
            fetchLeads(currentPage);
          }}
        />
      )}
      {workspaceId && (
        <BulkEnrichDialog
          open={bulkEnrichIds !== null}
          onClose={() => setBulkEnrichIds(null)}
          workspaceId={workspaceId}
          leadIds={bulkEnrichIds ?? []}
          onDone={() => {
            void mutateBilling();
            fetchLeads(currentPage);
          }}
        />
      )}
      {workspaceId && (
        <BulkCardScanModal
          isOpen={isCardScanModalOpen}
          onClose={() => setIsCardScanModalOpen(false)}
          workspaceId={workspaceId}
          eventId={event_id !== "all" ? event_id : null}
          onSuccess={() => {
            void mutateBilling();
            fetchLeads(currentPage);
          }}
        />
      )}
      <ViewSettingsModal
        key={editingViewId || "create"}
        open={viewSettingsOpen}
        onOpenChange={(open) => {
          setViewSettingsOpen(open);
          if (!open) setEditingViewId(null);
        }}
        availableColumns={leadViewColumnDefs}
        defaultSelectedColumns={
          editingView?.order?.length
            ? editingView.order
            : defaultSelectedLeadViewColumns
        }
        defaultTitle={editingView?.title}
        defaultDescription={editingView?.description}
        entityName="Contacts"
        collectColumns={!!editingViewId}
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
      <DeleteDialog
        open={deleteDialogOpen}
        onOpenChange={(open) => {
          setDeleteDialogOpen(open);
          if (!open) setDeleteTargetIds([]);
        }}
        onConfirm={confirmDeleteLeads}
        title={
          deleteTargetIds.length === 1
            ? "Delete this lead?"
            : `Delete ${deleteTargetIds.length} leads?`
        }
        description={
          deleteTargetIds.length === 1
            ? "This lead will be permanently removed. This action cannot be undone."
            : `${deleteTargetIds.length} selected leads will be permanently removed. This action cannot be undone.`
        }
        confirmText={
          deleteTargetIds.length === 1
            ? "Delete lead"
            : `Delete ${deleteTargetIds.length} leads`
        }
      />
    </div>
  );
}

Leads.getLayout = function getLayout(page) {
  return <MainLayout>{page}</MainLayout>;
};
