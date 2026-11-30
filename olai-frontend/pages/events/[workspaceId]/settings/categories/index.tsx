// @ts-nocheck
import { useState } from "react";
import useSWR, { mutate } from "swr";
import * as LucideIcons from "lucide-react";
import { Loader2 } from "lucide-react";
import { InlineLoader } from "@/components/ui/loader";
import SettingsLayout from "@/components/settings/settings-layout";
import { apiClient } from "@/lib/apiClient";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
  TableBody,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { TooltipProvider } from "@/components/ui/tooltip";
import {
  FieldLabel,
  formatSettingsDateTime,
  settingsSheetContentClass,
  settingsSheetHeaderClass,
  settingsSheetBodyClass,
  settingsSheetFooterClass,
  SettingsEntityPageHeader,
  SettingsEntitySearch,
  SettingsEntityTableShell,
  SettingsEntityTableHead,
  SettingsEntityTableCell,
  SettingsEntityEmptyRow,
  SettingsEntityLoadingRow,
  SettingsEntityPagination,
  SettingsPrimaryButton,
} from "@/components/settings/settings-entity-ui";
import { cn } from "@/lib/utils";
import { usePermissions } from "@/lib/permissions";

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
];

const ICONS = [
  "FolderTree", "Calendar", "Users", "Briefcase", "GraduationCap", "Music",
  "Camera", "Video", "MapPin", "Globe", "Heart", "Star", "Trophy", "Award",
  "Gift", "ShoppingBag", "Coffee", "Utensils", "Home", "Building", "Plane",
  "Car", "Train", "Ship", "Bike", "Book", "BookOpen", "FileText", "Image",
  "Film", "Mic", "Radio", "Headphones", "Gamepad2", "Palette", "Code",
  "Wrench", "Settings", "Bell", "Mail", "Phone", "MessageCircle", "Share2",
  "Link", "Tag", "Search", "Filter", "Grid", "List", "Layout", "Zap", "Flame",
  "Sun", "Moon", "Cloud", "Target", "Flag", "Shield", "Lock", "Key",
];

export const formatDateTime = formatSettingsDateTime;

const EMPTY_FORM = {
  name: "",
  description: "",
  color: COLORS[0].value,
  icon: "",
};

function renderIcon(iconName) {
  if (!iconName || !LucideIcons[iconName]) return null;
  const IconComponent = LucideIcons[iconName];
  return <IconComponent className="h-4 w-4 text-gray-500" />;
}

