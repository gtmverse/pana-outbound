// @ts-nocheck
import { useState, useEffect, useMemo, useCallback } from "react";
import Link from "next/link";
import { useRouter } from "next/router";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  MoreVertical,
  CheckCircle2,
  Clock,
  AlertCircle,
  Eye,
  Trash2,
  Pencil,
  Tag,
  Receipt,
  ChevronLeft,
  ChevronRight,
  Plus,
  Search,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Badge } from "@/components/ui/badge";
import { format, parseISO } from "date-fns";
import expenseService from "@/lib/expenseService";
import apiClient from "@/lib/apiClient";
import { workspacePath } from "@/lib/workspacePath";
import useSWR from "swr";
import { toast } from "react-hot-toast";
import { DeleteDialog } from "@/components/ui/delete-dialog";
import { formatMoney } from "@/lib/formatMoney";
import { SectionLoader, InlineLoader } from "@/components/ui/loader";
import { cn } from "@/lib/utils";
import { UserAvatar } from "@/components/ui/user-avatar";
import {
  EXPENSE_TABLE_CHECKBOX_CLASS,
  EXPENSE_TABLE_SELECTED_ROW_BG,
  expenseTableStickyCellClass,
  expenseTableStickyHeadClass,
} from "@/lib/expenses-table-layout";
import { SortableTableHead } from "@/components/ui/sortable-table-head";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useListOrdering } from "@/hooks/useListOrdering";
import { EXPENSES_TOGGLE_OPTIONS } from "@/lib/expenses-sort-options";
import {
  buildVisibleExpenseColumns,
  type ExpenseTableColumnDef,
} from "@/lib/expenses-table-columns";

export type ExpenseBulkToolbarState = {
  selectedCount: number;
  selectedIds: string[];
  approvableCount: number;
  rejectableCount: number;
  loading: boolean;
  onBulkApprove: () => void;
  onBulkReject: () => void;
  onBulkDelete: () => void;
  canApprove: boolean;
  canDelete: boolean;
};

interface ExpenseListProps {
  workspaceId: string;
  filters?: any;
  queryFilters?: {
    search?: string;
    status?: string;
    category?: string;
    event?: string;
    min_amount?: string;
    max_amount?: string;
    spent_after?: string;
    spent_before?: string;
  };
  search?: string;
  hasActiveFilters?: boolean;
  onFilterPatch?: (patch: Record<string, string>) => void;
  onClearFilters?: () => void;
  currentPage?: number;
  onPageChange?: (page: number) => void;
  onRefresh?: () => void;
  onBulkToolbarState?: (state: ExpenseBulkToolbarState | null) => void;
  ordering?: string;
  onOrderingChange?: (ordering: string) => void;
  visibleColumnIds?: string[];
  columnVisibility?: Record<string, boolean>;
  columnOrder?: string[];
  columnLabels?: Record<string, string>;
  onTotalCountChange?: (count: number) => void;
  permissions?: {
    canCreate?: boolean;
    canEdit?: boolean;
    canView?: boolean;
    canDelete?: boolean;
  };
  permissionsLoading?: boolean;
  /** Individual plan has no approval workflow. */
  hideReviewActions?: boolean;
}

function getStatusConfig(status: string) {
  switch (status) {
    case "approved":
      return {
        icon: <CheckCircle2 className="h-3 w-3" />,
        label: "Approved",
        className: "border-green-200 bg-green-50 text-green-700",
      };
    case "rejected":
      return {
        icon: <AlertCircle className="h-3 w-3" />,
        label: "Rejected",
        className: "border-red-200 bg-red-50 text-red-700",
      };
    case "pending":
      return {
        icon: <Clock className="h-3 w-3" />,
        label: "Pending",
        className: "border-amber-200 bg-amber-50 text-amber-700",
      };
    default:
      return {
        icon: <Clock className="h-3 w-3" />,
        label: "Draft",
        className: "border-[#e5e7eb] bg-gray-50 text-gray-600",
      };
  }
}

const PAGE_SIZE = 10;

