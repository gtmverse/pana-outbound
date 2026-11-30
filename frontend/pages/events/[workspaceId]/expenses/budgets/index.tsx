// @ts-nocheck
import { useMemo, useState, useCallback, useEffect } from "react";
import { useRouter } from "next/router";
import MainLayout from "@/components/main-layout";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useHeader } from "@/lib/HeaderContext";
import { DeleteDialog } from "@/components/ui/delete-dialog";
import useSWR from "swr";
import toast from "react-hot-toast";
import apiClient from "@/lib/apiClient";
import expenseService from "@/lib/expenseService";
import { mergeShallowQuery, workspacePath } from "@/lib/workspacePath";
import { BudgetFilters } from "@/components/expenses/budgets/budget-filters";
import {
  BudgetList,
  type BudgetBulkToolbarState,
} from "@/components/expenses/budgets/budget-list";
import BudgetFormSheet from "@/components/expenses/budgets/budget-form-sheet";
import { ConditionFilterBar } from "@/components/filters/ConditionFilterBar";
import { usePermissions } from "@/lib/permissions";
import {
  BUDGET_TABLE_COLUMNS,
  loadBudgetColumnState,
  saveBudgetColumnState,
  buildVisibleBudgetColumns,
  defaultBudgetColumnState,
  toggleBudgetColumnVisibility,
  selectAllBudgetColumns,
  deselectOptionalBudgetColumns,
} from "@/lib/budgets-table-columns";
import {
  DEFAULT_BUDGETS_VIEW_ID,
  DEFAULT_BUDGETS_VIEW_LABEL,
  emptyBudgetsListingState,
  normalizeBudgetsListingState,
  isBudgetsListingEmpty,
  buildBudgetsTableSnapshot,
  getActiveBudgetsViewSnapshot,
  areBudgetsTableSnapshotsEqual,
  createBudgetsViewConfigFromSnapshot,
  setActiveBudgetsView,
  appendSavedBudgetsView,
  updateSavedBudgetsView,
  deleteSavedBudgetsView,
  duplicateSavedBudgetsView,
} from "@/lib/budgets-table-views";
import { ViewSettingsModal } from "@/components/view-settings";
import { LeadsUnsavedViewSaveDialog } from "@/components/leads/LeadsUnsavedViewSaveDialog";
import { BudgetsReports } from "@/components/expenses/budgets/BudgetsReports";
import {
  parseModuleReportSegmentFromRouter,
  useModuleReportAccess,
} from "@/components/reports/module-report-sub-nav";
import { ModuleReportAccessDenied } from "@/components/reports/module-report-access-denied";
import { useUrlConditionFilters } from "@/hooks/useUrlConditionFilters";
import {
  BUDGET_CONDITION_FIELDS,
  conditionsToQueryParams,
} from "@/lib/filters";

type BudgetsQueryState = {
  search: string;
  event: string;
  health: string;
  min_budget: string;
  max_budget: string;
  min_spent: string;
  max_spent: string;
  ordering: string;
  page: number;
};

type BudgetsQueryPatch = Partial<BudgetsQueryState> & {
  flt?: string | string[];
};

