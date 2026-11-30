import { useMemo, useState, useCallback, useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/router";
import MainLayout from "@/components/main-layout";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useHeader } from "@/lib/HeaderContext";
import {
  ExpenseList,
  type ExpenseBulkToolbarState,
} from "@/components/expenses/ExpenseList";
import { ExpenseFilters } from "@/components/expenses/ExpenseFilters";
import { ConditionFilterBar } from "@/components/filters/ConditionFilterBar";
import { LeadsUnsavedViewSaveDialog } from "@/components/leads/LeadsUnsavedViewSaveDialog";
import { ViewSettingsModal } from "@/components/view-settings";
import expenseService from "@/lib/expenseService";
import useSWR from "swr";
import toast from "react-hot-toast";
import { mergeShallowQuery, workspacePath } from "@/lib/workspacePath";
import { usePermissions } from "@/lib/permissions";
import apiClient from "@/lib/apiClient";
import { getPlanSegmentFromMe } from "@/lib/authConfig";
import {
  buildExpenseExportParams,
  downloadAllMatchingExpensesCsv,
  downloadSelectedExpensesCsv,
} from "@/lib/expenses-csv-export";
import { ExpensesReports } from "@/components/expenses/ExpensesReports";
import {
  parseModuleReportSegment,
  useModuleReportAccess,
} from "@/components/reports/module-report-sub-nav";
import { ModuleReportAccessDenied } from "@/components/reports/module-report-access-denied";
import {
  loadExpenseColumnState,
  saveExpenseColumnState,
  buildVisibleExpenseColumns,
  defaultExpenseColumnState,
  deselectOptionalExpenseColumns,
  selectAllExpenseColumns,
  toggleExpenseColumnVisibility,
  EXPENSE_TABLE_COLUMNS,
  type ExpenseColumnState,
} from "@/lib/expenses-table-columns";
import {
  DEFAULT_EXPENSES_VIEW_ID,
  DEFAULT_EXPENSES_VIEW_LABEL,
  emptyExpensesListingState,
  normalizeExpensesListingState,
  isExpensesListingEmpty,
  buildExpensesTableSnapshot,
  getActiveExpensesViewSnapshot,
  areExpensesTableSnapshotsEqual,
  createExpensesViewConfigFromSnapshot,
  setActiveExpensesView,
  appendSavedExpensesView,
  updateSavedExpensesView,
  deleteSavedExpensesView,
  duplicateSavedExpensesView,
} from "@/lib/expenses-table-views";
import { useUrlConditionFilters } from "@/hooks/useUrlConditionFilters";
import {
  EXPENSE_CONDITION_FIELDS,
  conditionsToQueryParams,
} from "@/lib/filters";

type ExpensesQueryState = {
  search: string;
  status: string;
  category: string;
  event: string;
  min_amount: string;
  max_amount: string;
  spent_after: string;
  spent_before: string;
  ordering: string;
  page: number;
};

type ExpensesQueryPatch = Partial<ExpensesQueryState> & {
  flt?: string | string[];
};