function ExpenseAppliedFilters({
  workspaceId,
  queryFilters,
  search,
  onFilterPatch,
  onClearFilters,
  canViewExpenses = true,
}: {
  workspaceId: string;
  queryFilters: ExpenseListProps["queryFilters"];
  search?: string;
  onFilterPatch?: (patch: Record<string, string>) => void;
  onClearFilters?: () => void;
  canViewExpenses?: boolean;
}) {
  const canLoadFilterData = Boolean(workspaceId && canViewExpenses);
  const { data: categories = [] } = useSWR(
    canLoadFilterData ? `expense-categories-${workspaceId}` : null,
    () => expenseService.getCategories(workspaceId, { silent403: true }),
    { shouldRetryOnError: false, revalidateOnFocus: false, errorRetryCount: 0 },
  );
  const { data: events = [] } = useSWR(
    canLoadFilterData ? `events-list-filt-${workspaceId}` : null,
    async () => {
      const resp = await apiClient.get(`/v1/${workspaceId}/events/`, {
        silent403: true,
      });
      return resp.results || resp;
    },
    { shouldRetryOnError: false, revalidateOnFocus: false, errorRetryCount: 0 },
  );

  const q = queryFilters || {};
  const categoryName =
    categories.find((c: any) => c.id === q.category)?.name || q.category;
  const eventName =
    events.find((e: any) => e.id === q.event)?.name || q.event;

  return (
    <div className="flex flex-wrap items-center gap-2 pb-2">
      <span className="mr-1 text-[10px] font-semibold uppercase tracking-widest text-gray-400">
        Filters applied:
      </span>

      {q.status && q.status !== "all" && (
        <Badge
          variant="secondary"
          className="flex items-center gap-1.5 border-none bg-gray-100 px-2 py-1 text-gray-700"
        >
          <span className="text-[10px] font-bold uppercase opacity-60">
            Status
          </span>
          <span className="font-medium capitalize">{q.status}</span>
          <button
            type="button"
            onClick={() => onFilterPatch?.({ status: "all" })}
            className="ml-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-gray-200/80 text-xs text-gray-500 hover:text-gray-900"
            aria-label="Remove status filter"
          >
            ×
          </button>
        </Badge>
      )}

      {q.category && q.category !== "all" && (
        <Badge
          variant="secondary"
          className="flex items-center gap-1.5 border-none bg-gray-100 px-2 py-1 text-gray-700"
        >
          <span className="text-[10px] font-bold uppercase opacity-60">
            Category
          </span>
          <span className="font-medium">{categoryName}</span>
          <button
            type="button"
            onClick={() => onFilterPatch?.({ category: "all" })}
            className="ml-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-gray-200/80 text-xs text-gray-500 hover:text-gray-900"
            aria-label="Remove category filter"
          >
            ×
          </button>
        </Badge>
      )}

      {q.event && q.event !== "all" && (
        <Badge
          variant="secondary"
          className="flex items-center gap-1.5 border-none bg-gray-100 px-2 py-1 text-gray-700"
        >
          <span className="text-[10px] font-bold uppercase opacity-60">
            Event
          </span>
          <span className="font-medium">{eventName}</span>
          <button
            type="button"
            onClick={() => onFilterPatch?.({ event: "all" })}
            className="ml-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-gray-200/80 text-xs text-gray-500 hover:text-gray-900"
            aria-label="Remove event filter"
          >
            ×
          </button>
        </Badge>
      )}

      {(q.min_amount || q.max_amount) && (
        <Badge
          variant="secondary"
          className="flex items-center gap-1.5 border-none bg-gray-100 px-2 py-1 text-gray-700"
        >
          <span className="text-[10px] font-bold uppercase opacity-60">
            Amount
          </span>
          <span className="font-medium">
            {q.min_amount || "0"} – {q.max_amount || "∞"}
          </span>
          <button
            type="button"
            onClick={() =>
              onFilterPatch?.({ min_amount: "", max_amount: "" })
            }
            className="ml-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-gray-200/80 text-xs text-gray-500 hover:text-gray-900"
            aria-label="Remove amount filter"
          >
            ×
          </button>
        </Badge>
      )}

      {(q.spent_after || q.spent_before) && (
        <Badge
          variant="secondary"
          className="flex items-center gap-1.5 border-none bg-gray-100 px-2 py-1 text-gray-700"
        >
          <span className="text-[10px] font-bold uppercase opacity-60">
            Period
          </span>
          <span className="font-medium">
            {q.spent_after || "…"} – {q.spent_before || "…"}
          </span>
          <button
            type="button"
            onClick={() =>
              onFilterPatch?.({ spent_after: "", spent_before: "" })
            }
            className="ml-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-gray-200/80 text-xs text-gray-500 hover:text-gray-900"
            aria-label="Remove period filter"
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
            aria-label="Remove search filter"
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

function renderExpenseColumnCell(
  col: ExpenseTableColumnDef,
  expense: any,
  workspaceId: string,
  workspaceCurrency: string,
  dateLabelFn: (expense: any) => string,
) {
  const statusConfig = getStatusConfig(expense.status);
  const currency = expense.currency || workspaceCurrency;

  switch (col.id) {
    case "name":
      return (
        <>
          <span className="block truncate">
            {expense.name || expense.description || "Untitled Expense"}
          </span>
          {expense.description && expense.name ? (
            <span className="mt-0.5 block truncate text-xs font-normal text-gray-500">
              {expense.description}
            </span>
          ) : null}
        </>
      );
    case "category":
      return expense.category_name ? (
        <span className="inline-flex items-center gap-1.5 text-sm text-gray-700">
          <span
            className="h-2 w-2 shrink-0 rounded-full"
            style={{
              backgroundColor: expense.category_color || "#9CA3AF",
            }}
          />
          {expense.category_name}
        </span>
      ) : (
        <span className="text-sm text-gray-300">—</span>
      );
    case "period":
      return dateLabelFn(expense);
    case "event":
      return expense.event && expense.event_title ? (
        <Link
          href={workspacePath(workspaceId, `/${expense.event}`)}
          className="inline-flex items-center gap-1.5 text-sm text-[#8061FF] hover:underline"
          onClick={(e) => e.stopPropagation()}
        >
          <Tag className="h-3.5 w-3.5 shrink-0" />
          {expense.event_title}
        </Link>
      ) : expense.event_title ? (
        <span className="inline-flex items-center gap-1.5 text-sm text-[#8061FF]">
          <Tag className="h-3.5 w-3.5 shrink-0" />
          {expense.event_title}
        </span>
      ) : (
        <span className="text-sm text-gray-300">—</span>
      );
    case "status":
      return (
        <span
          className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium ${statusConfig.className}`}
        >
          {statusConfig.icon}
          {statusConfig.label}
        </span>
      );
    case "amount":
      return (
        <div className="flex flex-col items-end gap-0.5">
          <span>{formatMoney(expense.amount, currency)}</span>
          {expense.effective_amount_base != null &&
            currency.toUpperCase() !== workspaceCurrency.toUpperCase() && (
              <span className="text-xs font-normal text-muted-foreground">
                ≈{" "}
                {formatMoney(expense.effective_amount_base, workspaceCurrency)}
              </span>
            )}
          {expense.effective_amount_base == null &&
            currency.toUpperCase() !== workspaceCurrency.toUpperCase() && (
              <span className="text-xs font-normal text-amber-600">
                rate needed
              </span>
            )}
        </div>
      );
    case "created_by":
      if (!expense.created_by_name && !expense.created_by) {
        return "—";
      }
      return (
        <span className="inline-flex min-w-0 max-w-[12rem] items-center gap-2">
          <UserAvatar
            name={expense.created_by_name}
            email={expense.created_by_email}
            toneSeed={expense.created_by_email || expense.created_by_name}
            src={expense.created_by_avatar_url}
            size="sm"
            className="shrink-0"
          />
          <span className="truncate">{expense.created_by_name}</span>
        </span>
      );
    case "created_at":
      return expense.created_at
        ? format(parseISO(expense.created_at), "d MMM yyyy")
        : "—";
    case "updated_at":
      return expense.updated_at
        ? format(parseISO(expense.updated_at), "d MMM yyyy")
        : "—";
    case "approved_by":
      return expense.approved_by_name || "—";
    case "approved_at":
      return expense.approved_at
        ? format(parseISO(expense.approved_at), "d MMM yyyy")
        : "—";
    default:
      return null;
  }
}

export function ExpenseList({
  workspaceId,
  filters = {},
  queryFilters,
  search = "",
  hasActiveFilters = false,
  onFilterPatch,
  onClearFilters,
  currentPage = 1,
  onPageChange,
  onRefresh,
  onBulkToolbarState,
  ordering = "-created_at",
  onOrderingChange,
  visibleColumnIds,
  columnVisibility,
  columnOrder,
  columnLabels = {},
  onTotalCountChange,
  permissions,
  permissionsLoading = false,
  hideReviewActions = false,
}: ExpenseListProps) {
  const router = useRouter();
  const [expenses, setExpenses] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [accessDenied, setAccessDenied] = useState(false);
  const [totalCount, setTotalCount] = useState(0);
  const [selectedExpenseIds, setSelectedExpenseIds] = useState<string[]>([]);
  const [bulkLoading, setBulkLoading] = useState(false);
  const { data: userData } = useSWR("user-profile", () => apiClient.getMe());
  const workspaceCurrency = userData?.active_workspace?.currency || "USD";
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [expensePendingDelete, setExpensePendingDelete] = useState<{
    id: string;
    label: string;
  } | null>(null);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);

  const showSelection = Boolean(permissions?.canDelete || permissions?.canEdit);
  const showRowActions = Boolean(
    permissions?.canView || permissions?.canEdit || permissions?.canDelete,
  );

  const pageExpenseIds = useMemo(
    () => expenses.map((e) => String(e.id)),
    [expenses],
  );

  const allOnPageSelected =
    pageExpenseIds.length > 0 &&
    pageExpenseIds.every((id) => selectedExpenseIds.includes(id));
  const someOnPageSelected =
    pageExpenseIds.some((id) => selectedExpenseIds.includes(id)) &&
    !allOnPageSelected;

  const selectedExpenses = useMemo(
    () =>
      expenses.filter((e) => selectedExpenseIds.includes(String(e.id))),
    [expenses, selectedExpenseIds],
  );

  const approvableSelectedCount = useMemo(
    () =>
      selectedExpenses.filter(
        (e) => e.status === "draft" || e.status === "pending",
      ).length,
    [selectedExpenses],
  );

  const rejectableSelectedCount = approvableSelectedCount;

  const visibleColumns = useMemo(() => {
    const built = buildVisibleExpenseColumns(
      columnVisibility || {},
      columnOrder || [],
      columnLabels || {},
    );
    if (visibleColumnIds?.length) {
      const byId = Object.fromEntries(built.map((c) => [c.id, c]));
      return visibleColumnIds
        .map((id) => byId[id])
        .filter(Boolean) as typeof built;
    }
    return built;
  }, [visibleColumnIds, columnVisibility, columnOrder, columnLabels]);

  const { sortField, sortDirection, handleSortClick } = useListOrdering(
    ordering,
    (nextOrdering) => onOrderingChange?.(nextOrdering),
    EXPENSES_TOGGLE_OPTIONS,
  );

  const toggleExpenseSelection = useCallback((expenseId: string) => {
    setSelectedExpenseIds((prev) =>
      prev.includes(expenseId)
        ? prev.filter((id) => id !== expenseId)
        : [...prev, expenseId],
    );
  }, []);

  const toggleAllOnPage = useCallback(() => {
    setSelectedExpenseIds((prev) => {
      if (allOnPageSelected) {
        return prev.filter((id) => !pageExpenseIds.includes(id));
      }
      return Array.from(new Set([...prev, ...pageExpenseIds]));
    });
  }, [allOnPageSelected, pageExpenseIds]);

  useEffect(() => {
    setSelectedExpenseIds([]);
  }, [filters]);

  useEffect(() => {
    return () => onBulkToolbarState?.(null);
  }, [onBulkToolbarState]);

  async function fetchExpenses(page = 1) {
    if (!workspaceId) return;
    try {
      setLoading(true);
      setAccessDenied(false);
      let p = page;
      let { results, count } = await expenseService.getExpensesPage(
        workspaceId,
        {
          ...filters,
          page: p,
          page_size: PAGE_SIZE,
        },
        { silent403: true },
      );
      const total = typeof count === "number" ? count : 0;
      const lastPage = Math.max(1, Math.ceil(total / PAGE_SIZE) || 1);
      if (p > lastPage) {
        p = lastPage;
        ({ results, count } = await expenseService.getExpensesPage(
          workspaceId,
          {
            ...filters,
            page: p,
            page_size: PAGE_SIZE,
          },
          { silent403: true },
        ));
      }
      setExpenses(Array.isArray(results) ? results : []);
      setTotalCount(typeof count === "number" ? count : 0);
      onTotalCountChange?.(typeof count === "number" ? count : 0);
      if (p !== page) onPageChange?.(p);
    } catch (error: any) {
      if (error?.status === 403) {
        setAccessDenied(true);
        setExpenses([]);
        setTotalCount(0);
        onTotalCountChange?.(0);
        return;
      }
      toast.error("Failed to fetch expenses");
      setExpenses([]);
      setTotalCount(0);
      onTotalCountChange?.(0);
    } finally {
      setLoading(false);
    }
  }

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
      setExpenses([]);
      setTotalCount(0);
      onTotalCountChange?.(0);
      setLoading(false);
      return;
    }
    fetchExpenses(currentPage);
  }, [
    workspaceId,
    currentPage,
    filtersKey,
    permissionsLoading,
    permissions?.canView,
  ]);

  const openDeleteDialog = (expense: {
    id: string;
    name?: string;
    description?: string;
  }) => {
    setExpensePendingDelete({
      id: expense.id,
      label: expense.name || expense.description || "Untitled Expense",
    });
    setDeleteDialogOpen(true);
  };

  const confirmDelete = async () => {
    if (!expensePendingDelete) return;
    try {
      await expenseService.deleteExpense(workspaceId, expensePendingDelete.id);
      toast.success("Expense deleted");
      setExpensePendingDelete(null);
      onRefresh?.();
      await fetchExpenses(currentPage);
    } catch (error) {
      toast.error("Failed to delete expense");
      throw error;
    }
  };

  const handleApprove = async (id: string) => {
    try {
      await expenseService.approveExpense(workspaceId, id);
      setExpenses((prev) =>
        prev.map((e) => (e.id === id ? { ...e, status: "approved" } : e)),
      );
      setSelectedExpenseIds((prev) => prev.filter((x) => x !== id));
      onRefresh?.();
      toast.success("Expense approved");
    } catch (error: any) {
      toast.error(error?.message || "Failed to approve expense");
    }
  };

  const handleReject = async (id: string) => {
    try {
      await expenseService.rejectExpense(workspaceId, id);
      setExpenses((prev) =>
        prev.map((e) => (e.id === id ? { ...e, status: "rejected" } : e)),
      );
      setSelectedExpenseIds((prev) => prev.filter((x) => x !== id));
      onRefresh?.();
      toast.success("Expense rejected");
    } catch (error) {
      toast.error("Failed to reject expense");
    }
  };

  const openBulkDeleteDialog = useCallback(() => {
    if (selectedExpenseIds.length === 0) return;
    setBulkDeleteOpen(true);
  }, [selectedExpenseIds.length]);

  const confirmBulkDelete = async () => {
    if (selectedExpenseIds.length === 0) return;
    setBulkLoading(true);
    try {
      await expenseService.bulkDeleteExpenses(workspaceId, selectedExpenseIds);
      toast.success(
        `Deleted ${selectedExpenseIds.length} expense${selectedExpenseIds.length === 1 ? "" : "s"}`,
      );
      setSelectedExpenseIds([]);
      setBulkDeleteOpen(false);
      onRefresh?.();
      await fetchExpenses(currentPage);
    } catch (error) {
      toast.error("Failed to delete expenses");
    } finally {
      setBulkLoading(false);
    }
  };

  const handleBulkApprove = useCallback(async () => {
    const approvable = selectedExpenses.filter(
      (e) => e.status === "draft" || e.status === "pending",
    );
    if (approvable.length === 0) return;
    setBulkLoading(true);
    try {
      const ids = approvable.map((e) => String(e.id));
      await expenseService.bulkApproveExpenses(workspaceId, ids);
      const approvedIds = new Set(ids);
      setExpenses((prev) =>
        prev.map((e) =>
          approvedIds.has(String(e.id)) ? { ...e, status: "approved" } : e,
        ),
      );
      setSelectedExpenseIds((prev) =>
        prev.filter((id) => !approvedIds.has(id)),
      );
      toast.success(
        `Approved ${ids.length} expense${ids.length === 1 ? "" : "s"}`,
      );
      onRefresh?.();
    } catch (error) {
      toast.error("Failed to approve expenses");
    } finally {
      setBulkLoading(false);
    }
  }, [selectedExpenses, workspaceId, onRefresh]);

  const handleBulkReject = useCallback(async () => {
    const rejectable = selectedExpenses.filter(
      (e) => e.status === "draft" || e.status === "pending",
    );
    if (rejectable.length === 0) return;
    setBulkLoading(true);
    try {
      const ids = rejectable.map((e) => String(e.id));
      await expenseService.bulkRejectExpenses(workspaceId, ids);
      const rejectedIds = new Set(ids);
      setExpenses((prev) =>
        prev.map((e) =>
          rejectedIds.has(String(e.id)) ? { ...e, status: "rejected" } : e,
        ),
      );
      setSelectedExpenseIds((prev) =>
        prev.filter((id) => !rejectedIds.has(id)),
      );
      toast.success(
        `Rejected ${ids.length} expense${ids.length === 1 ? "" : "s"}`,
      );
      onRefresh?.();
    } catch (error) {
      toast.error("Failed to reject expenses");
    } finally {
      setBulkLoading(false);
    }
  }, [selectedExpenses, workspaceId, onRefresh]);

  useEffect(() => {
    if (!onBulkToolbarState) return;
    if (selectedExpenseIds.length === 0) {
      onBulkToolbarState(null);
      return;
    }
    onBulkToolbarState({
      selectedCount: selectedExpenseIds.length,
      selectedIds: [...selectedExpenseIds],
      approvableCount: approvableSelectedCount,
      rejectableCount: rejectableSelectedCount,
      loading: bulkLoading,
      onBulkApprove: handleBulkApprove,
      onBulkReject: handleBulkReject,
      onBulkDelete: openBulkDeleteDialog,
      canApprove: Boolean(permissions?.canEdit) && !hideReviewActions,
      canDelete: Boolean(permissions?.canDelete),
    });
  }, [
    selectedExpenseIds,
    approvableSelectedCount,
    rejectableSelectedCount,
    bulkLoading,
    handleBulkApprove,
    handleBulkReject,
    openBulkDeleteDialog,
    onBulkToolbarState,
    permissions?.canEdit,
    permissions?.canDelete,
    hideReviewActions,
  ]);

  const dateLabel = (expense: any) => {
    if (expense.spent_from) {
      const from = format(parseISO(expense.spent_from), "d MMM yyyy");
      if (!expense.spent_to || expense.spent_to === expense.spent_from)
        return from;
      return `${format(parseISO(expense.spent_from), "d MMM")} – ${format(parseISO(expense.spent_to), "d MMM yyyy")}`;
    }
    if (expense.created_at) {
      return format(parseISO(expense.created_at), "d MMM yyyy");
    }
    return "—";
  };

  const showAccessDenied =
    accessDenied || (!permissionsLoading && permissions?.canView === false);

  if ((loading || permissionsLoading) && expenses.length === 0 && !showAccessDenied) {
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <div
          className="flex min-h-[min(420px,65vh)] flex-1 items-center justify-center rounded-lg border border-gray-200 bg-white"
          role="status"
          aria-label="Loading expenses"
        >
          <SectionLoader className="py-0" />
        </div>
      </div>
    );
  }

  if (showAccessDenied) {
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <div
          className={cn(
            "flex min-h-[min(420px,65vh)] flex-1 flex-col items-center justify-center rounded-lg border border-gray-200 bg-white px-4 py-12 text-center",
          )}
        >
          <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full border border-amber-200 bg-amber-50">
            <AlertCircle className="h-6 w-6 text-amber-600" aria-hidden />
          </div>
          <h3 className="text-base font-semibold text-gray-900">
            You don&apos;t have permission to view the expenses!
          </h3>
          <p className="mt-1 max-w-sm text-sm text-gray-500">
            Contact a workspace admin if you need access to expenses in this
            workspace.
          </p>
        </div>
      </div>
    );
  }

  if (!loading && totalCount === 0) {
    const filteredEmpty = hasActiveFilters || Boolean(search?.trim());
    const canViewExpenses = permissions?.canView !== false;
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        {hasActiveFilters && onClearFilters && (
          <ExpenseAppliedFilters
            workspaceId={workspaceId}
            queryFilters={queryFilters}
            search={search}
            onFilterPatch={onFilterPatch}
            onClearFilters={onClearFilters}
            canViewExpenses={canViewExpenses}
          />
        )}
        <div
          className={cn(
            "flex min-h-[min(420px,65vh)] flex-1 flex-col items-center justify-center rounded-lg border border-gray-200 bg-white px-4 py-12 text-center",
          )}
        >
        <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full border border-[#e5e7eb] bg-gray-50">
          <Receipt className="h-6 w-6 text-gray-400" aria-hidden />
        </div>
        <h3 className="text-base font-semibold text-gray-900">
          {filteredEmpty ? "No matching expenses" : "No expenses yet"}
        </h3>
        <p className="mt-1 max-w-sm text-sm text-gray-500">
          {filteredEmpty
            ? "Try adjusting search or filters."
            : "Add your first expense to start tracking spend."}
        </p>
        {!filteredEmpty && permissions?.canCreate && (
          <Link
            href={workspacePath(workspaceId, "/expenses/new")}
            className="mt-5"
          >
            <Button className="h-9 gap-2 rounded-lg px-4 text-sm font-semibold">
              <Plus className="h-4 w-4" />
              Add expense
            </Button>
          </Link>
        )}
        {filteredEmpty && onClearFilters && (
          <Button
            type="button"
            variant="outline"
            className="mt-5 h-9 rounded-lg border-[#e5e7eb] text-sm font-medium text-gray-700 hover:bg-gray-50"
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
          if (!open) setExpensePendingDelete(null);
        }}
        onConfirm={confirmDelete}
        title="Delete this expense?"
        description={
          expensePendingDelete
            ? `"${expensePendingDelete.label}" will be permanently removed. This action cannot be undone.`
            : "This expense will be permanently removed. This action cannot be undone."
        }
        confirmText="Delete expense"
      />
      <DeleteDialog
        open={bulkDeleteOpen}
        onOpenChange={setBulkDeleteOpen}
        onConfirm={confirmBulkDelete}
        title={`Delete ${selectedExpenseIds.length} expense${selectedExpenseIds.length === 1 ? "" : "s"}?`}
        description="Selected expenses will be permanently removed. This action cannot be undone."
        confirmText={`Delete ${selectedExpenseIds.length} expense${selectedExpenseIds.length === 1 ? "" : "s"}`}
      />

      {hasActiveFilters && onClearFilters && (
        <ExpenseAppliedFilters
          workspaceId={workspaceId}
          queryFilters={queryFilters}
          search={search}
          onFilterPatch={onFilterPatch}
          onClearFilters={onClearFilters}
          canViewExpenses={permissions?.canView !== false}
        />
      )}

      <div className="relative min-h-0 w-full flex-1 overflow-x-auto">
        {loading && expenses.length > 0 ? (
          <div
            className="absolute inset-0 z-40 flex items-center justify-center bg-white/75 backdrop-blur-[1px]"
            role="status"
            aria-label="Loading expenses"
          >
            <div className="flex flex-col items-center gap-2">
              <InlineLoader className="scale-150" />
              <span className="text-sm font-medium text-gray-600">
                Loading expenses…
              </span>
            </div>
          </div>
        ) : null}

        <Table
          className={cn(
            loading && expenses.length > 0 && "pointer-events-none select-none opacity-50",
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
                    aria-label="Select all expenses on this page"
                  />
                </TableHead>
              )}
              {visibleColumns.map((col) => (
                <TableHead
                  key={col.id}
                  className={cn(
                    col.headClassName,
                    col.id === "status" &&
                      cn(
                        expenseTableStickyHeadClass("status", showRowActions),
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
                      sortDirection={sortDirection}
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
                <TableHead
                  className={cn(
                    hideReviewActions
                      ? "sticky right-0 z-30 w-12 min-w-12 bg-gray-50 px-2 text-right"
                      : "sticky right-0 z-30 w-[10.5rem] min-w-[10.5rem] bg-gray-50 px-2 text-right",
                    expenseTableStickyHeadClass("right", showRowActions),
                  )}
                >
                  <span className="sr-only">Actions</span>
                </TableHead>
              )}
            </TableRow>
          </TableHeader>
          <TableBody>
            {expenses.map((expense) => {
              const expenseId = String(expense.id);
              const isSelected = selectedExpenseIds.includes(expenseId);
              const canReview =
                !hideReviewActions &&
                (expense.status === "pending" || expense.status === "draft") &&
                permissions?.canEdit;
              return (
                <TableRow
                  key={expense.id}
                  className={cn(
                    "group cursor-pointer transition-colors",
                    isSelected
                      ? cn(
                          EXPENSE_TABLE_SELECTED_ROW_BG,
                          "hover:bg-[color-mix(in_srgb,hsl(var(--primary))_6%,white)]",
                        )
                      : "hover:bg-gray-50",
                  )}
                  onClick={() =>
                    router.push(
                      workspacePath(workspaceId, `/expenses/${expense.id}`),
                    )
                  }
                >
                  {showSelection && (
                    <TableCell
                      className={cn(
                        "w-10 px-3 align-middle",
                        expenseTableStickyCellClass(isSelected, "left"),
                      )}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <Checkbox
                        className={EXPENSE_TABLE_CHECKBOX_CLASS}
                        checked={isSelected}
                        onCheckedChange={() => toggleExpenseSelection(expenseId)}
                        aria-label={`Select ${expense.name || expense.description || "expense"}`}
                      />
                    </TableCell>
                  )}
                  {visibleColumns.map((col) => (
                    <TableCell
                      key={col.id}
                      className={cn(
                        col.cellClassName,
                        col.id === "status" &&
                          expenseTableStickyCellClass(
                            isSelected,
                            "status",
                            showRowActions,
                          ),
                      )}
                    >
                      {renderExpenseColumnCell(
                        col,
                        expense,
                        workspaceId,
                        workspaceCurrency,
                        dateLabel,
                      )}
                    </TableCell>
                  ))}
                  {showRowActions && (
                    <TableCell
                      className={cn(
                        hideReviewActions
                          ? "w-12 min-w-12 px-2 text-right align-middle"
                          : "w-[10.5rem] min-w-[10.5rem] px-2 text-right align-middle",
                        expenseTableStickyCellClass(isSelected, "right"),
                      )}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="inline-flex items-center justify-end gap-1">
                        {canReview && (
                          <>
                            <Button
                              type="button"
                              size="sm"
                              className="h-7 rounded-md bg-[#00C350] px-2.5 text-xs font-medium text-white shadow-none hover:bg-[#00A844]"
                              onClick={() => handleApprove(expense.id)}
                            >
                              Approve
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className="h-7 rounded-md border-red-200 bg-white px-2.5 text-xs font-medium text-red-600 shadow-none hover:bg-red-50 hover:text-red-700"
                              onClick={() => handleReject(expense.id)}
                            >
                              Reject
                            </Button>
                          </>
                        )}
                        {(permissions?.canView ||
                          permissions?.canEdit ||
                          permissions?.canDelete) && (
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8 text-gray-500 hover:bg-gray-100"
                                aria-label="More actions"
                              >
                                <MoreVertical className="h-4 w-4" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              {permissions.canView && (
                                <DropdownMenuItem
                                  className="flex cursor-pointer items-center gap-2"
                                  onClick={() =>
                                    router.push(
                                      workspacePath(
                                        workspaceId,
                                        `/expenses/${expense.id}`,
                                      ),
                                    )
                                  }
                                >
                                  <Eye className="h-4 w-4" /> View
                                </DropdownMenuItem>
                              )}
                              {permissions.canEdit && (
                                <DropdownMenuItem
                                  className="flex cursor-pointer items-center gap-2"
                                  onClick={() =>
                                    router.push(
                                      workspacePath(workspaceId, `/expenses/${expense.id}/edit`),
                                    )
                                  }
                                >
                                  <Pencil className="h-4 w-4" /> Edit
                                </DropdownMenuItem>
                              )}
                              {canReview && (
                                <>
                                  <DropdownMenuItem
                                    className="flex cursor-pointer items-center gap-2"
                                    onClick={() => handleApprove(expense.id)}
                                  >
                                    <CheckCircle2 className="h-4 w-4" /> Approve
                                  </DropdownMenuItem>
                                  <DropdownMenuItem
                                    className="flex cursor-pointer items-center gap-2 text-red-600"
                                    onClick={() => handleReject(expense.id)}
                                  >
                                    <AlertCircle className="h-4 w-4" /> Reject
                                  </DropdownMenuItem>
                                </>
                              )}
                              {permissions.canDelete && (
                                <DropdownMenuItem
                                  className="flex cursor-pointer items-center gap-2 text-red-600"
                                  onClick={() => openDeleteDialog(expense)}
                                >
                                  <Trash2 className="h-4 w-4" /> Delete
                                </DropdownMenuItem>
                              )}
                            </DropdownMenuContent>
                          </DropdownMenu>
                        )}
                      </div>
                    </TableCell>
                  )}
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>

      <div className="flex shrink-0 justify-end pt-1">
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
            {loading && expenses.length > 0 ? (
              <span className="inline-flex items-center justify-center gap-2 font-medium text-gray-600">
                <InlineLoader />
                Loading…
              </span>
            ) : totalCount === 0 ? (
              <>
                <span className="font-medium text-gray-900">0</span> expenses
              </>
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
                expenses
              </>
            )}
          </span>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-8 w-8 rounded-md text-gray-600 hover:bg-gray-50 hover:text-gray-900 disabled:opacity-40"
            disabled={
              loading ||
              currentPage * PAGE_SIZE >= totalCount ||
              totalCount === 0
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
