// @ts-nocheck
import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/router";
import {
  ChevronLeft,
  ChevronRight,
  MoreVertical,
  Pencil,
  Eye,
  Trash2,
  PiggyBank,
  Plus,
  Search,
  AlertCircle,
  Tag,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { SectionLoader, InlineLoader } from "@/components/ui/loader";
import { DeleteDialog } from "@/components/ui/delete-dialog";
import { SortableTableHead } from "@/components/ui/sortable-table-head";
import { useListOrdering } from "@/hooks/useListOrdering";
import { BUDGETS_TOGGLE_OPTIONS } from "@/lib/expenses-sort-options";
import expenseService from "@/lib/expenseService";
import { formatMoney } from "@/lib/formatMoney";
import { resolveBudgetCurrencyView } from "@/lib/budgetCurrencyDisplay";
import {
  BaseCurrencyAmount,
  DualCurrencyAmount,
} from "@/components/expenses/DualCurrencyAmount";
import { workspacePath } from "@/lib/workspacePath";
import { getBudgetHealth } from "@/lib/budget-health";
import {
  EXPENSE_TABLE_CHECKBOX_CLASS,
  EXPENSE_TABLE_SELECTED_ROW_BG,
} from "@/lib/expenses-table-layout";
import { leadTableStickyCellClass } from "@/lib/leads-table-layout";
import type { BudgetTableColumnDefWithLabel } from "@/lib/budgets-table-columns";
import { cn } from "@/lib/utils";
import { format, parseISO } from "date-fns";
import toast from "react-hot-toast";
import useSWR from "swr";
import apiClient from "@/lib/apiClient";

export const BUDGET_PAGE_SIZE = 10;

export type BudgetBulkToolbarState = {
  selectedCount: number;
  selectedIds: string[];
  loading: boolean;
  onBulkDelete: () => void;
  canDelete: boolean;
};

function BudgetAppliedFilters({
  workspaceId,
  queryFilters,
  search,
  onFilterPatch,
  onClearFilters,
  canViewBudgets = true,
}) {
  const canLoadFilterData = Boolean(workspaceId && canViewBudgets);
  const { data: events = [] } = useSWR(
    canLoadFilterData ? `budget-filter-events-${workspaceId}` : null,
    async () => {
      const resp = await apiClient.get(`/v1/${workspaceId}/events/`, {
        params: { page_size: 500 },
        silent403: true,
      });
      return resp.results || resp;
    },
    { shouldRetryOnError: false, revalidateOnFocus: false, errorRetryCount: 0 },
  );

  const eventName =
    queryFilters?.event && queryFilters.event !== "all"
      ? (Array.isArray(events) ? events : []).find(
          (e) => String(e.id) === String(queryFilters.event),
        )?.name || queryFilters.event
      : null;

  const healthLabel = {
    on_track: "On track",
    at_risk: "At risk",
    over_budget: "Over budget",
  }[queryFilters?.health];

  return (
    <div className="flex flex-wrap items-center gap-2">
      {queryFilters?.health && queryFilters.health !== "all" && (
        <Badge
          variant="secondary"
          className="flex items-center gap-1.5 border-none bg-gray-100 px-2 py-1 text-gray-700"
        >
          <span className="text-[10px] font-bold uppercase opacity-60">
            Status
          </span>
          <span className="font-medium">{healthLabel}</span>
          <button
            type="button"
            onClick={() => onFilterPatch?.({ health: "all" })}
            className="ml-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-gray-200/80 text-xs text-gray-500 hover:text-gray-900"
          >
            ×
          </button>
        </Badge>
      )}

      {eventName && (
        <Badge
          variant="secondary"
          className="flex items-center gap-1.5 border-none bg-gray-100 px-2 py-1 text-gray-700"
        >
          <span className="text-[10px] font-bold uppercase opacity-60">Event</span>
          <span className="font-medium">{eventName}</span>
          <button
            type="button"
            onClick={() => onFilterPatch?.({ event: "all" })}
            className="ml-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-gray-200/80 text-xs text-gray-500 hover:text-gray-900"
          >
            ×
          </button>
        </Badge>
      )}

      {(queryFilters?.min_budget || queryFilters?.max_budget) && (
        <Badge
          variant="secondary"
          className="flex items-center gap-1.5 border-none bg-gray-100 px-2 py-1 text-gray-700"
        >
          <span className="text-[10px] font-bold uppercase opacity-60">
            Allocated
          </span>
          <span className="font-medium">
            {queryFilters.min_budget || "0"} – {queryFilters.max_budget || "∞"}
          </span>
          <button
            type="button"
            onClick={() =>
              onFilterPatch?.({ min_budget: "", max_budget: "" })
            }
            className="ml-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-gray-200/80 text-xs text-gray-500 hover:text-gray-900"
          >
            ×
          </button>
        </Badge>
      )}

      {(queryFilters?.min_spent || queryFilters?.max_spent) && (
        <Badge
          variant="secondary"
          className="flex items-center gap-1.5 border-none bg-gray-100 px-2 py-1 text-gray-700"
        >
          <span className="text-[10px] font-bold uppercase opacity-60">Spent</span>
          <span className="font-medium">
            {queryFilters.min_spent || "0"} – {queryFilters.max_spent || "∞"}
          </span>
          <button
            type="button"
            onClick={() => onFilterPatch?.({ min_spent: "", max_spent: "" })}
            className="ml-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-gray-200/80 text-xs text-gray-500 hover:text-gray-900"
          >
            ×
          </button>
        </Badge>
      )}

      {search?.trim() && (
        <Badge
          variant="secondary"
          className="flex items-center gap-1.5 border-none bg-gray-100 px-2 py-1 text-gray-700"
        >
          <Search className="h-3 w-3 opacity-50" />
          <span className="font-medium">&quot;{search.trim()}&quot;</span>
          <button
            type="button"
            onClick={() => onFilterPatch?.({ search: "" })}
            className="ml-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-gray-200/80 text-xs text-gray-500 hover:text-gray-900"
          >
            ×
          </button>
        </Badge>
      )}

      <button
        type="button"
        onClick={onClearFilters}
        className="ml-1 rounded-lg px-2 py-1 text-xs font-medium text-gray-500 transition-colors hover:bg-gray-100 hover:text-gray-800"
      >
        Clear all
      </button>
    </div>
  );
}

function renderBudgetCell(col, budget, workspaceId, workspaceCurrency) {
  const utilization = Number(budget.budget_utilization) || 0;
  const health = getBudgetHealth(utilization);
  const title = budget.title || budget.event_title || "Untitled budget";
  const currencyView = resolveBudgetCurrencyView(budget, workspaceCurrency);
  const remaining = currencyView.remainingBase;

  switch (col.id) {
    case "name":
      return (
        <>
          <span className="block truncate text-sm">{title}</span>
          {budget.description ? (
            <span className="mt-0.5 block truncate text-xs font-normal text-gray-500">
              {budget.description}
            </span>
          ) : null}
        </>
      );
    case "event":
      return budget.event && budget.event_title ? (
        <Link
          href={workspacePath(workspaceId, `/${budget.event}`)}
          onClick={(e) => e.stopPropagation()}
          className="truncate text-sm text-[#8061FF] hover:underline"
        >
          {budget.event_title}
        </Link>
      ) : (
        <span className="text-gray-400">—</span>
      );
    case "allocated":
      return (
        <DualCurrencyAmount
          originalAmount={currencyView.allocatedOriginal}
          originalCurrency={currencyView.originalCurrency}
          baseAmount={currencyView.allocatedBase}
          baseCurrency={currencyView.baseCurrency}
          unconverted={currencyView.allocatedUnconverted}
        />
      );
    case "spent":
      return (
        <BaseCurrencyAmount
          amount={currencyView.spentBase}
          baseCurrency={currencyView.baseCurrency}
        />
      );
    case "committed":
      return (
        <BaseCurrencyAmount
          amount={currencyView.committedBase}
          baseCurrency={currencyView.baseCurrency}
        />
      );
    case "remaining":
      return (
        <BaseCurrencyAmount
          amount={currencyView.remainingBase}
          baseCurrency={currencyView.baseCurrency}
        />
      );
    case "utilization":
      return (
        <div className="flex max-w-xs items-center gap-2">
          <div className="h-1.5 min-w-[5rem] flex-1 overflow-hidden rounded-full bg-gray-100">
            <div
              className={cn("h-full rounded-full", health.bar)}
              style={{ width: `${Math.min(utilization, 100)}%` }}
            />
          </div>
          <span className="w-9 shrink-0 text-right text-xs font-medium tabular-nums text-gray-600">
            {utilization.toFixed(0)}%
          </span>
        </div>
      );
    case "status":
      return (
        <span
          className={cn(
            "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium",
            health.color,
          )}
        >
          <span className={cn("h-1.5 w-1.5 rounded-full", health.dot)} />
          {health.label}
        </span>
      );
    case "created_by":
      return budget.created_by_name || "—";
    case "created_at":
      return budget.created_at
        ? format(parseISO(budget.created_at), "d MMM yyyy")
        : "—";
    default:
      return "—";
  }
}

export function BudgetList({
  workspaceId,
  workspaceCurrency,
  filters,
  queryFilters,
  search,
  hasActiveFilters,
  onFilterPatch,
  onClearFilters,
  currentPage = 1,
  onPageChange,
  onRefresh,
  refreshKey = 0,
  onBulkToolbarState,
  ordering,
  onOrderingChange,
  visibleColumns,
  permissions,
  permissionsLoading = false,
  onDelete,
  onTotalCountChange,
  onCreateBudget,
}) {
  const router = useRouter();
  const [budgets, setBudgets] = useState([]);
  const [totalCount, setTotalCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [accessDenied, setAccessDenied] = useState(false);
  const [selectedIds, setSelectedIds] = useState([]);
  const [bulkLoading, setBulkLoading] = useState(false);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [pendingDelete, setPendingDelete] = useState(null);

  const showSelection = Boolean(permissions?.canDelete);
  const showRowActions =
    Boolean(permissions?.canEdit) || Boolean(permissions?.canDelete);

  const { sortField, sortDirection, handleSortClick } = useListOrdering(
    ordering,
    (nextOrdering) => onOrderingChange?.(nextOrdering),
    BUDGETS_TOGGLE_OPTIONS,
  );

  const onPageChangeRef = useRef(onPageChange);
  const onTotalCountChangeRef = useRef(onTotalCountChange);

  useEffect(() => {
    onPageChangeRef.current = onPageChange;
    onTotalCountChangeRef.current = onTotalCountChange;
  });

  const fetchBudgets = useCallback(async () => {
    if (!workspaceId) return;
    setLoading(true);
    setAccessDenied(false);
    try {
      let p = currentPage;
      let { results, count } = await expenseService.getBudgetsPage(
        workspaceId,
        {
          ...filters,
          page: p,
          page_size: BUDGET_PAGE_SIZE,
        },
        { silent403: true },
      );
      const total = typeof count === "number" ? count : 0;
      const lastPage = Math.max(1, Math.ceil(total / BUDGET_PAGE_SIZE) || 1);
      if (total > 0 && p > lastPage) {
        p = lastPage;
        ({ results, count } = await expenseService.getBudgetsPage(
          workspaceId,
          {
            ...filters,
            page: p,
            page_size: BUDGET_PAGE_SIZE,
          },
          { silent403: true },
        ));
      }
      setBudgets(Array.isArray(results) ? results : []);
      setTotalCount(typeof count === "number" ? count : 0);
      onTotalCountChangeRef.current?.(typeof count === "number" ? count : 0);
      if (p !== currentPage) onPageChangeRef.current?.(p);
    } catch (error) {
      if (error?.status === 403) {
        setAccessDenied(true);
        setBudgets([]);
        setTotalCount(0);
        onTotalCountChangeRef.current?.(0);
        return;
      }
      toast.error("Failed to fetch budgets");
      setBudgets([]);
      setTotalCount(0);
      onTotalCountChangeRef.current?.(0);
    } finally {
      setLoading(false);
    }
  }, [workspaceId, currentPage, filters]);

  const filtersKey = useMemo(() => JSON.stringify(filters ?? {}), [filters]);

  useEffect(() => {
    if (!workspaceId) {
      setLoading(false);
      return;
    }
    if (permissionsLoading) {
      return;
    }
    if (permissions?.canView === false) {
      setAccessDenied(true);
      setBudgets([]);
      setTotalCount(0);
      onTotalCountChange?.(0);
      setLoading(false);
      return;
    }
    fetchBudgets();
  }, [
    workspaceId,
    fetchBudgets,
    refreshKey,
    permissionsLoading,
    permissions?.canView,
    filtersKey,
  ]);

  const pageIds = useMemo(() => budgets.map((b) => String(b.id)), [budgets]);
  const allOnPageSelected =
    pageIds.length > 0 && pageIds.every((id) => selectedIds.includes(id));
  const someOnPageSelected =
    pageIds.some((id) => selectedIds.includes(id)) && !allOnPageSelected;

  const toggleAllOnPage = () => {
    if (allOnPageSelected) {
      setSelectedIds((prev) => prev.filter((id) => !pageIds.includes(id)));
    } else {
      setSelectedIds((prev) => [...new Set([...prev, ...pageIds])]);
    }
  };

  const toggleRow = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const openBulkDeleteDialog = useCallback(() => {
    if (selectedIds.length === 0) return;
    setBulkDeleteOpen(true);
  }, [selectedIds.length]);

  const confirmBulkDelete = async () => {
    if (selectedIds.length === 0) return;
    setBulkLoading(true);
    try {
      await expenseService.bulkDeleteBudgets(workspaceId, selectedIds);
      toast.success(
        `Deleted ${selectedIds.length} budget${selectedIds.length === 1 ? "" : "s"}`,
      );
      setSelectedIds([]);
      setBulkDeleteOpen(false);
      onRefresh?.();
      await fetchBudgets();
    } catch {
      toast.error("Failed to delete budgets");
    } finally {
      setBulkLoading(false);
    }
  };

  useEffect(() => {
    if (!onBulkToolbarState) return;
    if (selectedIds.length === 0) {
      onBulkToolbarState(null);
      return;
    }
    onBulkToolbarState({
      selectedCount: selectedIds.length,
      selectedIds: [...selectedIds],
      loading: bulkLoading,
      onBulkDelete: openBulkDeleteDialog,
      canDelete: Boolean(permissions?.canDelete),
    });
  }, [
    selectedIds,
    bulkLoading,
    openBulkDeleteDialog,
    onBulkToolbarState,
    permissions?.canDelete,
  ]);

  const confirmDelete = async () => {
    if (!pendingDelete) return;
    try {
      await expenseService.deleteBudget(workspaceId, pendingDelete.id);
      toast.success("Budget deleted");
      setPendingDelete(null);
      onRefresh?.();
      await fetchBudgets();
    } catch {
      toast.error("Failed to delete budget");
      throw new Error("delete failed");
    }
  };

  const showAccessDenied =
    accessDenied || (!permissionsLoading && permissions?.canView === false);

  if ((loading || permissionsLoading) && budgets.length === 0 && !showAccessDenied) {
    return (
      <div
        className="flex min-h-[min(420px,65vh)] w-full flex-col items-center justify-center"
        role="status"
        aria-label="Loading budgets"
      >
        <SectionLoader className="py-0" />
      </div>
    );
  }

  if (showAccessDenied) {
    return (
      <div className="flex min-h-[min(420px,65vh)] w-full flex-col items-center justify-center rounded-lg border border-gray-200 bg-white px-4 py-12 text-center">
        <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full border border-amber-200 bg-amber-50">
          <AlertCircle className="h-6 w-6 text-amber-600" aria-hidden />
        </div>
        <h3 className="text-base font-semibold text-gray-900">
          You don&apos;t have permission to view the budgets!
        </h3>
        <p className="mt-1 max-w-sm text-sm text-gray-500">
          Contact a workspace admin if you need access to budgets in this
          workspace.
        </p>
      </div>
    );
  }

  if (!loading && totalCount === 0) {
    const filteredEmpty = hasActiveFilters || Boolean(search?.trim());
    return (
      <div className="flex min-h-0 flex-1 flex-col space-y-4">
        {hasActiveFilters && onClearFilters && (
          <BudgetAppliedFilters
            workspaceId={workspaceId}
            queryFilters={queryFilters}
            search={search}
            onFilterPatch={onFilterPatch}
            onClearFilters={onClearFilters}
            canViewBudgets={permissions?.canView !== false}
          />
        )}
        <div className="flex min-h-[min(420px,65vh)] w-full flex-col items-center justify-center px-4 py-12 text-center">
          <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full border border-[#e5e7eb] bg-gray-50">
            <PiggyBank className="h-6 w-6 text-gray-400" />
          </div>
          <h3 className="text-base font-semibold text-gray-900">
            {filteredEmpty ? "No matching budgets" : "No budgets yet"}
          </h3>
          <p className="mt-1 max-w-sm text-sm text-gray-500">
            {filteredEmpty
              ? "Try adjusting search or filters."
              : "Create a budget for an event to start tracking spend."}
          </p>
          {!filteredEmpty && permissions?.canCreate && onCreateBudget && (
            <Button
              type="button"
              className="mt-5 h-9 gap-2 rounded-lg px-4 text-sm font-semibold"
              onClick={onCreateBudget}
            >
              <Plus className="h-4 w-4" /> Add budget
            </Button>
          )}
          {filteredEmpty && onClearFilters && (
            <Button
              type="button"
              variant="outline"
              className="mt-5 h-9 rounded-lg border-[#e5e7eb] text-sm"
              onClick={onClearFilters}
            >
              Clear filters
            </Button>
          )}
        </div>
      </div>
    );
  }

  return (
    <TooltipProvider delayDuration={200}>
    <div className="flex min-h-0 flex-1 flex-col space-y-4">
      <DeleteDialog
        open={deleteDialogOpen}
        onOpenChange={(open) => {
          setDeleteDialogOpen(open);
          if (!open) setPendingDelete(null);
        }}
        onConfirm={confirmDelete}
        title="Delete this budget?"
        description={`"${pendingDelete?.label || "This budget"}" will be removed.`}
        confirmText="Delete budget"
      />
      <DeleteDialog
        open={bulkDeleteOpen}
        onOpenChange={setBulkDeleteOpen}
        onConfirm={confirmBulkDelete}
        title={`Delete ${selectedIds.length} budget${selectedIds.length === 1 ? "" : "s"}?`}
        description="Selected budgets will be permanently removed. Linked events will not be deleted."
        confirmText={`Delete ${selectedIds.length} budget${selectedIds.length === 1 ? "" : "s"}`}
      />

      {hasActiveFilters && onClearFilters && (
        <BudgetAppliedFilters
          workspaceId={workspaceId}
          queryFilters={queryFilters}
          search={search}
          onFilterPatch={onFilterPatch}
          onClearFilters={onClearFilters}
          canViewBudgets={permissions?.canView !== false}
        />
      )}

      <div className="relative min-w-0 w-full overflow-x-auto">
        {loading && budgets.length > 0 ? (
          <div
            className="absolute inset-0 z-40 flex items-center justify-center bg-white/75 backdrop-blur-[1px]"
            role="status"
            aria-label="Loading budgets"
          >
            <div className="flex flex-col items-center gap-2">
              <InlineLoader className="scale-150" />
              <span className="text-sm font-medium text-gray-600">
                Loading budgets…
              </span>
            </div>
          </div>
        ) : null}

        <Table
          className={cn(
            loading && budgets.length > 0 && "pointer-events-none select-none opacity-50",
          )}
        >
          <TableHeader className="bg-gray-50">
            <TableRow>
              {showSelection && (
                <TableHead className="sticky left-0 z-20 w-10 bg-gray-50 px-3">
                  <Checkbox
                    className={EXPENSE_TABLE_CHECKBOX_CLASS}
                    checked={
                      allOnPageSelected
                        ? true
                        : someOnPageSelected
                          ? "indeterminate"
                          : false
                    }
                    onCheckedChange={toggleAllOnPage}
                    aria-label="Select all budgets on this page"
                  />
                </TableHead>
              )}
              {visibleColumns.map((col: BudgetTableColumnDefWithLabel) => (
                <TableHead
                  key={col.id}
                  className={cn(
                    col.headClassName,
                    col.id === "status" &&
                      cn(
                        "sticky z-20 bg-gray-50",
                        showRowActions
                          ? "right-[4.5rem] border-l border-[#e5e7eb]"
                          : "right-0",
                      ),
                  )}
                >
                  {col.originalLabel ? (
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <span className="inline-flex max-w-full">
                          {col.sortField ? (
                            <SortableTableHead
                              label={col.label}
                              field={col.sortField}
                              sortField={sortField}
                              sortDirection={sortDirection}
                              onSort={handleSortClick}
                              buttonClassName={col.headerButtonClassName}
                            />
                          ) : (
                            <span
                              className={
                                col.headerButtonClassName || "inline-flex items-center"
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
                      sortDirection={sortDirection}
                      onSort={handleSortClick}
                      buttonClassName={col.headerButtonClassName}
                    />
                  ) : (
                    <span className={col.headerButtonClassName || "inline-flex items-center"}>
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
            {budgets.map((budget) => {
              const id = String(budget.id);
              const isSelected = selectedIds.includes(id);

              return (
                <TableRow
                  key={id}
                  className={cn(
                    "group cursor-pointer transition-colors",
                    isSelected
                      ? cn(
                          EXPENSE_TABLE_SELECTED_ROW_BG,
                          "hover:bg-[color-mix(in_srgb,hsl(var(--primary))_6%,white)] dark:hover:bg-[color-mix(in_srgb,hsl(var(--primary))_10%,hsl(var(--card)))]",
                        )
                      : "hover:bg-gray-50",
                  )}
                  onClick={() =>
                    router.push(
                      workspacePath(
                        workspaceId,
                        `/expenses/budgets/${budget.id}`,
                      ),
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
                        className={EXPENSE_TABLE_CHECKBOX_CLASS}
                        checked={isSelected}
                        onCheckedChange={() => toggleRow(id)}
                        aria-label="Select budget"
                      />
                    </TableCell>
                  )}
                  {visibleColumns.map((col: BudgetTableColumnDefWithLabel) => (
                    <TableCell
                      key={col.id}
                      className={cn(
                        col.cellClassName,
                        col.id === "status" &&
                          leadTableStickyCellClass(
                            isSelected,
                            "status",
                            showRowActions,
                          ),
                      )}
                    >
                      {renderBudgetCell(col, budget, workspaceId, workspaceCurrency)}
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
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 text-gray-400 opacity-0 transition-opacity hover:text-gray-700 group-hover:opacity-100 group-focus-within:opacity-100"
                          >
                            <MoreVertical className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-44">
                          <DropdownMenuItem
                            className="gap-2 text-sm"
                            onClick={() =>
                              router.push(
                                workspacePath(
                                  workspaceId,
                                  `/expenses/budgets/${budget.id}`,
                                ),
                              )
                            }
                          >
                            <Eye className="h-4 w-4" /> View
                          </DropdownMenuItem>
                          {permissions?.canEdit && (
                            <DropdownMenuItem
                              className="gap-2 text-sm"
                              onClick={() =>
                                router.push(
                                  workspacePath(
                                    workspaceId,
                                    `/expenses/budgets/${budget.id}?tab=allocations`,
                                  ),
                                )
                              }
                            >
                              <Pencil className="h-4 w-4" /> Edit allocations
                            </DropdownMenuItem>
                          )}
                          {permissions?.canDelete && (
                            <DropdownMenuItem
                              className="gap-2 text-sm text-red-600 focus:bg-red-50"
                              onClick={() => {
                                const label =
                                  budget.title ||
                                  budget.event_title ||
                                  "this budget";
                                if (onDelete) {
                                  onDelete(budget);
                                } else {
                                  setPendingDelete({ id, label });
                                  setDeleteDialogOpen(true);
                                }
                              }}
                            >
                              <Trash2 className="h-4 w-4" /> Delete
                            </DropdownMenuItem>
                          )}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </TableCell>
                  )}
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>

      <div className="mt-3 flex justify-end">
        <div className="inline-flex items-center gap-2">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-8 w-8 rounded-md text-gray-600 hover:bg-gray-50 hover:text-gray-900 disabled:opacity-40"
            disabled={currentPage <= 1 || loading}
            onClick={() => onPageChange?.(Math.max(1, currentPage - 1))}
            aria-label="Previous page"
          >
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <span className="min-w-[10rem] px-2 text-center text-sm text-gray-500">
            {loading && budgets.length > 0 ? (
              <span className="inline-flex items-center justify-center gap-2 font-medium text-gray-600">
                <InlineLoader />
                Loading…
              </span>
            ) : totalCount === 0 ? (
              <>
                <span className="font-medium text-gray-900">0</span> budgets
              </>
            ) : (
              <>
                Showing{" "}
                <span className="font-medium tabular-nums text-gray-900">
                  {(currentPage - 1) * BUDGET_PAGE_SIZE + 1}–
                  {Math.min(currentPage * BUDGET_PAGE_SIZE, totalCount)}
                </span>{" "}
                of{" "}
                <span className="font-medium tabular-nums text-gray-900">
                  {totalCount}
                </span>{" "}
                budgets
              </>
            )}
          </span>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-8 w-8 rounded-md text-gray-600 hover:bg-gray-50 hover:text-gray-900 disabled:opacity-40"
            disabled={
              loading || currentPage * BUDGET_PAGE_SIZE >= totalCount || totalCount === 0
            }
            onClick={() => onPageChange?.(currentPage + 1)}
            aria-label="Next page"
          >
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
      </div>
    </div>
    </TooltipProvider>
  );
}
