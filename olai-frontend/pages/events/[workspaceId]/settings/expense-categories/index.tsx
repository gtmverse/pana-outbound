// @ts-nocheck
import { useState } from "react";
import useSWR from "swr";
import { Loader2, Search, X } from "lucide-react";
import SettingsLayout from "@/components/settings/settings-layout";
import apiClient from "@/lib/apiClient";
import expenseService from "@/lib/expenseService";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Sheet,
  SheetContent,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import toast from "react-hot-toast";
import { DeleteDialog } from "@/components/ui/delete-dialog";
import { SettingsTableRowActions } from "@/components/settings/settings-table-row-actions";
import { useSettingsListControls } from "@/lib/useSettingsListControls";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { TooltipProvider } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { usePermissions } from "@/lib/permissions";
import { SettingsListPagination } from "@/components/settings/settings-list-pagination";

const COLORS = [
  { name: "Red", value: "#EF4444" },
  { name: "Orange", value: "#F97316" },
  { name: "Amber", value: "#F59E0B" },
  { name: "Green", value: "#10B981" },
  { name: "Teal", value: "#14B8A6" },
  { name: "Cyan", value: "#06B6D4" },
  { name: "Blue", value: "#3B82F6" },
  { name: "Indigo", value: "#6366F1" },
  { name: "Violet", value: "#8B5CF6" },
  { name: "Pink", value: "#EC4899" },
  { name: "Gray", value: "#6B7280" },
];

const EMPTY_FORM = {
  name: "",
  description: "",
  color: COLORS[0].value,
};

function FieldLabel({ htmlFor, children }) {
  return (
    <Label
      htmlFor={htmlFor}
      className="mb-1.5 block text-sm font-medium text-gray-900"
    >
      {children}
    </Label>
  );
}

