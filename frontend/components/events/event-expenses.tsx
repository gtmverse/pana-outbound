// @ts-nocheck
import { useState, useEffect, useCallback, useMemo } from "react";
import { useRouter } from "next/router";
import { Button } from "@/components/ui/button";
import { SectionLoader } from "@/components/ui/loader";
import {
  Plus,
  Search,
  Filter,
  Download,
  MoreVertical,
  Trash2,
  Edit,
  Receipt,
  ChevronDown,
} from "lucide-react";
import expenseService from "@/lib/expenseService";
import apiClient from "@/lib/apiClient";
import { workspacePath } from "@/lib/workspacePath";
import useSWR from "swr";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import ExpenseForm from "@/components/expenses/ExpenseForm";
import type { FormNavigationGuardApi } from "@/hooks/useFormPagePersistence";
import { EventExpenseMetricCards } from "@/components/expenses/workspace-expense-metric-cards";
import { CurrencyBreakdown } from "@/components/expenses/CurrencyBreakdown";
import { EventTabSection, EventTabToolbar } from "@/components/events/event-tab-ui";
import { cn } from "@/lib/utils";
import { SortDropdown } from "@/components/ui/sort-dropdown";
import { parseOrdering } from "@/lib/list-ordering";
import {
  DEFAULT_EVENT_EXPENSES_ORDERING,
  EVENT_EXPENSES_SORT_OPTIONS,
} from "@/lib/expenses-sort-options";
import toast from "react-hot-toast";
import { formatMoney } from "@/lib/formatMoney";
import { format, parseISO } from "date-fns";

interface EventExpensesProps {
  eventId: string;
  workspaceId: string;
  event?: any;
  permissions?: {
    canCreate: boolean;
    canView: boolean;
    canEdit: boolean;
    canDelete: boolean;
  }
}

