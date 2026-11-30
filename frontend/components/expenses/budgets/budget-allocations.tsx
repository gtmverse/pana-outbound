// @ts-nocheck
import { useState, useEffect, useMemo } from "react";
import { Plus, Trash2, Loader2, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import ExpenseCategoryForm from "@/components/expenses/ExpenseCategoryForm";
import expenseService from "@/lib/expenseService";
import { formatMoney } from "@/lib/formatMoney";
import { BUDGET_DETAIL_SECTION } from "@/lib/budget-detail-ui";
import toast from "react-hot-toast";
import useSWR from "swr";

type AllocationRow = { categoryId: string; amount: string };

function allocationsToRows(
  allocations: Record<string, number> | null | undefined,
  variance?: Array<{ category_id?: string | null; allocated?: number }>,
): AllocationRow[] {
  const entries = Object.entries(allocations || {});
  if (entries.length) {
    return entries.map(([categoryId, amount]) => ({
      categoryId,
      amount: String(amount ?? ""),
    }));
  }
  if (variance?.length) {
    const withAlloc = variance.filter(
      (row) => row.category_id && Number(row.allocated) > 0,
    );
    if (withAlloc.length) {
      return withAlloc.map((row) => ({
        categoryId: String(row.category_id),
        amount: String(row.allocated ?? ""),
      }));
    }
  }
  return [{ categoryId: "", amount: "" }];
}

function rowsToAllocations(rows: AllocationRow[]): Record<string, number> {
  const result: Record<string, number> = {};
  rows.forEach((row) => {
    const categoryId = (row.categoryId || "").trim();
    if (!categoryId) return;
    result[categoryId] = Number(row.amount) || 0;
  });
  return result;
}

export default function BudgetAllocations({
  budget,
  workspaceId,
  canEdit = false,
  onBudgetUpdate,
}: {
  budget: any;
  workspaceId: string;
  canEdit?: boolean;
  onBudgetUpdate?: (budget: any) => void;
}) {
  const cur = budget.currency || "USD";
  const total = Number(budget.total_budget) || 0;
  const [rows, setRows] = useState<AllocationRow[]>(() =>
    allocationsToRows(budget.category_allocations, budget.category_variance),
  );
  const [saving, setSaving] = useState(false);
  const [categorySheetOpen, setCategorySheetOpen] = useState(false);
  const [rowForNewCategory, setRowForNewCategory] = useState<number | null>(
    null,
  );

  const { data: categories = [], mutate: mutateCategories } = useSWR(
    workspaceId ? ["expense-categories", workspaceId] : null,
    () => expenseService.getCategories(workspaceId, { is_active: true }),
  );

  const categoryById = useMemo(() => {
    const map = new Map();
    (categories || []).forEach((cat) => map.set(String(cat.id), cat));
    return map;
  }, [categories]);

  const spentByCategoryId = useMemo(() => {
    const map = new Map();
    (budget.category_variance || []).forEach((row) => {
      if (row?.category_id) {
        map.set(String(row.category_id), Number(row.spent) || 0);
      }
    });
    return map;
  }, [budget.category_variance]);

  useEffect(() => {
    setRows(
      allocationsToRows(budget.category_allocations, budget.category_variance),
    );
  }, [budget.id, budget.category_allocations, budget.category_variance]);

  const allocatedTotal = useMemo(
    () => rows.reduce((acc, row) => acc + (Number(row.amount) || 0), 0),
    [rows],
  );
  const overAllocated = allocatedTotal > total;

  const usedCategoryIds = useMemo(
    () => new Set(rows.map((row) => row.categoryId).filter(Boolean)),
    [rows],
  );

  const handleSave = async () => {
    const missing = rows.some((row) => row.amount && !row.categoryId);
    if (missing) {
      toast.error("Select a category for each allocation row");
      return;
    }
    try {
      setSaving(true);
      const updated = await expenseService.updateBudget(workspaceId, budget.id, {
        category_allocations: rowsToAllocations(rows),
      });
      onBudgetUpdate?.(updated);
      toast.success("Allocations saved");
    } catch (err: any) {
      toast.error(err?.message || "Failed to save allocations");
    } finally {
      setSaving(false);
    }
  };

  const updateRow = (
    index: number,
    field: "categoryId" | "amount",
    value: string,
  ) => {
    setRows((prev) => {
      const next = [...prev];
      next[index] = { ...next[index], [field]: value };
      return next;
    });
  };

  const addRow = () => setRows((prev) => [...prev, { categoryId: "", amount: "" }]);

  const removeRow = (index: number) => {
    setRows((prev) => {
      const next = prev.filter((_, i) => i !== index);
      return next.length ? next : [{ categoryId: "", amount: "" }];
    });
  };

  const openCreateCategory = (index: number) => {
    setRowForNewCategory(index);
    setCategorySheetOpen(true);
  };

  return (
    <div className="mx-auto max-w-3xl">
      <div className={BUDGET_DETAIL_SECTION}>
        <div className="flex items-center justify-between border-b border-[#e5e7eb] px-4 py-3">
          <div>
            <h3 className="text-sm font-semibold text-gray-900">
              Category allocations
            </h3>
            <p className="mt-0.5 text-xs text-gray-500">
              Divide the total budget across expense categories
            </p>
          </div>
          {canEdit ? (
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-8 gap-1.5 text-xs text-primary hover:bg-primary/10"
                onClick={() => openCreateCategory(rows.length ? rows.length - 1 : 0)}
              >
                <Plus className="h-3.5 w-3.5" /> New category
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 gap-1.5 border-[#e5e7eb] text-xs"
                onClick={addRow}
              >
                <Plus className="h-3.5 w-3.5" /> Add
              </Button>
            </div>
          ) : null}
        </div>

        <div className="divide-y divide-[#e5e7eb]">
          {rows.map((row, index) => {
            const spent = spentByCategoryId.get(row.categoryId) || 0;
            const allocated = Number(row.amount) || 0;
            const cat = categoryById.get(row.categoryId);
            const categoryLabel =
              cat?.name ||
              (budget.category_variance || []).find(
                (item) => String(item.category_id) === String(row.categoryId),
              )?.category_name ||
              "";
            const categoryColor = cat?.color || "#6B7280";
            return (
              <div
                key={index}
                className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center"
              >
                {canEdit ? (
                  <>
                    <div className="flex">
                      <Select
                        value={row.categoryId || undefined}
                        onValueChange={(value) =>
                          updateRow(index, "categoryId", value)
                        }
                      >
                        <SelectTrigger className="h-9 w-full justify-start gap-2 border-[#e5e7eb] text-sm [&>svg]:ml-auto">
                          {row.categoryId ? (
                            <span
                              className="h-2 w-2 shrink-0 rounded-full"
                              style={{ backgroundColor: categoryColor }}
                              aria-hidden
                            />
                          ) : null}
                          <span
                            className={
                              categoryLabel
                                ? "min-w-32 max-w-32 truncate text-left"
                                : "min-w-32 max-w-32 truncate text-left text-muted-foreground"
                            }
                          >
                            {categoryLabel || "Select category"}
                          </span>
                          {/* <SelectValue className="sr-only" /> */}
                        </SelectTrigger>
                        <SelectContent>
                          {(categories || []).map((category) => {
                            const id = String(category.id);
                            const taken =
                              usedCategoryIds.has(id) && id !== row.categoryId;
                            return (
                              <SelectItem
                                key={id}
                                value={id}
                                disabled={taken}
                              >
                                {category.name}
                              </SelectItem>
                            );
                          })}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="relative w-full shrink-0 sm:w-32">
                      <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-gray-400">
                        {cur}
                      </span>
                      <Input
                        type="number"
                        min="0"
                        step="0.01"
                        value={row.amount}
                        onChange={(e) =>
                          updateRow(index, "amount", e.target.value)
                        }
                        className="h-9 border-[#e5e7eb] pl-10 text-sm tabular-nums"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => removeRow(index)}
                      className="rounded p-1.5 text-gray-400 hover:bg-red-50 hover:text-red-500"
                      aria-label="Remove category"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </>
                ) : (
                  <>
                    <span className="flex flex-1 items-center gap-2 text-sm text-gray-900">
                      <span
                        className="inline-block h-2 w-2 rounded-full"
                        style={{ backgroundColor: categoryColor }}
                      />
                      {categoryLabel || "—"}
                    </span>
                    <span className="text-sm font-medium tabular-nums text-gray-900">
                      {formatMoney(allocated, cur)}
                    </span>
                  </>
                )}
                {row.categoryId ? (
                  <p className="w-full text-xs text-gray-500 sm:basis-full">
                    Spent {formatMoney(spent, cur)}
                    {allocated > 0
                      ? ` · Remaining ${formatMoney(allocated - spent, cur)}`
                      : null}
                  </p>
                ) : null}
              </div>
            );
          })}
        </div>

        <div className="border-t border-[#e5e7eb] bg-gray-50/50 px-4 py-3">
          <div className="flex items-center justify-between text-sm">
            <span className="font-medium text-gray-700">Allocated total</span>
            <span
              className={
                overAllocated
                  ? "font-semibold text-red-600"
                  : "font-semibold text-gray-900"
              }
            >
              {formatMoney(allocatedTotal, cur)}
              <span className="ml-2 text-xs font-normal text-gray-500">
                / {formatMoney(total, cur)}
              </span>
            </span>
          </div>
          {overAllocated ? (
            <p className="mt-2 text-xs text-red-600">
              Allocations exceed total budget by{" "}
              {formatMoney(allocatedTotal - total, cur)}
            </p>
          ) : null}
        </div>

        {canEdit ? (
          <div className="flex justify-end border-t border-[#e5e7eb] px-4 py-3">
            <Button
              type="button"
              size="sm"
              className="h-8 gap-1.5 text-xs"
              disabled={saving}
              onClick={handleSave}
            >
              {saving ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" /> Saving…
                </>
              ) : (
                <>
                  <Save className="h-3.5 w-3.5" /> Save allocations
                </>
              )}
            </Button>
          </div>
        ) : null}
      </div>

      <ExpenseCategoryForm
        open={categorySheetOpen}
        onOpenChange={setCategorySheetOpen}
        workspaceId={workspaceId}
        onSuccess={async (created) => {
          await mutateCategories();
          if (created?.id != null && rowForNewCategory != null) {
            updateRow(rowForNewCategory, "categoryId", String(created.id));
          }
          setRowForNewCategory(null);
        }}
      />
    </div>
  );
}