function normalizeRouterQueryRecord(query) {
  const out = {};
  for (const [key, raw] of Object.entries(query || {})) {
    if (raw === undefined || raw === null || raw === "") continue;
    if (Array.isArray(raw)) {
      const items = raw.map(String).filter((v) => v !== "");
      if (!items.length) continue;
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

const DEFAULT_BUDGET_FILTERS = {
  search: "",
  event: "all",
  health: "all",
  min_budget: "",
  max_budget: "",
  min_spent: "",
  max_spent: "",
  ordering: "-created_at",
  page: 1,
} satisfies BudgetsQueryState;

const DEFAULT_BUDGETS_VIEW_FILTERS = {
  event: DEFAULT_BUDGET_FILTERS.event,
  health: DEFAULT_BUDGET_FILTERS.health,
  min_budget: DEFAULT_BUDGET_FILTERS.min_budget,
  max_budget: DEFAULT_BUDGET_FILTERS.max_budget,
  min_spent: DEFAULT_BUDGET_FILTERS.min_spent,
  max_spent: DEFAULT_BUDGET_FILTERS.max_spent,
  flt: [],
};

function getDefaultBudgetsViewSnapshot() {
  const cols = defaultBudgetColumnState();
  return {
    filters: { ...DEFAULT_BUDGETS_VIEW_FILTERS },
    search: "",
    ordering: DEFAULT_BUDGET_FILTERS.ordering,
    order: cols.order,
    columnLabels: {},
  };
}

function columnStateFromViewSnapshot(snapshot) {
  const defaults = defaultBudgetColumnState();
  const known = new Set(BUDGET_TABLE_COLUMNS.map((c) => c.id));
  const snapOrder = Array.isArray(snapshot?.order)
    ? snapshot.order.map(String).filter((id) => known.has(id))
    : [];
  const labels =
    snapshot?.columnLabels && typeof snapshot.columnLabels === "object"
      ? { ...snapshot.columnLabels }
      : {};

  const isDefaultOrder =
    !snapOrder.length ||
    (snapOrder.length === defaults.order.length &&
      snapOrder.every((id, i) => id === defaults.order[i]));

  if (isDefaultOrder) {
    return { ...defaults, labels };
  }

  const visibility = {};
  for (const col of BUDGET_TABLE_COLUMNS) {
    visibility[col.id] = !!col.alwaysVisible || snapOrder.includes(col.id);
  }
  const order = [...snapOrder];
  for (const col of BUDGET_TABLE_COLUMNS) {
    if (visibility[col.id] && !order.includes(col.id)) order.push(col.id);
  }
  return { visibility, order, labels };
}

function parseBudgetsQuery(query: Record<string, unknown>): BudgetsQueryState {
  const page = parseInt(String(query.page ?? "1"), 10);
  return {
    search: typeof query.search === "string" ? query.search : "",
    event: typeof query.event === "string" ? query.event : "all",
    health: typeof query.health === "string" ? query.health : "all",
    min_budget: typeof query.min_budget === "string" ? query.min_budget : "",
    max_budget: typeof query.max_budget === "string" ? query.max_budget : "",
    min_spent: typeof query.min_spent === "string" ? query.min_spent : "",
    max_spent: typeof query.max_spent === "string" ? query.max_spent : "",
    ordering:
      typeof query.ordering === "string" && query.ordering
        ? query.ordering
        : "-created_at",
    page: Number.isFinite(page) && page > 0 ? page : 1,
  };
}

function buildBudgetApiFilters(parsed: BudgetsQueryState, conditions = []) {
  const result: Record<string, string | string[]> = {};
  if (parsed.search) result.search = parsed.search;
  if (parsed.event !== "all") result.event = parsed.event;
  if (parsed.health !== "all") result.health = parsed.health;
  if (parsed.min_budget) result.min_budget = parsed.min_budget;
  if (parsed.max_budget) result.max_budget = parsed.max_budget;
  if (parsed.min_spent) result.min_spent = parsed.min_spent;
  if (parsed.max_spent) result.max_spent = parsed.max_spent;
  if (parsed.ordering) result.ordering = parsed.ordering;
  const { flt } = conditionsToQueryParams(conditions);
  if (Array.isArray(flt) && flt.length > 0) {
    result.flt = flt;
  }
  return result;
}

export default function BudgetsPage() {
  const router = useRouter();
  const { setActions, clearHeader } = useHeader();
  const segment = router.isReady
    ? parseModuleReportSegmentFromRouter(router)
    : "list";
  const isReportsTab = segment === "reports";
  const { data: userData } = useSWR("user-profile", () => apiClient.getMe());
  const workspaceId = userData?.active_workspace?.id;
  const workspaceCurrency = userData?.active_workspace?.currency || "USD";

  const { canView, canCreate, canDelete, canEdit, isLoading: permissionsLoading } =
    usePermissions(workspaceId);
  const { canViewReports, isLoading: reportAccessLoading } = useModuleReportAccess(
    "/events/[workspaceId]/expenses/budgets",
    workspaceId,
  );

  const permissions = {
    canCreate: canCreate("budget"),
    canEdit: canEdit("budget"),
    canDelete: canDelete("budget"),
    canView: canView("budget"),
  };

  const [createDialogOpen, setCreateDialogOpen] = useState(false);

  const { data: eventsData } = useSWR(
    workspaceId && createDialogOpen
      ? `budget-create-events-${workspaceId}`
      : null,
    () =>
      apiClient.get(`/v1/${workspaceId}/events/`, { params: { page_size: 500 } }),
  );

  const { data: linkedIds } = useSWR(
    workspaceId && createDialogOpen
      ? `budget-create-linked-events-${workspaceId}`
      : null,
    () => expenseService.getBudgetLinkedEventIds(workspaceId),
  );

  const createEvents = useMemo(() => {
    const raw = Array.isArray(eventsData?.results)
      ? eventsData.results
      : Array.isArray(eventsData)
        ? eventsData
        : [];
    return raw;
  }, [eventsData]);

  const eventIdsWithBudget = useMemo(
    () => new Set((linkedIds || []).map((id) => String(id))),
    [linkedIds],
  );

  const openCreateDialog = useCallback(() => {
    setCreateDialogOpen(true);
  }, []);

  useEffect(() => {
    if (!workspaceId || !router.isReady) return;
    if (router.query.create === "1" && permissions.canCreate) {
      setCreateDialogOpen(true);
      const nextQuery = { ...router.query };
      delete nextQuery.create;
      router.replace(
        {
          pathname: router.pathname,
          query: nextQuery,
        },
        undefined,
        { shallow: true },
      );
    }
  }, [
    workspaceId,
    router.isReady,
    router.query.create,
    permissions.canCreate,
    router,
  ]);

  useEffect(() => {
    if (!workspaceId) return;
    if (permissions.canCreate) {
      setActions(
        <Button size="sm" className="gap-1.5" onClick={openCreateDialog}>
          <Plus className="h-4 w-4" />
          Add budget
        </Button>,
      );
    } else {
      setActions(null);
    }
    return () => setActions(null);
  }, [workspaceId, permissions.canCreate, setActions, openCreateDialog]);

  useEffect(() => {
    return () => clearHeader();
  }, [clearHeader]);

  const [refreshKey, setRefreshKey] = useState(0);
  const [bulkToolbar, setBulkToolbar] =
    useState<BudgetBulkToolbarState | null>(null);
  const [columnState, setColumnState] = useState(() =>
    loadBudgetColumnState(""),
  );
  const [budgetsUi, setBudgetsUi] = useState(emptyBudgetsListingState);
  const [builtInBudgetsViewLabel, setBuiltInBudgetsViewLabel] = useState(
    DEFAULT_BUDGETS_VIEW_LABEL,
  );
  const [viewSettingsOpen, setViewSettingsOpen] = useState(false);
  const [editingViewId, setEditingViewId] = useState(null);
  const [viewActionsId, setViewActionsId] = useState(null);
  const [unsavedSaveDialogOpen, setUnsavedSaveDialogOpen] = useState(false);
  const [unsavedSaveTargetView, setUnsavedSaveTargetView] = useState(null);

  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [budgetPendingDelete, setBudgetPendingDelete] = useState(null);

  useEffect(() => {
    if (!workspaceId) return;
    setColumnState(loadBudgetColumnState(workspaceId));
  }, [workspaceId]);

  const persistBudgetsUi = async (nextUi) => {
    if (!workspaceId) return;
    try {
      await apiClient.patchWorkspaceMemberUiPreferences(workspaceId, {
        listings: { budgets: nextUi },
      });
    } catch (e) {
      console.error("Failed to save budgets table views", e);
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
          setBudgetsUi(emptyBudgetsListingState());
          return;
        }
        const apiLabel = res?.listing_view_defaults?.budgets?.label;
        if (typeof apiLabel === "string" && apiLabel.trim()) {
          setBuiltInBudgetsViewLabel(apiLabel.trim());
        } else {
          setBuiltInBudgetsViewLabel(DEFAULT_BUDGETS_VIEW_LABEL);
        }
        const raw = res?.ui_preferences?.listings?.budgets;
        setBudgetsUi(
          isBudgetsListingEmpty(raw)
            ? emptyBudgetsListingState()
            : normalizeBudgetsListingState(raw),
        );
      } catch (e) {
        console.error("Failed to load budgets UI preferences", e);
        if (cancelled) return;
        setBudgetsUi(emptyBudgetsListingState());
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [workspaceId]);

  const parsedQuery = useMemo(
    () => parseBudgetsQuery(router.query),
    [
      router.query.search,
      router.query.event,
      router.query.health,
      router.query.min_budget,
      router.query.max_budget,
      router.query.min_spent,
      router.query.max_spent,
      router.query.ordering,
      router.query.page,
    ],
  );

  const pushQuery = useCallback(
    (patch: BudgetsQueryPatch) => {
      if (!router.isReady) return;
      if (segment === "reports") return;
      const current = parseBudgetsQuery(router.query);
      const next = { ...current, ...patch };
      const query: Record<string, string | string[]> = {};
      if (next.search) query.search = next.search;
      if (next.event !== "all") query.event = next.event;
      if (next.health !== "all") query.health = next.health;
      if (next.min_budget) query.min_budget = next.min_budget;
      if (next.max_budget) query.max_budget = next.max_budget;
      if (next.min_spent) query.min_spent = next.min_spent;
      if (next.max_spent) query.max_spent = next.max_spent;
      if (next.ordering && next.ordering !== "-created_at") {
        query.ordering = next.ordering;
      }
      if (next.page > 1) query.page = String(next.page);
      // Condition filters (`flt`)
      if (Object.prototype.hasOwnProperty.call(patch, "flt")) {
        const flt = patch.flt;
        if (Array.isArray(flt) && flt.length > 0) query.flt = flt;
        else if (typeof flt === "string" && flt) query.flt = flt;
      } else if (router.query.flt) {
        query.flt = router.query.flt;
      }
      const nextQuery = mergeShallowQuery(router.pathname, router.query, query);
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
        { shallow: true },
      );
    },
    [router, segment],
  );

  const {
    conditions,
    handleChange: handleConditionsChange,
    handleAdd: handleAddCondition,
    activeCount: conditionActiveCount,
  } = useUrlConditionFilters({
    query: router.query,
    isReady: router.isReady,
    pushQuery,
    fields: BUDGET_CONDITION_FIELDS,
  });

  const activeFilters = useMemo(
    () => buildBudgetApiFilters(parsedQuery, conditions),
    [parsedQuery, conditions],
  );

  const handleFilterChange = useCallback(
    (filters: Partial<BudgetsQueryState>) => {
      pushQuery({ ...filters, page: 1 });
    },
    [pushQuery],
  );

  const handleFilterPatch = useCallback(
    (patch: Partial<BudgetsQueryState>) => {
      pushQuery({ ...parsedQuery, ...patch, page: 1 });
    },
    [parsedQuery, pushQuery],
  );

  const hasActiveFilters = useMemo(() => {
    return (
      Boolean(parsedQuery.search?.trim()) ||
      parsedQuery.event !== "all" ||
      parsedQuery.health !== "all" ||
      Boolean(parsedQuery.min_budget) ||
      Boolean(parsedQuery.max_budget) ||
      Boolean(parsedQuery.min_spent) ||
      Boolean(parsedQuery.max_spent) ||
      conditionActiveCount > 0
    );
  }, [parsedQuery, conditionActiveCount]);

  const handlePageChange = useCallback(
    (page: number) => {
      pushQuery({ page });
    },
    [pushQuery],
  );

  const handleOrderingChange = useCallback(
    (ordering: string) => {
      pushQuery({ ordering, page: 1 });
    },
    [pushQuery],
  );

  const handleRefresh = useCallback(() => {
    setRefreshKey((n) => n + 1);
  }, []);

  const handleDeleteBudget = useCallback((budget) => {
    setBudgetPendingDelete({
      id: budget.id,
      label: budget.title || budget.event_title || "this budget",
    });
    setDeleteDialogOpen(true);
  }, []);

  const handleClearFilters = useCallback(() => {
    pushQuery({ ...DEFAULT_BUDGET_FILTERS, flt: [] });
  }, [pushQuery]);

  const handleColumnVisibilityChange = useCallback(
    (columnId: string, visible: boolean) => {
      if (!workspaceId) return;
      setColumnState((prev) => {
        const next = toggleBudgetColumnVisibility(prev, columnId, visible);
        saveBudgetColumnState(workspaceId, next);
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
        saveBudgetColumnState(workspaceId, next);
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
          BUDGET_TABLE_COLUMNS.find((c) => c.id === columnId)?.label ||
          columnId;
        const trimmed = String(label || "").trim();
        const labels = { ...(prev.labels || {}) };
        if (!trimmed || trimmed === base) {
          delete labels[columnId];
        } else {
          labels[columnId] = trimmed;
        }
        const next = { ...prev, labels };
        saveBudgetColumnState(workspaceId, next);
        return next;
      });
    },
    [workspaceId],
  );

  const handleSelectAllColumns = useCallback(() => {
    if (!workspaceId) return;
    setColumnState((prev) => {
      const next = selectAllBudgetColumns(prev);
      saveBudgetColumnState(workspaceId, next);
      return next;
    });
  }, [workspaceId]);

  const handleDeselectAllColumns = useCallback(() => {
    if (!workspaceId) return;
    setColumnState((prev) => {
      const next = deselectOptionalBudgetColumns(prev);
      saveBudgetColumnState(workspaceId, next);
      return next;
    });
  }, [workspaceId]);

  const handleResetColumns = useCallback(() => {
    if (!workspaceId) return;
    const defaults = defaultBudgetColumnState();
    setColumnState(defaults);
    saveBudgetColumnState(workspaceId, defaults);
  }, [workspaceId]);

  const visibleColumns = useMemo(
    () =>
      buildVisibleBudgetColumns(
        columnState.visibility,
        columnState.order,
        columnState.labels || {},
      ),
    [columnState],
  );

  const savedViews = budgetsUi?.views || [];
  const activeViewId = budgetsUi?.activeViewId || DEFAULT_BUDGETS_VIEW_ID;

  const defaultViewSnapshot = useMemo(() => getDefaultBudgetsViewSnapshot(), []);

  const activePersistedSnapshot = useMemo(
    () => getActiveBudgetsViewSnapshot(budgetsUi, defaultViewSnapshot),
    [budgetsUi, defaultViewSnapshot],
  );

  const workingSnapshot = useMemo(
    () =>
      buildBudgetsTableSnapshot({
        filters: {
          event: parsedQuery.event,
          health: parsedQuery.health,
          min_budget: parsedQuery.min_budget,
          max_budget: parsedQuery.max_budget,
          min_spent: parsedQuery.min_spent,
          max_spent: parsedQuery.max_spent,
          flt: conditionsToQueryParams(conditions).flt || [],
        },
        search: parsedQuery.search,
        ordering: parsedQuery.ordering,
        order: columnState.order,
        columnLabels: columnState.labels || {},
      }),
    [parsedQuery, conditions, columnState],
  );

  const hasUnsavedViewChanges = useMemo(
    () =>
      !areBudgetsTableSnapshotsEqual(activePersistedSnapshot, workingSnapshot),
    [activePersistedSnapshot, workingSnapshot],
  );

  const editingView = useMemo(() => {
    if (!editingViewId) return null;
    return savedViews.find((v) => v.id === editingViewId) || null;
  }, [editingViewId, savedViews]);

  const activeViewLabel =
    activeViewId === DEFAULT_BUDGETS_VIEW_ID
      ? builtInBudgetsViewLabel
      : savedViews.find((v) => v.id === activeViewId)?.title || "View";

  const applyColumnStateFromSnapshot = useCallback(
    (snapshot) => {
      if (!workspaceId) return;
      const next = columnStateFromViewSnapshot(snapshot);
      setColumnState(next);
      saveBudgetColumnState(workspaceId, next);
    },
    [workspaceId],
  );

  const applySnapshotToQuery = useCallback(
    (snapshot) => {
      const newFilters = snapshot?.filters
        ? {
            ...DEFAULT_BUDGETS_VIEW_FILTERS,
            ...snapshot.filters,
          }
        : DEFAULT_BUDGETS_VIEW_FILTERS;
      const flt = Array.isArray(newFilters.flt) ? newFilters.flt : [];
      pushQuery({
        event: newFilters.event || "all",
        health: newFilters.health || "all",
        min_budget: newFilters.min_budget || "",
        max_budget: newFilters.max_budget || "",
        min_spent: newFilters.min_spent || "",
        max_spent: newFilters.max_spent || "",
        search: snapshot?.search || "",
        ordering: snapshot?.ordering || DEFAULT_BUDGET_FILTERS.ordering,
        page: 1,
        flt,
      });
      applyColumnStateFromSnapshot(snapshot);
    },
    [pushQuery, applyColumnStateFromSnapshot],
  );

  const applyDefaultView = () => {
    if (hasUnsavedViewChanges) {
      toast("Unsaved changes were discarded.");
    }
    setBudgetsUi((prev) => {
      const next = setActiveBudgetsView(prev, DEFAULT_BUDGETS_VIEW_ID);
      applySnapshotToQuery(
        getActiveBudgetsViewSnapshot(next, defaultViewSnapshot),
      );
      persistBudgetsUi(next);
      return next;
    });
  };

  const applySavedView = (view) => {
    if (hasUnsavedViewChanges) {
      toast(`Unsaved changes were discarded. Switched to "${view.title}".`);
    }
    setBudgetsUi((prev) => {
      const next = setActiveBudgetsView(prev, view.id);
      applySnapshotToQuery(
        getActiveBudgetsViewSnapshot(next, defaultViewSnapshot),
      );
      persistBudgetsUi(next);
      return next;
    });
  };

  const discardUnsavedViewChanges = () => {
    applySnapshotToQuery(activePersistedSnapshot);
    toast("Discarded unsaved changes.");
  };

  const handleViewSettingsSave = async (config) => {
    const editId = editingViewId;
    const snapshotConfig = editId
      ? {
          ...config,
          filters: editingView?.filters || {},
          search: editingView?.search || "",
          ordering:
            editingView?.ordering || DEFAULT_BUDGET_FILTERS.ordering,
          order: Array.isArray(config.order)
            ? config.order
            : editingView?.order || [],
          columnLabels: editingView?.columnLabels || {},
        }
      : {
          ...createBudgetsViewConfigFromSnapshot(config, workingSnapshot),
          order:
            Array.isArray(config.order) && config.order.length
              ? config.order
              : workingSnapshot.order,
        };
    const next = editId
      ? updateSavedBudgetsView(budgetsUi, editId, snapshotConfig)
      : appendSavedBudgetsView(budgetsUi, snapshotConfig);
    setBudgetsUi(next);
    setEditingViewId(null);
    if (
      Array.isArray(snapshotConfig.order) &&
      (!editId || editId === activeViewId)
    ) {
      applyColumnStateFromSnapshot(snapshotConfig);
    }
    await persistBudgetsUi(next);
  };

  const handleUnsavedViewSave = async () => {
    const activeSavedView =
      activeViewId === DEFAULT_BUDGETS_VIEW_ID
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
    const next = updateSavedBudgetsView(
      budgetsUi,
      unsavedSaveTargetView.id,
      createBudgetsViewConfigFromSnapshot(
        {
          title: unsavedSaveTargetView.title,
          description: unsavedSaveTargetView.description,
        },
        workingSnapshot,
      ),
    );
    setBudgetsUi(next);
    setUnsavedSaveDialogOpen(false);
    setUnsavedSaveTargetView(null);
    await persistBudgetsUi(next);
  };

  const handleCreateNewFromUnsavedDialog = () => {
    setUnsavedSaveDialogOpen(false);
    setUnsavedSaveTargetView(null);
    setEditingViewId(null);
    setViewSettingsOpen(true);
  };

  const duplicateBudgetsView = (view) => {
    setViewActionsId(null);
    setBudgetsUi((prev) => {
      const next = duplicateSavedBudgetsView(prev, view.id);
      persistBudgetsUi(next);
      return next;
    });
  };

  const deleteBudgetsView = (view) => {
    if (
      typeof window !== "undefined" &&
      !window.confirm(`Delete view "${view.title}"?`)
    ) {
      return;
    }
    setViewActionsId(null);
    setBudgetsUi((prev) => {
      const next = deleteSavedBudgetsView(prev, view.id);
      persistBudgetsUi(next);
      return next;
    });
  };

  const budgetViewColumnDefs = useMemo(
    () =>
      BUDGET_TABLE_COLUMNS.map((c) => ({
        key: c.id,
        label: c.label,
      })),
    [],
  );

  const defaultSelectedBudgetViewColumns = useMemo(() => {
    if (editingView?.order?.length) return editingView.order;
    return columnState.order.filter((id) => columnState.visibility?.[id]);
  }, [editingView, columnState]);

  const filterSyncKey = useMemo(
    () =>
      JSON.stringify({
        search: parsedQuery.search,
      }),
    [parsedQuery.search],
  );

  const confirmDeleteBudget = async () => {
    if (!workspaceId || !budgetPendingDelete?.id) return;
    try {
      await expenseService.deleteBudget(workspaceId, budgetPendingDelete.id);
      toast.success("Budget deleted");
      setRefreshKey((n) => n + 1);
      setBudgetPendingDelete(null);
    } catch {
      toast.error("Failed to delete budget");
      throw new Error("delete failed");
    }
  };

  if (!workspaceId) return null;

  if (isReportsTab) {
    if (reportAccessLoading) return null;
    if (!canViewReports) {
      return (
        <div className="flex h-full min-h-0 w-full flex-col bg-white px-4 py-8 lg:px-6">
          <ModuleReportAccessDenied moduleLabel="budget reports" />
        </div>
      );
    }
    return (
      <div className="flex h-full min-h-0 w-full flex-col bg-white">
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-4 pb-4 pt-4 lg:px-6 lg:pb-6">
          <BudgetsReports workspaceId={workspaceId} />
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 w-full flex-col bg-white">
      <div className="flex min-h-0 flex-1 flex-col px-4 pb-4 pt-4 lg:px-6 lg:pb-6">
        {!permissionsLoading && permissions.canView && (
          <BudgetFilters
            key={filterSyncKey}
            workspaceId={workspaceId}
            onFilterChange={handleFilterChange}
            initialFilters={parsedQuery}
            bulkToolbar={bulkToolbar}
            columnVisibility={columnState.visibility}
            columnDisplayOrder={columnState.order}
            columnLabels={columnState.labels || {}}
            onColumnVisibilityChange={handleColumnVisibilityChange}
            onColumnOrderChange={handleColumnOrderChange}
            onColumnLabelChange={handleColumnLabelChange}
            onSelectAllColumns={handleSelectAllColumns}
            onDeselectAllColumns={handleDeselectAllColumns}
            onResetColumns={handleResetColumns}
            canViewBudgets={permissions.canView}
            ordering={parsedQuery.ordering}
            onOrderingChange={handleOrderingChange}
            onAddCondition={handleAddCondition}
            conditionCount={conditionActiveCount}
            hasUnsavedViewChanges={hasUnsavedViewChanges}
            activeViewLabel={activeViewLabel}
            activeViewId={activeViewId}
            defaultViewId={DEFAULT_BUDGETS_VIEW_ID}
            builtInViewLabel={builtInBudgetsViewLabel}
            savedViews={savedViews}
            viewActionsId={viewActionsId}
            setViewActionsId={setViewActionsId}
            onDiscardUnsavedViewChanges={discardUnsavedViewChanges}
            onUnsavedViewSave={handleUnsavedViewSave}
            onApplyDefaultView={applyDefaultView}
            onApplySavedView={applySavedView}
            onEditView={(viewId) => {
              setEditingViewId(viewId);
              setViewSettingsOpen(true);
            }}
            onDuplicateView={duplicateBudgetsView}
            onDeleteView={deleteBudgetsView}
            onCreateNewView={() => {
              setEditingViewId(null);
              setViewSettingsOpen(true);
            }}
          />
        )}

        {!permissionsLoading &&
        permissions.canView &&
        conditions.length > 0 ? (
          <div className="min-w-0 pb-2">
            <ConditionFilterBar
              fields={BUDGET_CONDITION_FIELDS}
              conditions={conditions}
              onChange={handleConditionsChange}
              addLabel="Add filter"
            />
          </div>
        ) : null}

        <BudgetList
          workspaceId={workspaceId}
          workspaceCurrency={workspaceCurrency}
          key={`list-${refreshKey}`}
          filters={activeFilters}
          queryFilters={parsedQuery}
          search={parsedQuery.search}
          hasActiveFilters={hasActiveFilters}
          onFilterPatch={handleFilterPatch}
          onClearFilters={handleClearFilters}
          currentPage={parsedQuery.page}
          onPageChange={handlePageChange}
          onRefresh={handleRefresh}
          refreshKey={refreshKey}
          onBulkToolbarState={setBulkToolbar}
          ordering={parsedQuery.ordering}
          onOrderingChange={handleOrderingChange}
          visibleColumns={visibleColumns}
          permissions={permissions}
          permissionsLoading={permissionsLoading}
          onDelete={handleDeleteBudget}
          onCreateBudget={
            permissions.canCreate ? openCreateDialog : undefined
          }
        />
      </div>

      <BudgetFormSheet
        open={createDialogOpen}
        onOpenChange={setCreateDialogOpen}
        workspaceId={workspaceId}
        events={createEvents}
        eventIdsWithBudget={eventIdsWithBudget}
        currency={workspaceCurrency}
        onSuccess={(budget) => {
          setRefreshKey((n) => n + 1);
          if (budget?.id) {
            router.push(
              workspacePath(workspaceId, `/expenses/budgets/${budget.id}`),
            );
          }
        }}
      />

      <DeleteDialog
        open={deleteDialogOpen}
        onOpenChange={(open) => {
          setDeleteDialogOpen(open);
          if (!open) setBudgetPendingDelete(null);
        }}
        onConfirm={confirmDeleteBudget}
        title="Delete this budget?"
        description={
          budgetPendingDelete
            ? `"${budgetPendingDelete.label}" will be removed. The linked event will not be deleted.`
            : "This budget will be removed."
        }
        confirmText="Delete budget"
      />

      <ViewSettingsModal
        key={editingViewId || "create"}
        open={viewSettingsOpen}
        onOpenChange={(open) => {
          setViewSettingsOpen(open);
          if (!open) setEditingViewId(null);
        }}
        availableColumns={budgetViewColumnDefs}
        defaultSelectedColumns={defaultSelectedBudgetViewColumns}
        defaultTitle={editingView?.title}
        defaultDescription={editingView?.description}
        entityName="Budgets"
        collectColumns={true}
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
    </div>
  );
}

BudgetsPage.getLayout = function getLayout(page) {
  return <MainLayout>{page}</MainLayout>;
};