function escapeCsvField(value) {
  if (value == null || value === "") return "";
  const s = String(value);
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function formatCurrencyAmount(currency, amount) {
  return formatMoney(amount, currency || "USD");
}

function formatExpenseDateTime(value) {
  if (!value) return "—";
  try {
    return format(parseISO(value), "d MMM yyyy");
  } catch {
    return "—";
  }
}

const STATUS_FILTERS = [
  { value: "all", label: "Any status" },
  { value: "approved", label: "Approved" },
  { value: "pending", label: "Pending" },
  { value: "draft", label: "Draft" },
  { value: "rejected", label: "Rejected" },
  { value: "overdue", label: "Overdue" },
  { value: "paid", label: "Paid" },
];

function getStatusPillClass(status) {
  switch (status?.toLowerCase()) {
    case "paid":
    case "approved":
      return "bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200/80";
    case "pending":
      return "bg-amber-50 text-amber-900 ring-1 ring-amber-200/80";
    case "overdue":
    case "rejected":
      return "bg-red-50 text-red-800 ring-1 ring-red-200/80";
    case "draft":
      return "bg-gray-100 text-gray-700 ring-1 ring-gray-200/90";
    default:
      return "bg-gray-100 text-gray-700 ring-1 ring-gray-200/90";
  }
}

export default function EventExpenses({
  eventId,
  workspaceId,
  event: eventProp,
  permissions,
}: EventExpensesProps) {
  const router = useRouter();
  const [expenses, setExpenses] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [filterStatus, setFilterStatus] = useState("all");
  const [ordering, setOrdering] = useState(DEFAULT_EVENT_EXPENSES_ORDERING);
  const [expenseSheetOpen, setExpenseSheetOpen] = useState(false);
  const [editSheetOpen, setEditSheetOpen] = useState(false);
  const [addExpenseGuard, setAddExpenseGuard] =
    useState<FormNavigationGuardApi | null>(null);
  const [editExpenseGuard, setEditExpenseGuard] =
    useState<FormNavigationGuardApi | null>(null);

  const handleAddExpenseSheetOpenChange = (open: boolean) => {
    if (!open && addExpenseGuard?.isDirty) {
      addExpenseGuard.requestLeave(() => setExpenseSheetOpen(false));
      return;
    }
    setExpenseSheetOpen(open);
  };

  const handleEditExpenseSheetOpenChange = (open: boolean) => {
    if (!open) {
      if (editExpenseGuard?.isDirty) {
        editExpenseGuard.requestLeave(() => {
          setEditSheetOpen(false);
          setEditingExpense(null);
        });
        return;
      }
      setEditingExpense(null);
    }
    setEditSheetOpen(open);
  };
  const [editingExpense, setEditingExpense] = useState<any>(null);
  const [roiSummary, setRoiSummary] = useState<any>(null);

  const { data: userData } = useSWR("user-profile", () => apiClient.getMe());
  const workspaceCurrency = userData?.active_workspace?.currency || "USD";

  const fetchRoiSummary = useCallback(async () => {
    if (!workspaceId || !eventId) return;
    try {
      const data = await expenseService.getEventExpenseRoi(workspaceId, eventId);
      setRoiSummary(data);
    } catch {
      setRoiSummary(null);
    }
  }, [workspaceId, eventId]);

  const fetchExpenses = useCallback(async () => {
    if (!workspaceId) return;
    try {
      setLoading(true);
      const params = eventId ? { event: eventId } : {};
      const data = await expenseService.getExpenses(workspaceId, params);
      setExpenses(Array.isArray(data) ? data : []);
    } catch (error) {
      console.error("Failed to fetch expenses:", error);
      setExpenses([]);
    } finally {
      setLoading(false);
    }
  }, [workspaceId, eventId]);

  useEffect(() => {
    if (workspaceId) {
      fetchExpenses();
      fetchRoiSummary();
    }
  }, [workspaceId, fetchExpenses, fetchRoiSummary]);

  const event = eventProp;
  const displayCurrency = roiSummary?.base_currency || workspaceCurrency;
  const totalBudget = roiSummary?.allocated_budget ?? 0;
  const totalSpent = roiSummary?.total_spend ?? 0;
  const committedTotal = roiSummary?.total_committed ?? 0;
  const expectedLeads = event?.expected_leads ?? 0;
  const expectedDemos = event?.expected_demo_bookings ?? 0;

  const expenseTitle = (e) =>
    e.name || e.description || "Untitled expense";

  const filteredExpenses = useMemo(() => {
    let list = [...expenses];
    if (filterStatus !== "all") {
      const fs = filterStatus.toLowerCase();
      list = list.filter(
        (e) => (e.status || "draft").toLowerCase() === fs,
      );
    }
    const q = searchQuery.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (e) =>
          expenseTitle(e).toLowerCase().includes(q) ||
          (e.description || "").toLowerCase().includes(q) ||
          (e.category_name || "").toLowerCase().includes(q) ||
          (e.created_by_name || "").toLowerCase().includes(q) ||
          (e.approved_by_name || "").toLowerCase().includes(q),
      );
    }
    const amt = (e) => Number(e.amount) || 0;
    const { sortField, sortDirection } = parseOrdering(
      ordering,
      DEFAULT_EVENT_EXPENSES_ORDERING,
    );
    list.sort((a, b) => {
      if (sortField === "amount") {
        const diff = amt(a) - amt(b);
        return sortDirection === "desc" ? -diff : diff;
      }
      const cmp = expenseTitle(a).localeCompare(expenseTitle(b), undefined, {
        sensitivity: "base",
      });
      return sortDirection === "desc" ? -cmp : cmp;
    });
    return list;
  }, [expenses, filterStatus, searchQuery, ordering]);

  const exportCsv = () => {
    if (!expenses.length) {
      toast.error("No expenses to export");
      return;
    }
    const headers = [
      "name",
      "description",
      "category_name",
      "amount",
      "currency",
      "status",
      "created_by_name",
      "created_at",
      "updated_at",
      "approved_by_name",
      "approved_at",
    ];
    const lines = [
      headers.join(","),
      ...expenses.map((e) =>
        headers
          .map((h) => escapeCsvField(e[h]))
          .join(","),
      ),
    ];
    const blob = new Blob([lines.join("\n")], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `event-${eventId}-expenses.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    toast.success(`Exported ${expenses.length} expense(s)`);
  };

  const handleDelete = async (id) => {
    if (!window.confirm("Delete this expense? This cannot be undone."))
      return;
    try {
      await expenseService.deleteExpense(workspaceId, id);
      toast.success("Expense deleted");
      fetchExpenses();
    } catch {
      toast.error("Failed to delete expense");
    }
  };

  if (loading) {
    return <SectionLoader />;
  }

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <EventTabToolbar
        title={`Expenses (${expenses.length})`}
        actions={
          <>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm" className="border-gray-200">
                  <Download className="mr-2 h-4 w-4" />
                  Export
                  <ChevronDown className="ml-2 h-4 w-4 opacity-60" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52">
                <DropdownMenuItem onClick={exportCsv}>
                  Download CSV (this event)
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            {permissions?.canCreate ? (
              <Button size="sm" onClick={() => setExpenseSheetOpen(true)}>
                <Plus className="mr-2 h-4 w-4" />
                Add expense
              </Button>
            ) : null}
          </>
        }
      />

      <Sheet open={expenseSheetOpen} onOpenChange={handleAddExpenseSheetOpenChange}>
        <SheetContent
          side="right"
          className="w-full overflow-y-auto sm:max-w-lg"
        >
          <SheetHeader>
            <SheetTitle>Add Expense</SheetTitle>
          </SheetHeader>
          <div className="mt-6">
            <ExpenseForm
              workspaceId={workspaceId}
              defaultEventId={eventId}
              lockEvent
              defaultExpenseCurrency={
                event?.default_expense_currency || undefined
              }
              submitLabel="Save Expense"
              onNavigationGuard={setAddExpenseGuard}
              onSuccess={() => {
                fetchExpenses();
                fetchRoiSummary();
                setExpenseSheetOpen(false);
              }}
              onCancel={() => setExpenseSheetOpen(false)}
            />
          </div>
        </SheetContent>
      </Sheet>

      <Sheet
        open={editSheetOpen}
        onOpenChange={handleEditExpenseSheetOpenChange}
      >
        <SheetContent
          side="right"
          className="w-full overflow-y-auto sm:max-w-lg"
        >
          <SheetHeader>
            <SheetTitle>Edit Expense</SheetTitle>
          </SheetHeader>
          <div className="mt-6">
            {editingExpense && (
              <ExpenseForm
                workspaceId={workspaceId}
                defaultEventId={eventId}
                lockEvent
                defaultExpenseCurrency={
                  event?.default_expense_currency || undefined
                }
                editingExpense={editingExpense}
                submitLabel="Update Expense"
                onNavigationGuard={setEditExpenseGuard}
                onSuccess={() => {
                  fetchExpenses();
                  fetchRoiSummary();
                  setEditSheetOpen(false);
                  setEditingExpense(null);
                }}
                onCancel={() => {
                  setEditSheetOpen(false);
                  setEditingExpense(null);
                }}
              />
            )}
          </div>
        </SheetContent>
      </Sheet>

      <EventExpenseMetricCards
        allocated_budget={totalBudget}
        amount_used={totalSpent}
        committed={committedTotal}
        currency={displayCurrency}
        expected_leads={expectedLeads}
        expected_demos={expectedDemos}
        has_unconverted={Boolean(roiSummary?.has_unconverted)}
        unconverted_count={roiSummary?.unconverted_count ?? 0}
        allocated_budget_unconverted={Boolean(
          roiSummary?.allocated_budget_unconverted,
        )}
        allocated_budget_original={roiSummary?.allocated_budget_original}
        allocated_budget_currency={roiSummary?.allocated_budget_currency}
      />

      <CurrencyBreakdown
        breakdown={roiSummary?.currency_breakdown ?? []}
        baseCurrency={displayCurrency}
        totalBase={totalSpent}
        forceShow={Boolean(roiSummary?.mixed_currency_warning)}
      />

      <EventTabSection title="All expenses">
        <div className="mb-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative w-full min-w-0 sm:max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
            <input
              type="text"
              placeholder="Search expenses..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full rounded-xl border border-transparent bg-gray-50 py-2.5 pl-10 pr-4 text-sm transition-all placeholder:text-gray-400 focus:border-primary/35 focus:bg-white focus:outline-none focus:ring-4 focus:ring-primary/10"
            />
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-1">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  className="h-9 gap-2 rounded-lg px-3 font-medium text-gray-600 hover:bg-gray-100/80 hover:text-gray-900"
                >
                  <Filter className="h-4 w-4" />
                  Filter
                  {filterStatus !== "all" ? (
                    <span className="ml-1 flex min-h-[1.125rem] min-w-[1.125rem] items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold text-primary-foreground">
                      1
                    </span>
                  ) : null}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52">
                <DropdownMenuLabel className="text-xs text-gray-500">
                  Status
                </DropdownMenuLabel>
                {STATUS_FILTERS.map((opt) => (
                  <DropdownMenuItem
                    key={opt.value}
                    onClick={() => setFilterStatus(opt.value)}
                    className={cn(
                      filterStatus === opt.value && "bg-primary/10 text-primary",
                    )}
                  >
                    {opt.label}
                  </DropdownMenuItem>
                ))}
                {filterStatus !== "all" ? (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      className="justify-center font-semibold text-red-600"
                      onClick={() => setFilterStatus("all")}
                    >
                      Clear filter
                    </DropdownMenuItem>
                  </>
                ) : null}
              </DropdownMenuContent>
            </DropdownMenu>

            <SortDropdown
              variant="ghost"
              ordering={ordering}
              options={EVENT_EXPENSES_SORT_OPTIONS}
              onOrderingChange={setOrdering}
            />
          </div>
        </div>

        {filteredExpenses.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-[#e5e7eb] bg-gray-50/40 py-10 text-center">
            <p className="text-sm font-medium text-gray-900">
              {expenses.length === 0 ? "No expenses yet" : "No matching expenses"}
            </p>
            <p className="mt-1 text-xs text-gray-500">
              {expenses.length === 0
                ? "Track spend against this event budget"
                : "Try adjusting search or filters"}
            </p>
          </div>
        ) : (
          <div className="overflow-hidden rounded-lg border border-[#e5e7eb]">
            <div className="min-w-0 overflow-x-auto [&>div]:rounded-none [&>div]:border-0">
            <Table>
              <TableHeader className="bg-gray-50">
                <TableRow>
                  <TableHead className="min-w-[12rem] whitespace-nowrap font-semibold text-gray-700">
                    Name
                  </TableHead>
                  <TableHead className="min-w-[8rem] whitespace-nowrap font-semibold text-gray-700">
                    Category
                  </TableHead>
                  <TableHead className="min-w-[14rem] max-w-[24rem] font-semibold text-gray-700">
                    Description
                  </TableHead>
                  <TableHead className="min-w-[9rem] whitespace-nowrap font-semibold text-gray-700">
                    Amount
                  </TableHead>
                  <TableHead className="min-w-[7rem] whitespace-nowrap font-semibold text-gray-700">
                    Status
                  </TableHead>
                  <TableHead className="min-w-[9rem] whitespace-nowrap font-semibold text-gray-700">
                    Created by
                  </TableHead>
                  <TableHead className="min-w-[8rem] whitespace-nowrap font-semibold text-gray-700">
                    Created
                  </TableHead>
                  <TableHead className="min-w-[8rem] whitespace-nowrap font-semibold text-gray-700">
                    Updated
                  </TableHead>
                  <TableHead className="min-w-[9rem] whitespace-nowrap font-semibold text-gray-700">
                    Approved by
                  </TableHead>
                  <TableHead className="min-w-[8rem] whitespace-nowrap font-semibold text-gray-700">
                    Approved
                  </TableHead>
                  <TableHead className="w-12 min-w-[3rem] text-right font-semibold text-gray-700">
                    <span className="sr-only">Actions</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredExpenses.map((expense) => (
                  <TableRow
                    key={expense.id}
                    tabIndex={0}
                    className="cursor-pointer transition-colors hover:bg-gray-50/80"
                    onClick={() =>
                      router.push(
                        workspacePath(workspaceId, `/expenses/${expense.id}`),
                      )
                    }
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        router.push(
                          workspacePath(workspaceId, `/expenses/${expense.id}`),
                        );
                      }
                    }}
                  >
                    <TableCell className="whitespace-nowrap py-3 font-medium text-gray-900">
                      {expenseTitle(expense)}
                    </TableCell>
                    <TableCell className="whitespace-nowrap py-3 text-sm text-gray-700">
                      {expense.category_name ? (
                        <span className="inline-flex items-center gap-1.5">
                          <span
                            className="h-2 w-2 shrink-0 rounded-full"
                            style={{
                              backgroundColor:
                                expense.category_color || "#9CA3AF",
                            }}
                          />
                          {expense.category_name}
                        </span>
                      ) : (
                        <span className="text-gray-300">—</span>
                      )}
                    </TableCell>
                    <TableCell className="max-w-[20rem] py-3 text-gray-600">
                      <span className="line-clamp-2 text-sm">
                        {expense.description?.trim() || "—"}
                      </span>
                    </TableCell>
                    <TableCell className="whitespace-nowrap py-3 tabular-nums text-sm font-semibold text-gray-900">
                      <div className="flex flex-col items-start gap-0.5">
                        <span>
                          {formatMoney(
                            expense.amount,
                            expense.currency || workspaceCurrency,
                          )}
                        </span>
                        {expense.effective_amount_base != null &&
                          (expense.currency || workspaceCurrency).toUpperCase() !==
                            displayCurrency.toUpperCase() && (
                            <span className="text-xs font-normal text-muted-foreground">
                              ≈{" "}
                              {formatMoney(
                                expense.effective_amount_base,
                                displayCurrency,
                              )}
                            </span>
                          )}
                        {expense.effective_amount_base == null &&
                          (expense.currency || workspaceCurrency).toUpperCase() !==
                            displayCurrency.toUpperCase() && (
                            <span className="text-xs font-normal text-amber-600">
                              rate needed
                            </span>
                          )}
                      </div>
                    </TableCell>
                    <TableCell className="py-3">
                      <span
                        className={cn(
                          "inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium capitalize",
                          getStatusPillClass(expense.status),
                        )}
                      >
                        {expense.status || "Draft"}
                      </span>
                    </TableCell>
                    <TableCell className="max-w-[10rem] truncate whitespace-nowrap py-3 text-sm text-gray-700">
                      {expense.created_by_name || "—"}
                    </TableCell>
                    <TableCell className="whitespace-nowrap py-3 text-sm text-gray-700">
                      {formatExpenseDateTime(expense.created_at)}
                    </TableCell>
                    <TableCell className="whitespace-nowrap py-3 text-sm text-gray-700">
                      {formatExpenseDateTime(expense.updated_at)}
                    </TableCell>
                    <TableCell className="max-w-[10rem] truncate whitespace-nowrap py-3 text-sm text-gray-700">
                      {expense.approved_by_name || "—"}
                    </TableCell>
                    <TableCell className="whitespace-nowrap py-3 text-sm text-gray-700">
                      {formatExpenseDateTime(expense.approved_at)}
                    </TableCell>
                    <TableCell
                      className="py-3 text-right"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {(permissions?.canEdit || permissions.canView || permissions.canDelete) && (
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <button
                              type="button"
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-gray-500 transition-colors hover:bg-gray-100 hover:text-gray-800"
                              aria-label="Expense actions"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <MoreVertical className="h-4 w-4" />
                            </button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-44">
                            {permissions?.canEdit && (
                              <DropdownMenuItem
                                onClick={() => {
                                  setEditingExpense(expense);
                                  setEditSheetOpen(true);
                                }}
                              >
                                <Edit className="mr-2 h-4 w-4" />
                                Edit
                              </DropdownMenuItem>
                            )}
                            {permissions?.canView && (
                              <DropdownMenuItem
                                onClick={() =>
                                  router.push(
                                    workspacePath(
                                      workspaceId,
                                      `/expenses/${expense.id}`,
                                    ),
                                  )
                                }
                              >
                                <Receipt className="mr-2 h-4 w-4" />
                                View & receipts
                              </DropdownMenuItem>
                            )}
                            {/* <DropdownMenuSeparator /> */}
                            {permissions?.canDelete && (
                              <DropdownMenuItem
                                className="text-red-600 focus:text-red-600"
                                onClick={() => handleDelete(expense.id)}
                              >
                                <Trash2 className="mr-2 h-4 w-4" />
                                Delete
                              </DropdownMenuItem>
                            )}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          <div className="flex flex-col gap-3 border-t border-gray-200 bg-[#F9FAFB] px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="text-sm text-gray-600">
              Showing {filteredExpenses.length} of {expenses.length} expenses
            </div>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" disabled>
                Previous
              </Button>
              <Button variant="outline" size="sm" disabled>
                Next
              </Button>
            </div>
          </div>
        </div>
        )}
      </EventTabSection>
    </div>
  );
}