function normalizeRouterQueryRecord(query: Record<string, unknown>): string {
  const out: Record<string, string> = {};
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

const DEFAULT_EXPENSE_FILTERS = {
  search: "",
  status: "all",
  category: "all",
  event: "all",
  min_amount: "",
  max_amount: "",
  spent_after: "",
  spent_before: "",
  ordering: "-created_at",
  page: 1,
} satisfies ExpensesQueryState;

const DEFAULT_EXPENSES_VIEW_FILTERS = {
  status: DEFAULT_EXPENSE_FILTERS.status,
  category: DEFAULT_EXPENSE_FILTERS.category,
  event: DEFAULT_EXPENSE_FILTERS.event,
  min_amount: DEFAULT_EXPENSE_FILTERS.min_amount,
  max_amount: DEFAULT_EXPENSE_FILTERS.max_amount,
  spent_after: DEFAULT_EXPENSE_FILTERS.spent_after,
  spent_before: DEFAULT_EXPENSE_FILTERS.spent_before,
  flt: [] as string[],
};

function columnStateFromViewOrder(
  order: string[] | undefined,
  columnLabels?: Record<string, string>,
): ExpenseColumnState {
  const known = new Set(EXPENSE_TABLE_COLUMNS.map((c) => c.id));
  const orderIds = (Array.isArray(order) ? order : [])
    .map(String)
    .filter((id) => known.has(id));
  const visibility: Record<string, boolean> = {};
  for (const col of EXPENSE_TABLE_COLUMNS) {
    visibility[col.id] = !!col.alwaysVisible || orderIds.includes(col.id);
  }
  const nextOrder = [...orderIds];
  for (const col of EXPENSE_TABLE_COLUMNS) {
    if (visibility[col.id] && !nextOrder.includes(col.id)) {
      nextOrder.push(col.id);
    }
  }
  return {
    visibility,
    order: nextOrder,
    labels:
      columnLabels && typeof columnLabels === "object"
        ? { ...columnLabels }
        : {},
  };
}

function parseExpensesQuery(query: Record<string, unknown>): ExpensesQueryState {
  const page = parseInt(String(query.page ?? "1"), 10);
  return {
    search: typeof query.search === "string" ? query.search : "",
    status: typeof query.status === "string" ? query.status : "all",
    category: typeof query.category === "string" ? query.category : "all",
    event: typeof query.event === "string" ? query.event : "all",
    min_amount: typeof query.min_amount === "string" ? query.min_amount : "",
    max_amount: typeof query.max_amount === "string" ? query.max_amount : "",
    spent_after: typeof query.spent_after === "string" ? query.spent_after : "",
    spent_before:
      typeof query.spent_before === "string" ? query.spent_before : "",
    ordering:
      typeof query.ordering === "string" && query.ordering
        ? query.ordering
        : "-created_at",
    page: Number.isFinite(page) && page > 0 ? page : 1,
  };
}

export default function Expenses() {
  const router = useRouter();
  const { setActions, clearHeader } = useHeader();
  const segment = router.isReady
    ? parseModuleReportSegment(router.query)
    : "list";
  const isReportsTab = segment === "reports";
  const { data: userData } = useSWR("user-profile", () => apiClient.getMe());
  const isIndividualPlan =
    Boolean(userData) && getPlanSegmentFromMe(userData) === "individual";

  const workspaceId = userData?.active_workspace?.id;

  const { canView, canCreate, canDelete, canEdit, isLoading: permissionsLoading } = usePermissions(workspaceId);
  const { canViewReports, isLoading: reportAccessLoading } = useModuleReportAccess(
    "/events/[workspaceId]/expenses",
    workspaceId,
  );

  const permissions = {
    canCreate: canCreate("expense"),
    canEdit: canEdit("expense"),
    canView: canView("expense"),
    canDelete: canDelete("expense"),
  };

  useEffect(() => {
    if (!workspaceId) return;
    if (permissions.canCreate) {
      setActions(
        <Link href={workspacePath(workspaceId, "/expenses/new")}>
          <Button size="sm" className="gap-1.5">
            <Plus className="h-4 w-4" />
            Add expense
          </Button>
        </Link>,
      );
    } else {
      setActions(null);
    }
    return () => setActions(null);
  }, [workspaceId, permissions.canCreate, setActions]);

  useEffect(() => {
    return () => clearHeader();
  }, [clearHeader]);

  const [refreshKey, setRefreshKey] = useState(0);
  const [pdfLoading, setPdfLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [totalExpenseCount, setTotalExpenseCount] = useState(0);
  const [bulkToolbar, setBulkToolbar] =
    useState<ExpenseBulkToolbarState | null>(null);
  const [columnState, setColumnState] = useState(() =>
    loadExpenseColumnState(""),
  );
  const [expensesUi, setExpensesUi] = useState(emptyExpensesListingState);
  const [builtInViewLabel, setBuiltInViewLabel] = useState(
    DEFAULT_EXPENSES_VIEW_LABEL,
  );
  const [viewSettingsOpen, setViewSettingsOpen] = useState(false);
  const [editingViewId, setEditingViewId] = useState<string | null>(null);
  const [viewActionsId, setViewActionsId] = useState<string | null>(null);
  const [unsavedSaveDialogOpen, setUnsavedSaveDialogOpen] = useState(false);
  const [unsavedSaveTargetView, setUnsavedSaveTargetView] = useState<any>(null);

  useEffect(() => {
    if (!workspaceId) return;
    setColumnState(loadExpenseColumnState(workspaceId));
  }, [workspaceId]);

  const persistExpensesUi = useCallback(
    async (nextUi: ReturnType<typeof emptyExpensesListingState>) => {
      if (!workspaceId) return;
      try {
        await apiClient.patchWorkspaceMemberUiPreferences(workspaceId, {
          listings: { expenses: nextUi },
        });
      } catch (e) {
        console.error("Failed to save expenses table views", e);
      }
    },
    [workspaceId],
  );

  useEffect(() => {
    if (!workspaceId) return;
    let cancelled = false;
    void (async () => {
      try {
        const res =
          await apiClient.getWorkspaceMemberUiPreferences(workspaceId);
        if (cancelled) return;
        if (!res) {
          setExpensesUi(emptyExpensesListingState());
          return;
        }
        const apiLabel = res?.listing_view_defaults?.expenses?.label;
        if (typeof apiLabel === "string" && apiLabel.trim()) {
          setBuiltInViewLabel(apiLabel.trim());
        } else {
          setBuiltInViewLabel(DEFAULT_EXPENSES_VIEW_LABEL);
        }
        const raw = res?.ui_preferences?.listings?.expenses;
        setExpensesUi(
          isExpensesListingEmpty(raw)
            ? emptyExpensesListingState()
            : normalizeExpensesListingState(raw),
        );
      } catch (e) {
        console.error("Failed to load expenses UI preferences", e);
        if (cancelled) return;
        setExpensesUi(emptyExpensesListingState());
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [workspaceId]);

  const parsedQuery = useMemo(
    () => parseExpensesQuery(router.query),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      router.query.search,
      router.query.status,
      router.query.category,
      router.query.event,
      router.query.min_amount,
      router.query.max_amount,
      router.query.spent_after,
      router.query.spent_before,
      router.query.ordering,
      router.query.page,
    ],
  );

  const pushQuery = useCallback(
    (patch: ExpensesQueryPatch) => {
      if (!router.isReady) return;
      if (parseModuleReportSegment(router.query) === "reports") return;
      const current = parseExpensesQuery(router.query);
      const next = { ...current, ...patch };
      const query: Record<string, string | string[]> = {};
      if (next.search) query.search = next.search;
      if (next.status !== "all") query.status = next.status;
      if (next.category !== "all") query.category = next.category;
      if (next.event !== "all") query.event = next.event;
      if (next.min_amount) query.min_amount = next.min_amount;
      if (next.max_amount) query.max_amount = next.max_amount;
      if (next.spent_after) query.spent_after = next.spent_after;
      if (next.spent_before) query.spent_before = next.spent_before;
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
        query.flt = router.query.flt as string | string[];
      }
      const nextQuery = mergeShallowQuery(router.pathname, router.query, query);
      if (
        normalizeRouterQueryRecord(router.query as Record<string, unknown>) ===
        normalizeRouterQueryRecord(nextQuery as Record<string, unknown>)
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

  const {
    conditions,
    handleChange: handleConditionsChange,
    handleAdd: handleAddCondition,
    activeCount: conditionActiveCount,
  } = useUrlConditionFilters({
    query: router.query as Record<string, unknown>,
    isReady: router.isReady,
    pushQuery,
    fields: EXPENSE_CONDITION_FIELDS,
  });

  const activeFilters = useMemo(() => {
    const result: Record<string, string | string[]> = {};
    if (parsedQuery.search) result.search = parsedQuery.search;
    if (parsedQuery.status !== "all") result.status = parsedQuery.status;
    if (parsedQuery.category !== "all") result.category = parsedQuery.category;
    if (parsedQuery.event !== "all") result.event = parsedQuery.event;
    if (parsedQuery.min_amount) result.min_amount = parsedQuery.min_amount;
    if (parsedQuery.max_amount) result.max_amount = parsedQuery.max_amount;
    if (parsedQuery.spent_after) result.spent_after = parsedQuery.spent_after;
    if (parsedQuery.spent_before) result.spent_before = parsedQuery.spent_before;
    if (parsedQuery.ordering) result.ordering = parsedQuery.ordering;
    const { flt } = conditionsToQueryParams(conditions);
    if (Array.isArray(flt) && flt.length > 0) {
      result.flt = flt;
    }
    return result;
  }, [parsedQuery, conditions]);

  const handleFilterChange = useCallback(
    (filters: Partial<ExpensesQueryState>) => {
      pushQuery({ ...filters, page: 1 });
    },
    [pushQuery],
  );

  const hasActiveFilters = useMemo(() => {
    return (
      Boolean(parsedQuery.search?.trim()) ||
      parsedQuery.status !== "all" ||
      parsedQuery.category !== "all" ||
      parsedQuery.event !== "all" ||
      Boolean(parsedQuery.min_amount) ||
      Boolean(parsedQuery.max_amount) ||
      Boolean(parsedQuery.spent_after) ||
      Boolean(parsedQuery.spent_before) ||
      conditionActiveCount > 0
    );
  }, [parsedQuery, conditionActiveCount]);

  const handleFilterPatch = useCallback(
    (patch: Partial<ExpensesQueryState>) => {
      pushQuery({ ...parsedQuery, ...patch, page: 1 });
    },
    [parsedQuery, pushQuery],
  );

  const handleDownloadPdf = async () => {
    if (!workspaceId) return;
    try {
      setPdfLoading(true);
      await expenseService.downloadExpenseReportPdf(workspaceId);
      toast.success("PDF downloaded");
    } catch (err: any) {
      toast.error(err?.message || "Failed to download PDF");
    } finally {
      setPdfLoading(false);
    }
  };

  const handleExportSelected = useCallback(async () => {
    if (!workspaceId || exporting || !bulkToolbar?.selectedIds.length) return;
    try {
      setExporting(true);
      await downloadSelectedExpensesCsv(workspaceId, bulkToolbar.selectedIds);
      toast.success("Expenses exported to CSV");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to export expenses",
      );
    } finally {
      setExporting(false);
    }
  }, [workspaceId, exporting, bulkToolbar?.selectedIds]);

  const handleExportAllMatching = useCallback(async () => {
    if (!workspaceId || exporting) return;
    try {
      setExporting(true);
      const params = buildExpenseExportParams({
        search: parsedQuery.search,
        ordering: parsedQuery.ordering,
        filters: {
          status: parsedQuery.status,
          category: parsedQuery.category,
          event: parsedQuery.event,
          min_amount: parsedQuery.min_amount,
          max_amount: parsedQuery.max_amount,
          spent_after: parsedQuery.spent_after,
          spent_before: parsedQuery.spent_before,
        },
        flt: conditionsToQueryParams(conditions).flt as string[],
      });
      await downloadAllMatchingExpensesCsv(workspaceId, params);
      toast.success("Expenses exported to CSV");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to export expenses",
      );
    } finally {
      setExporting(false);
    }
  }, [workspaceId, exporting, parsedQuery, conditions]);

  const handleColumnVisibilityChange = useCallback(
    (columnId: string, visible: boolean) => {
      if (!workspaceId) return;
      setColumnState((prev) => {
        const next = toggleExpenseColumnVisibility(prev, columnId, visible);
        saveExpenseColumnState(workspaceId, next);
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
        saveExpenseColumnState(workspaceId, next);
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
          EXPENSE_TABLE_COLUMNS.find((c) => c.id === columnId)?.label ||
          columnId;
        const trimmed = String(label || "").trim();
        const labels = { ...(prev.labels || {}) };
        if (!trimmed || trimmed === base) {
          delete labels[columnId];
        } else {
          labels[columnId] = trimmed;
        }
        const next = { ...prev, labels };
        saveExpenseColumnState(workspaceId, next);
        return next;
      });
    },
    [workspaceId],
  );

  const handleSelectAllColumns = useCallback(() => {
    if (!workspaceId) return;
    setColumnState((prev) => {
      const next = selectAllExpenseColumns(prev);
      saveExpenseColumnState(workspaceId, next);
      return next;
    });
  }, [workspaceId]);

  const handleDeselectAllColumns = useCallback(() => {
    if (!workspaceId) return;
    setColumnState((prev) => {
      const next = deselectOptionalExpenseColumns(prev);
      saveExpenseColumnState(workspaceId, next);
      return next;
    });
  }, [workspaceId]);

  const handleResetColumns = useCallback(() => {
    if (!workspaceId) return;
    const defaults = defaultExpenseColumnState();
    setColumnState(defaults);
    saveExpenseColumnState(workspaceId, defaults);
  }, [workspaceId]);

  const expenseTableColumns = useMemo(
    () =>
      isIndividualPlan
        ? EXPENSE_TABLE_COLUMNS.filter(
            (column) =>
              column.id !== "status" &&
              column.id !== "approved_at" &&
              column.id !== "approved_by",
          )
        : EXPENSE_TABLE_COLUMNS,
    [isIndividualPlan],
  );

  const visibleColumns = useMemo(
    () =>
      buildVisibleExpenseColumns(
        columnState.visibility,
        columnState.order,
        columnState.labels || {},
      ).filter((column) =>
        expenseTableColumns.some((allowed) => allowed.id === column.id),
      ),
    [columnState, expenseTableColumns],
  );

  const defaultExpensesViewSnapshot = useMemo(
    () =>
      buildExpensesTableSnapshot({
        filters: DEFAULT_EXPENSES_VIEW_FILTERS,
        search: "",
        ordering: DEFAULT_EXPENSE_FILTERS.ordering,
        order: defaultExpenseColumnState().order,
        columnLabels: {},
      }),
    [],
  );

  const savedViews = expensesUi?.views || [];
  const activeViewId = expensesUi?.activeViewId || DEFAULT_EXPENSES_VIEW_ID;

  const activePersistedSnapshot = useMemo(
    () =>
      getActiveExpensesViewSnapshot(expensesUi, defaultExpensesViewSnapshot),
    [expensesUi, defaultExpensesViewSnapshot],
  );

  const workingSnapshot = useMemo(() => {
    const flt = conditionsToQueryParams(conditions).flt;
    return buildExpensesTableSnapshot({
      filters: {
        status: parsedQuery.status,
        category: parsedQuery.category,
        event: parsedQuery.event,
        min_amount: parsedQuery.min_amount,
        max_amount: parsedQuery.max_amount,
        spent_after: parsedQuery.spent_after,
        spent_before: parsedQuery.spent_before,
        flt: Array.isArray(flt) ? flt : [],
      },
      search: parsedQuery.search,
      ordering: parsedQuery.ordering,
      order: columnState.order,
      columnLabels: columnState.labels || {},
    });
  }, [parsedQuery, conditions, columnState]);

  const hasUnsavedViewChanges = useMemo(
    () =>
      !areExpensesTableSnapshotsEqual(activePersistedSnapshot, workingSnapshot),
    [activePersistedSnapshot, workingSnapshot],
  );

  const editingView = useMemo(() => {
    if (!editingViewId) return null;
    return savedViews.find((v: any) => v.id === editingViewId) || null;
  }, [editingViewId, savedViews]);

  const activeViewLabel =
    activeViewId === DEFAULT_EXPENSES_VIEW_ID
      ? builtInViewLabel
      : savedViews.find((v: any) => v.id === activeViewId)?.title || "View";

  const applyColumnSnapshot = useCallback(
    (snapshot: any) => {
      if (!workspaceId) return;
      const next = columnStateFromViewOrder(
        snapshot?.order,
        snapshot?.columnLabels,
      );
      setColumnState(next);
      saveExpenseColumnState(workspaceId, next);
    },
    [workspaceId],
  );

  const applySnapshotToQuery = useCallback(
    (snapshot: any) => {
      const snapFilters =
        snapshot?.filters && typeof snapshot.filters === "object"
          ? snapshot.filters
          : {};
      pushQuery({
        ...DEFAULT_EXPENSE_FILTERS,
        status: snapFilters.status ?? DEFAULT_EXPENSE_FILTERS.status,
        category: snapFilters.category ?? DEFAULT_EXPENSE_FILTERS.category,
        event: snapFilters.event ?? DEFAULT_EXPENSE_FILTERS.event,
        min_amount: snapFilters.min_amount ?? DEFAULT_EXPENSE_FILTERS.min_amount,
        max_amount: snapFilters.max_amount ?? DEFAULT_EXPENSE_FILTERS.max_amount,
        spent_after:
          snapFilters.spent_after ?? DEFAULT_EXPENSE_FILTERS.spent_after,
        spent_before:
          snapFilters.spent_before ?? DEFAULT_EXPENSE_FILTERS.spent_before,
        search: typeof snapshot?.search === "string" ? snapshot.search : "",
        ordering:
          typeof snapshot?.ordering === "string" && snapshot.ordering
            ? snapshot.ordering
            : DEFAULT_EXPENSE_FILTERS.ordering,
        page: 1,
        flt: Array.isArray(snapFilters.flt) ? snapFilters.flt : [],
      });
    },
    [pushQuery],
  );

  const applySnapshot = useCallback(
    (snapshot: any) => {
      applySnapshotToQuery(snapshot);
      applyColumnSnapshot(snapshot);
    },
    [applySnapshotToQuery, applyColumnSnapshot],
  );

  const applyDefaultView = () => {
    if (hasUnsavedViewChanges) {
      toast("Unsaved changes were discarded.");
    }
    setExpensesUi((prev) => {
      const next = setActiveExpensesView(prev, DEFAULT_EXPENSES_VIEW_ID);
      applySnapshot(
        getActiveExpensesViewSnapshot(next, defaultExpensesViewSnapshot),
      );
      void persistExpensesUi(next);
      return next;
    });
  };

  const applySavedView = (view: any) => {
    if (hasUnsavedViewChanges) {
      toast(`Unsaved changes were discarded. Switched to "${view.title}".`);
    }
    setExpensesUi((prev) => {
      const next = setActiveExpensesView(prev, view.id);
      applySnapshot(
        getActiveExpensesViewSnapshot(next, defaultExpensesViewSnapshot),
      );
      void persistExpensesUi(next);
      return next;
    });
  };

  const discardUnsavedViewChanges = () => {
    applySnapshot(activePersistedSnapshot);
    toast("Discarded unsaved changes.");
  };

  const handleViewSettingsSave = async (config: any) => {
    const editId = editingViewId;
    if (editId) {
      const editingTarget =
        savedViews.find((v: any) => v.id === editId) || null;
      const order =
        Array.isArray(config.order) && config.order.length
          ? config.order.map(String)
          : Array.isArray(editingTarget?.order)
            ? editingTarget.order.map(String)
            : [];
      const snapshotConfig = {
        title: config.title,
        description: config.description,
        filters: editingTarget?.filters || {},
        search: editingTarget?.search || "",
        ordering:
          editingTarget?.ordering || DEFAULT_EXPENSE_FILTERS.ordering,
        order,
        columnLabels: editingTarget?.columnLabels || {},
      };
      const next = updateSavedExpensesView(expensesUi, editId, snapshotConfig);
      setExpensesUi(next);
      setEditingViewId(null);
      if (activeViewId === editId) {
        applyColumnSnapshot(snapshotConfig);
      }
      await persistExpensesUi(next);
      return;
    }

    const snapshotConfig = createExpensesViewConfigFromSnapshot(
      config,
      workingSnapshot,
    );
    if (Array.isArray(config.order) && config.order.length) {
      snapshotConfig.order = config.order.map(String);
    }
    const next = appendSavedExpensesView(expensesUi, snapshotConfig);
    setExpensesUi(next);
    setEditingViewId(null);
    applyColumnSnapshot(snapshotConfig);
    await persistExpensesUi(next);
  };

  const handleUnsavedViewSave = async () => {
    const activeSavedView =
      activeViewId === DEFAULT_EXPENSES_VIEW_ID
        ? null
        : savedViews.find((v: any) => v.id === activeViewId) || null;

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
    const next = updateSavedExpensesView(
      expensesUi,
      unsavedSaveTargetView.id,
      createExpensesViewConfigFromSnapshot(
        {
          title: unsavedSaveTargetView.title,
          description: unsavedSaveTargetView.description,
        },
        workingSnapshot,
      ),
    );
    setExpensesUi(next);
    setUnsavedSaveDialogOpen(false);
    setUnsavedSaveTargetView(null);
    await persistExpensesUi(next);
  };

  const handleCreateNewFromUnsavedDialog = () => {
    setUnsavedSaveDialogOpen(false);
    setUnsavedSaveTargetView(null);
    setEditingViewId(null);
    setViewSettingsOpen(true);
  };

  const duplicateExpensesView = (view: any) => {
    setViewActionsId(null);
    setExpensesUi((prev) => {
      const next = duplicateSavedExpensesView(prev, view.id);
      void persistExpensesUi(next);
      return next;
    });
  };

  const deleteExpensesView = (view: any) => {
    if (
      typeof window !== "undefined" &&
      !window.confirm(`Delete view "${view.title}"?`)
    ) {
      return;
    }
    setViewActionsId(null);
    setExpensesUi((prev) => {
      const next = deleteSavedExpensesView(prev, view.id);
      if (activeViewId === view.id) {
        applySnapshot(
          getActiveExpensesViewSnapshot(next, defaultExpensesViewSnapshot),
        );
      }
      void persistExpensesUi(next);
      return next;
    });
  };

  const expenseViewAvailableColumns = useMemo(
    () =>
      expenseTableColumns.map((c) => ({
        key: c.id,
        label: c.label,
      })),
    [expenseTableColumns],
  );

  const defaultSelectedExpenseViewColumns = useMemo(() => {
    if (editingView?.order?.length) return editingView.order;
    return visibleColumns.map((c) => c.id);
  }, [editingView, visibleColumns]);

  const handleClearFilters = useCallback(() => {
    pushQuery({ ...DEFAULT_EXPENSE_FILTERS, flt: [] });
  }, [pushQuery]);

  const filterSyncKey = useMemo(
    () =>
      JSON.stringify({
        search: parsedQuery.search,
      }),
    [parsedQuery.search],
  );

  if (!workspaceId) return null;

  if (isReportsTab) {
    if (reportAccessLoading) return null;
    if (!canViewReports) {
      return (
        <div className="flex h-full min-h-0 w-full flex-col bg-white px-4 py-8 lg:px-6">
          <ModuleReportAccessDenied moduleLabel="expense reports" />
        </div>
      );
    }
    return (
      <div className="flex h-full min-h-0 w-full flex-col bg-white">
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-4 pb-4 pt-4 lg:px-6 lg:pb-6">
          <ExpensesReports workspaceId={workspaceId} />
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 w-full flex-col bg-white">
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-4 pb-4 pt-4 lg:px-6 lg:pb-6">
        {!permissionsLoading && permissions.canView && (
          <ExpenseFilters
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
            onExportSelected={handleExportSelected}
            onExportAllMatching={handleExportAllMatching}
            exporting={exporting}
            totalExpenseCount={totalExpenseCount}
            onDownloadPdf={handleDownloadPdf}
            pdfLoading={pdfLoading}
            canViewExpenses={permissions.canView}
            ordering={parsedQuery.ordering}
            onOrderingChange={(ordering) => pushQuery({ ordering, page: 1 })}
            onAddCondition={handleAddCondition}
            conditionCount={conditionActiveCount}
            hasUnsavedViewChanges={hasUnsavedViewChanges}
            activeViewLabel={activeViewLabel}
            activeViewId={activeViewId}
            defaultViewId={DEFAULT_EXPENSES_VIEW_ID}
            builtInViewLabel={builtInViewLabel}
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
            onDuplicateView={duplicateExpensesView}
            onDeleteView={deleteExpensesView}
            onCreateNewView={() => {
              setEditingViewId(null);
              setViewSettingsOpen(true);
            }}
            columns={expenseTableColumns}
          />
        )}

        {!permissionsLoading &&
        permissions.canView &&
        conditions.length > 0 ? (
          <div className="min-w-0 pb-2">
            <ConditionFilterBar
              fields={EXPENSE_CONDITION_FIELDS}
              conditions={conditions}
              onChange={handleConditionsChange}
              addLabel="Add filter"
            />
          </div>
        ) : null}

        <ExpenseList
          workspaceId={workspaceId}
          key={`list-${refreshKey}`}
          filters={activeFilters}
          queryFilters={parsedQuery}
          search={parsedQuery.search}
          hasActiveFilters={hasActiveFilters}
          onFilterPatch={handleFilterPatch}
          onClearFilters={handleClearFilters}
          currentPage={parsedQuery.page}
          onPageChange={(page) => pushQuery({ page })}
          onRefresh={() => setRefreshKey((prev) => prev + 1)}
          onBulkToolbarState={setBulkToolbar}
          ordering={parsedQuery.ordering}
          onOrderingChange={(ordering) => pushQuery({ ordering, page: 1 })}
          columnVisibility={columnState.visibility}
          columnOrder={columnState.order}
          columnLabels={columnState.labels || {}}
          visibleColumnIds={visibleColumns.map((c) => c.id)}
          onTotalCountChange={setTotalExpenseCount}
          permissions={permissions}
          permissionsLoading={permissionsLoading}
          hideReviewActions={isIndividualPlan}
        />
      </div>

      <ViewSettingsModal
        key={editingViewId || "create"}
        open={viewSettingsOpen}
        onOpenChange={(open) => {
          setViewSettingsOpen(open);
          if (!open) setEditingViewId(null);
        }}
        availableColumns={expenseViewAvailableColumns}
        defaultSelectedColumns={defaultSelectedExpenseViewColumns}
        defaultTitle={editingView?.title}
        defaultDescription={editingView?.description}
        entityName="Expenses"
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

Expenses.getLayout = function getLayout(page) {
  return <MainLayout>{page}</MainLayout>;
};