function formatDateTime(dateString) {
  if (!dateString) return "—";
  const date = new Date(dateString);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function ExpenseCategoriesSettingsPage() {
  const { data: userData } = useSWR("user-profile", () => apiClient.getMe());
  const workspaceId = userData?.active_workspace?.id;
  const { canEdit, canCreate, canDelete } = usePermissions(workspaceId);
  const canManage = canCreate("expense") || canEdit("expense");
  const canRemove = canDelete("expense");

  const {
    data: categories = [],
    error,
    isLoading,
    mutate,
  } = useSWR(
    workspaceId ? ["expense-categories-settings", workspaceId] : null,
    () => expenseService.getCategories(workspaceId),
  );

  const [isSheetOpen, setIsSheetOpen] = useState(false);
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const [categoryToDelete, setCategoryToDelete] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [editingCategory, setEditingCategory] = useState(null);
  const [formData, setFormData] = useState({ ...EMPTY_FORM });

  const resetForm = () => setFormData({ ...EMPTY_FORM });

  const handleOpenSheet = (category = null) => {
    setEditingCategory(category);
    if (category) {
      setFormData({
        name: category.name || "",
        description: category.description || "",
        color: category.color || COLORS[0].value,
      });
    } else {
      resetForm();
    }
    setIsSheetOpen(true);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!formData.name?.trim()) {
      toast.error("Enter a category name");
      return;
    }
    if (!workspaceId) return;

    setIsSubmitting(true);
    try {
      const payload = {
        name: formData.name.trim(),
        description: formData.description.trim(),
        color: formData.color,
      };
      if (editingCategory?.id) {
        await expenseService.updateExpenseCategory(
          workspaceId,
          editingCategory.id,
          payload,
        );
        toast.success("Category updated");
      } else {
        await expenseService.createExpenseCategory(workspaceId, payload);
        toast.success("Category created");
      }
      setIsSheetOpen(false);
      resetForm();
      setEditingCategory(null);
      mutate();
    } catch (err) {
      toast.error(err?.message || "Failed to save category");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!categoryToDelete || !workspaceId) return;
    setIsSubmitting(true);
    try {
      await expenseService.deleteExpenseCategory(
        workspaceId,
        categoryToDelete.id,
      );
      toast.success("Category deleted");
      setIsDeleteDialogOpen(false);
      setCategoryToDelete(null);
      mutate();
    } catch (err) {
      toast.error(
        err?.message ||
          "Could not delete category. It may be used by expenses.",
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const categoriesList = Array.isArray(categories) ? categories : [];

  const {
    search: listSearch,
    setSearch: setListSearch,
    paginatedItems,
    totalCount,
    currentPage,
    setCurrentPage,
    pageSize,
    setPageSize,
    totalPages,
    rangeStart,
    rangeEnd,
  } = useSettingsListControls(categoriesList, {
    searchAccessor: (cat) =>
      [cat.name, cat.description].filter(Boolean).join(" "),
  });

  return (
    <SettingsLayout activeSection="/settings/expense-categories">
      <TooltipProvider delayDuration={200}>
        <div className="mx-auto max-w-5xl px-8 py-8">
          <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <h1 className="text-2xl font-semibold tracking-tight text-gray-900">
                Expense categories
              </h1>
              <p className="mt-1 text-sm text-gray-500">
                Predefined and custom categories for budgets and expenses.
              </p>
            </div>
            {canManage ? (
              <Button
                type="button"
                className="h-9 shrink-0 rounded-lg px-4"
                onClick={() => handleOpenSheet(null)}
              >
                Create category
              </Button>
            ) : (
              <span className="shrink-0 rounded-full bg-gray-100 px-3 py-1 text-xs font-medium text-gray-600">
                View only
              </span>
            )}
          </div>

          <div className="relative mb-4 max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
            <Input
              type="search"
              value={listSearch}
              onChange={(e) => setListSearch(e.target.value)}
              placeholder="Search categories…"
              className="h-10 rounded-lg border-gray-200 bg-white pl-9 pr-9"
            />
            {listSearch ? (
              <button
                type="button"
                onClick={() => setListSearch("")}
                className="absolute right-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-gray-400 hover:bg-gray-100 hover:text-gray-700"
                aria-label="Clear search"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </div>

          {error ? (
            <div className="rounded-lg border border-red-200 bg-red-50/50 p-4 text-sm text-red-700">
              Could not load expense categories.
            </div>
          ) : (
            <>
              <div className="overflow-hidden rounded-lg border border-gray-200 bg-white">
                <Table containerClassName="border-0 rounded-none">
                  <TableHeader>
                    <TableRow className="border-b border-gray-100 bg-gray-50/80 hover:bg-gray-50/80">
                      <TableHead className="h-11 px-5 text-xs font-semibold uppercase tracking-wide text-gray-500">
                        Name
                      </TableHead>
                      <TableHead className="h-11 px-5 text-xs font-semibold uppercase tracking-wide text-gray-500">
                        Description
                      </TableHead>
                      <TableHead className="h-11 px-5 text-xs font-semibold uppercase tracking-wide text-gray-500">
                        Type
                      </TableHead>
                      <TableHead className="h-11 px-5 text-xs font-semibold uppercase tracking-wide text-gray-500">
                        Updated
                      </TableHead>
                      {canManage ? (
                        <TableHead className="h-11 w-[5.5rem] px-5 text-right text-xs font-semibold uppercase tracking-wide text-gray-500">
                          Actions
                        </TableHead>
                      ) : null}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {isLoading ? (
                      <TableRow>
                        <TableCell
                          colSpan={canManage ? 5 : 4}
                          className="px-5 py-10 text-center text-sm text-gray-500"
                        >
                          <Loader2 className="mx-auto h-5 w-5 animate-spin text-gray-400" />
                        </TableCell>
                      </TableRow>
                    ) : null}
                    {!isLoading && categoriesList.length === 0 ? (
                      <TableRow>
                        <TableCell
                          colSpan={canManage ? 5 : 4}
                          className="px-5 py-10 text-center text-sm text-gray-500"
                        >
                          No expense categories yet.
                        </TableCell>
                      </TableRow>
                    ) : null}
                    {!isLoading &&
                    categoriesList.length > 0 &&
                    paginatedItems.length === 0 ? (
                      <TableRow>
                        <TableCell
                          colSpan={canManage ? 5 : 4}
                          className="px-5 py-10 text-center text-sm text-gray-500"
                        >
                          No categories match your search.
                        </TableCell>
                      </TableRow>
                    ) : null}
                    {paginatedItems.map((category) => (
                      <TableRow key={category.id} className="border-b border-gray-100">
                        <TableCell className="px-5 py-3">
                          <div className="flex items-center gap-2">
                            <span
                              className="h-2.5 w-2.5 shrink-0 rounded-full"
                              style={{
                                backgroundColor: category.color || "#6B7280",
                              }}
                            />
                            <span className="font-medium text-gray-900">
                              {category.name}
                            </span>
                          </div>
                        </TableCell>
                        <TableCell className="max-w-xs truncate px-5 py-3 text-sm text-gray-600">
                          {category.description || "—"}
                        </TableCell>
                        <TableCell className="px-5 py-3">
                          <span
                            className={cn(
                              "inline-flex rounded-full px-2 py-0.5 text-xs font-medium",
                              category.is_default
                                ? "bg-violet-50 text-violet-700"
                                : "bg-gray-100 text-gray-700",
                            )}
                          >
                            {category.is_default ? "Default" : "Custom"}
                          </span>
                        </TableCell>
                        <TableCell className="px-5 py-3 text-sm text-gray-600">
                          {formatDateTime(category.updated_at)}
                        </TableCell>
                        {canManage ? (
                          <TableCell className="px-5 py-3 text-right">
                            <SettingsTableRowActions
                              onEdit={() => handleOpenSheet(category)}
                              onDelete={
                                canRemove && !category.is_default
                                  ? () => {
                                      setCategoryToDelete(category);
                                      setIsDeleteDialogOpen(true);
                                    }
                                  : undefined
                              }
                            />
                          </TableCell>
                        ) : null}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              <SettingsListPagination
                rangeStart={rangeStart}
                rangeEnd={rangeEnd}
                totalCount={totalCount}
                currentPage={currentPage}
                totalPages={totalPages}
                onPageChange={setCurrentPage}
                pageSize={pageSize}
                onPageSizeChange={setPageSize}
              />
            </>
          )}
        </div>

        <Sheet open={isSheetOpen} onOpenChange={setIsSheetOpen}>
          <SheetContent className="flex w-full flex-col overflow-y-auto sm:max-w-md">
            <SheetHeader>
              <SheetTitle>
                {editingCategory ? "Edit category" : "Create category"}
              </SheetTitle>
            </SheetHeader>
            <form onSubmit={handleSubmit} className="mt-6 flex flex-1 flex-col gap-5">
              <div>
                <FieldLabel htmlFor="expense-cat-name">Name</FieldLabel>
                <Input
                  id="expense-cat-name"
                  value={formData.name}
                  onChange={(e) =>
                    setFormData((p) => ({ ...p, name: e.target.value }))
                  }
                  placeholder="e.g. Travel, Venue"
                  disabled={Boolean(editingCategory?.is_default)}
                />
                {editingCategory?.is_default ? (
                  <p className="mt-1 text-xs text-gray-500">
                    Default category names can’t be renamed.
                  </p>
                ) : null}
              </div>
              <div>
                <FieldLabel htmlFor="expense-cat-desc">Description</FieldLabel>
                <Textarea
                  id="expense-cat-desc"
                  value={formData.description}
                  onChange={(e) =>
                    setFormData((p) => ({ ...p, description: e.target.value }))
                  }
                  placeholder="Optional description"
                  className="min-h-[80px] resize-none"
                />
              </div>
              <div>
                <FieldLabel>Color</FieldLabel>
                <div className="grid grid-cols-6 gap-2">
                  {COLORS.map((c) => (
                    <button
                      key={c.value}
                      type="button"
                      className={cn(
                        "h-8 w-8 rounded-full border-2 transition-all",
                        formData.color === c.value
                          ? "border-foreground ring-2 ring-offset-2"
                          : "border-transparent hover:scale-105",
                      )}
                      style={{ backgroundColor: c.value }}
                      onClick={() =>
                        setFormData((p) => ({ ...p, color: c.value }))
                      }
                      title={c.name}
                    />
                  ))}
                </div>
              </div>
              <SheetFooter className="mt-auto gap-2 sm:justify-end">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setIsSheetOpen(false)}
                >
                  Cancel
                </Button>
                <Button type="submit" disabled={isSubmitting}>
                  {isSubmitting ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Saving…
                    </>
                  ) : editingCategory ? (
                    "Save changes"
                  ) : (
                    "Create category"
                  )}
                </Button>
              </SheetFooter>
            </form>
          </SheetContent>
        </Sheet>

        <DeleteDialog
          open={isDeleteDialogOpen}
          onOpenChange={(open) => {
            setIsDeleteDialogOpen(open);
            if (!open) setCategoryToDelete(null);
          }}
          title="Delete expense category?"
          description={
            categoryToDelete
              ? `Delete “${categoryToDelete.name}”? Expenses using it may block deletion.`
              : undefined
          }
          onConfirm={handleDelete}
          isLoading={isSubmitting}
        />
      </TooltipProvider>
    </SettingsLayout>
  );
}

ExpenseCategoriesSettingsPage.getLayout = function getLayout(page) {
  return page;
};