export default function CategoriesPage() {
  const { data: userData } = useSWR("user-profile", () => apiClient.getMe());
  const workspaceId = userData?.active_workspace?.id;
  const { canManageEventContent: canManage } = usePermissions(workspaceId);

  const { data: categories, error, isLoading } = useSWR(
    workspaceId ? `/v1/${workspaceId}/categories/` : null,
    (url) => apiClient.fetch(url),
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
        name: category.name,
        description: category.description || "",
        color: category.color || COLORS[0].value,
        icon: category.icon || "",
      });
    } else {
      resetForm();
    }
    setIsSheetOpen(true);
  };

  const handleSheetOpenChange = (open) => {
    setIsSheetOpen(open);
    if (!open) {
      setEditingCategory(null);
      resetForm();
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!workspaceId) {
      toast.error("Workspace not found");
      return;
    }
    setIsSubmitting(true);
    try {
      const payload = editingCategory
        ? formData
        : { ...formData, workspace_id: workspaceId };

      if (editingCategory) {
        await apiClient.fetch(
          `/v1/${workspaceId}/categories/${editingCategory.category_id}/`,
          { method: "PUT", body: JSON.stringify(payload) },
        );
        toast.success("Category updated");
      } else {
        await apiClient.fetch(`/v1/${workspaceId}/categories/`, {
          method: "POST",
          body: JSON.stringify(payload),
        });
        toast.success("Category created");
      }
      handleSheetOpenChange(false);
      mutate(`/v1/${workspaceId}/categories/`);
    } catch (err) {
      toast.error(err.message || "Failed to save category");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteClick = (id) => {
    setCategoryToDelete(id);
    setIsDeleteDialogOpen(true);
  };

  const handleDeleteConfirm = async () => {
    if (!categoryToDelete || !workspaceId) return;
    setIsSubmitting(true);
    try {
      await apiClient.fetch(
        `/v1/${workspaceId}/categories/${categoryToDelete}/`,
        { method: "DELETE" },
      );
      toast.success("Category deleted");
      mutate(`/v1/${workspaceId}/categories/`);
      setIsDeleteDialogOpen(false);
      setCategoryToDelete(null);
    } catch (err) {
      toast.error(err.message || "Failed to delete category");
    } finally {
      setIsSubmitting(false);
    }
  };

  const categoriesList = categories?.results ?? [];
  const {
    search: listSearch,
    setSearch: setListSearch,
    paginatedItems: paginatedCategories,
    totalCount: categoriesTotalCount,
    currentPage: categoriesPage,
    setCurrentPage: setCategoriesPage,
    pageSize: categoriesPageSize,
    setPageSize: setCategoriesPageSize,
    totalPages: categoriesTotalPages,
    rangeStart: categoriesRangeStart,
    rangeEnd: categoriesRangeEnd,
    isSearching: isCategoriesSearching,
  } = useSettingsListControls(categoriesList, {
    searchAccessor: (category) =>
      [category.name, category.description].filter(Boolean).join(" "),
  });

  const colSpan = canManage ? 5 : 4;
  const sheetTitle = editingCategory ? "Edit category" : "Create category";

  return (
    <SettingsLayout activeSection="/settings/categories">
      <TooltipProvider delayDuration={200}>
        <div className="mx-auto max-w-5xl px-8 py-8">
          <SettingsEntityPageHeader
            title="Categories"
            subtitle="Organize events and records by category."
            canManage={canManage}
            action={
              <SettingsPrimaryButton onClick={() => handleOpenSheet(null)}>
                Create category
              </SettingsPrimaryButton>
            }
          />

          <SettingsEntitySearch
            value={listSearch}
            onChange={setListSearch}
            placeholder="Search categories…"
          />

          {error ? (
            <div className="rounded-lg border border-red-200 bg-red-50/50 p-4 text-sm text-red-700">
              Could not load categories.
            </div>
          ) : (
            <>
              <SettingsEntityTableShell>
                <TableHeader>
                  <TableRow className="border-b border-gray-100 bg-gray-50/80 hover:bg-gray-50/80">
                    <SettingsEntityTableHead>Name</SettingsEntityTableHead>
                    <SettingsEntityTableHead>Description</SettingsEntityTableHead>
                    <SettingsEntityTableHead>Created by</SettingsEntityTableHead>
                    <SettingsEntityTableHead>Created</SettingsEntityTableHead>
                    {canManage ? (
                      <SettingsEntityTableHead className="w-[5.5rem] text-right">
                        <span className="sr-only">Actions</span>
                      </SettingsEntityTableHead>
                    ) : null}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {isLoading ? (
                    <SettingsEntityLoadingRow
                      colSpan={colSpan}
                      label={
                        <div className="flex items-center justify-center gap-2">
                          <InlineLoader />
                          <span>Loading categories…</span>
                        </div>
                      }
                    />
                  ) : null}
                  {!isLoading && categoriesList.length === 0 ? (
                    <SettingsEntityEmptyRow colSpan={colSpan}>
                      No categories yet. Create your first category to get started.
                    </SettingsEntityEmptyRow>
                  ) : null}
                  {!isLoading &&
                  categoriesList.length > 0 &&
                  paginatedCategories.length === 0 ? (
                    <SettingsEntityEmptyRow colSpan={colSpan}>
                      {isCategoriesSearching
                        ? "No categories match your search."
                        : "No categories on this page."}
                    </SettingsEntityEmptyRow>
                  ) : null}
                  {!isLoading &&
                    paginatedCategories.map((category) => {
                      const isDefault = category.is_system_default;
                      return (
                        <TableRow
                          key={category.category_id}
                          className="group border-b border-gray-100 last:border-0 hover:bg-gray-50/60"
                        >
                          <SettingsEntityTableCell className="text-sm">
                            <div className="flex items-center gap-2">
                              <span
                                className="h-2.5 w-2.5 shrink-0 rounded-full ring-1 ring-black/5"
                                style={{ backgroundColor: category.color }}
                                aria-hidden
                              />
                              {renderIcon(category.icon)}
                              <span className="font-medium text-gray-900">
                                {category.name}
                              </span>
                              {isDefault ? (
                                <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-gray-600">
                                  Default
                                </span>
                              ) : null}
                            </div>
                          </SettingsEntityTableCell>
                          <SettingsEntityTableCell className="max-w-xs">
                            {category.description || "—"}
                          </SettingsEntityTableCell>
                          <SettingsEntityTableCell>
                            {category.created_by_name || "—"}
                          </SettingsEntityTableCell>
                          <SettingsEntityTableCell className="tabular-nums">
                            {formatSettingsDateTime(category.created_at)}
                          </SettingsEntityTableCell>
                          {canManage ? (
                            <SettingsEntityTableCell className="w-[5.5rem] text-right">
                              <SettingsTableRowActions
                                onEdit={() => {
                                  if (isDefault) {
                                    toast.error("Default categories can't be edited");
                                    return;
                                  }
                                  handleOpenSheet(category);
                                }}
                                onDelete={() => {
                                  if (isDefault) {
                                    toast.error("Default categories can't be deleted");
                                    return;
                                  }
                                  handleDeleteClick(category.category_id);
                                }}
                                editLabel="Edit"
                                deleteLabel="Delete"
                              />
                            </SettingsEntityTableCell>
                          ) : null}
                        </TableRow>
                      );
                    })}
                </TableBody>
              </SettingsEntityTableShell>

              <SettingsEntityPagination
                show={!isLoading}
                rangeStart={categoriesRangeStart}
                rangeEnd={categoriesRangeEnd}
                totalCount={categoriesTotalCount}
                currentPage={categoriesPage}
                totalPages={categoriesTotalPages}
                onPageChange={setCategoriesPage}
                pageSize={categoriesPageSize}
                onPageSizeChange={setCategoriesPageSize}
                itemLabel="category"
              />
            </>
          )}
        </div>

        <Sheet open={isSheetOpen} onOpenChange={handleSheetOpenChange}>
          <SheetContent className={settingsSheetContentClass}>
            <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
              <SheetHeader className={settingsSheetHeaderClass}>
                <SheetTitle className="text-base font-semibold text-gray-900">
                  {sheetTitle}
                </SheetTitle>
              </SheetHeader>
              <div className={settingsSheetBodyClass}>
                <div>
                  <FieldLabel htmlFor="category-name">Name</FieldLabel>
                  <Input
                    id="category-name"
                    placeholder="Category name"
                    value={formData.name}
                    onChange={(e) =>
                      setFormData({ ...formData, name: e.target.value })
                    }
                    required
                    className="h-10 rounded-lg border-gray-200"
                  />
                </div>
                <div>
                  <FieldLabel htmlFor="category-description">Description</FieldLabel>
                  <Textarea
                    id="category-description"
                    placeholder="Optional"
                    value={formData.description}
                    onChange={(e) =>
                      setFormData({ ...formData, description: e.target.value })
                    }
                    rows={2}
                    className="resize-none rounded-lg border-gray-200 text-sm"
                  />
                </div>
                <div>
                  <FieldLabel>Color</FieldLabel>
                  <div className="flex flex-wrap items-center gap-2">
                    {COLORS.map((c) => (
                      <button
                        key={c.value}
                        type="button"
                        aria-label={c.name}
                        className={cn(
                          "h-7 w-7 rounded-full border-2 transition-all",
                          formData.color === c.value
                            ? "border-gray-900 ring-2 ring-gray-200 ring-offset-1"
                            : "border-transparent hover:scale-105",
                        )}
                        style={{ backgroundColor: c.value }}
                        onClick={() =>
                          setFormData({ ...formData, color: c.value })
                        }
                      />
                    ))}
                    <input
                      type="color"
                      value={formData.color}
                      onChange={(e) =>
                        setFormData({ ...formData, color: e.target.value })
                      }
                      className="h-7 w-7 cursor-pointer overflow-hidden rounded-full border border-gray-200 bg-white p-0"
                      aria-label="Pick custom color"
                    />
                  </div>
                </div>
                <div>
                  <FieldLabel>Icon</FieldLabel>
                  <div className="max-h-48 overflow-y-auto rounded-lg border border-gray-200 p-3">
                    <div className="grid grid-cols-8 gap-2">
                      <button
                        type="button"
                        className={cn(
                          "flex h-8 w-8 items-center justify-center rounded-md border transition-all",
                          !formData.icon
                            ? "border-gray-900 bg-gray-50"
                            : "border-transparent hover:bg-gray-50",
                        )}
                        onClick={() => setFormData({ ...formData, icon: "" })}
                        aria-label="No icon"
                      >
                        <span className="text-xs text-gray-400">—</span>
                      </button>
                      {ICONS.map((iconName) => {
                        const IconComponent = LucideIcons[iconName];
                        if (!IconComponent) return null;
                        const isSelected = formData.icon === iconName;
                        return (
                          <button
                            key={iconName}
                            type="button"
                            className={cn(
                              "flex h-8 w-8 items-center justify-center rounded-md border transition-all",
                              isSelected
                                ? "border-gray-900 bg-gray-50"
                                : "border-transparent hover:bg-gray-50",
                            )}
                            onClick={() =>
                              setFormData({ ...formData, icon: iconName })
                            }
                            aria-label={iconName}
                          >
                            <IconComponent className="h-4 w-4 text-gray-600" />
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>
              <SheetFooter className={settingsSheetFooterClass}>
                <Button
                  type="button"
                  variant="outline"
                  className="h-9 rounded-lg px-4 text-sm"
                  disabled={isSubmitting}
                  onClick={() => handleSheetOpenChange(false)}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={isSubmitting}
                  className="h-9 rounded-lg px-4 text-sm"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      Saving…
                    </>
                  ) : editingCategory ? (
                    "Save"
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
          onConfirm={handleDeleteConfirm}
          title="Delete category?"
          description="This category will be removed from your workspace. This action cannot be undone."
          isLoading={isSubmitting}
        />
      </TooltipProvider>
    </SettingsLayout>
  );
}

CategoriesPage.getLayout = function getLayout(page) {
  return page;
};
