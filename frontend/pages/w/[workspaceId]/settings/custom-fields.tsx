// @ts-nocheck
import { useState, useEffect, type ReactElement } from "react";
import useSWR, { mutate } from "swr";
import { Loader2, Trash2, Calendar, Users } from "lucide-react";
import { InlineLoader } from "@/components/ui/loader";
import SettingsLayout from "@/components/settings/settings-layout";
import apiClient from "@/lib/apiClient";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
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
import { TableBody, TableHeader, TableRow } from "@/components/ui/table";
import { TooltipProvider } from "@/components/ui/tooltip";
import {
  FieldLabel,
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
  SettingsPillTabs,
} from "@/components/settings/settings-entity-ui";
import { useWorkspaceAdminSettingsAccess } from "@/lib/permissions";

const FIELD_TYPES = [
  { id: "short_text", label: "Short text" },
  { id: "long_text", label: "Long text" },
  { id: "number", label: "Number" },
  { id: "single_select", label: "Single select" },
  { id: "multi_select", label: "Multi select" },
  { id: "checkbox", label: "Checkbox" },
  { id: "date", label: "Date" },
  { id: "url", label: "URL" },
  { id: "email", label: "Email" },
  { id: "phone", label: "Phone" },
  { id: "rating", label: "Rating" },
];

const DEFAULT_FORM = {
  label: "",
  name: "",
  type: "short_text",
  placeholder: "",
  required: false,
  options: [],
};

export default function CustomFieldsPage() {
  const { data: userData } = useSWR("user-profile", () => apiClient.getMe());
  const workspaceId = userData?.active_workspace?.id;
  const { canManage } = useWorkspaceAdminSettingsAccess(userData, workspaceId);

  const [activeCategory, setActiveCategory] = useState("event");
  const [isSheetOpen, setIsSheetOpen] = useState(false);
  const [editingField, setEditingField] = useState(null);
  const [fieldToDelete, setFieldToDelete] = useState(null);
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formData, setFormData] = useState({ ...DEFAULT_FORM });

  const { data: fieldsData, isLoading } = useSWR(
    workspaceId ? `custom-fields-${activeCategory}` : null,
    () =>
      apiClient.get(`/v1/${workspaceId}/custom-fields/`, {
        params: { category: activeCategory },
      }),
  );

  const fields = Array.isArray(fieldsData)
    ? fieldsData
    : fieldsData?.results || [];

  const resetForm = () => setFormData({ ...DEFAULT_FORM });

  const closeSheet = () => {
    setIsSheetOpen(false);
    setEditingField(null);
    resetForm();
  };

  const openCreate = () => {
    setEditingField(null);
    resetForm();
    setIsSheetOpen(true);
  };

  const startEdit = (field) => {
    setEditingField(field);
    setFormData({
      label: String(field.label ?? ""),
      name: String(field.name ?? ""),
      type: String(field.type ?? "short_text"),
      placeholder: String(field.placeholder ?? ""),
      required: Boolean(field.required),
      options: Array.isArray(field.options) ? [...field.options] : [],
    });
    setIsSheetOpen(true);
  };

  const handleCreateOrUpdate = async (e) => {
    e.preventDefault();
    if (!formData.label || !formData.name) {
      toast.error("Label and key are required");
      return;
    }
    setIsSubmitting(true);
    try {
      const payload = {
        ...formData,
        category: activeCategory,
        workspace: workspaceId,
      };
      if (editingField) {
        await apiClient.put(
          `/v1/${workspaceId}/custom-fields/${editingField.id}/`,
          payload,
        );
        toast.success("Field updated");
      } else {
        await apiClient.post(`/v1/${workspaceId}/custom-fields/`, payload);
        toast.success("Field created");
      }
      closeSheet();
      mutate(`custom-fields-${activeCategory}`);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to save field",
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDelete = (field) => {
    setFieldToDelete(field);
    setIsDeleteDialogOpen(true);
  };

  const confirmDelete = async () => {
    if (!fieldToDelete || !workspaceId) return;
    setIsSubmitting(true);
    try {
      await apiClient.delete(
        `/v1/${workspaceId}/custom-fields/${fieldToDelete.id}/`,
      );
      toast.success("Field deleted");
      mutate(`custom-fields-${activeCategory}`);
      setIsDeleteDialogOpen(false);
      setFieldToDelete(null);
    } catch {
      toast.error("Failed to delete field");
    } finally {
      setIsSubmitting(false);
    }
  };

  const addOption = () =>
    setFormData((prev) => ({ ...prev, options: [...prev.options, ""] }));
  const updateOption = (index, value) => {
    const newOptions = [...formData.options];
    newOptions[index] = value;
    setFormData((prev) => ({ ...prev, options: newOptions }));
  };
  const removeOption = (index) =>
    setFormData((prev) => ({
      ...prev,
      options: prev.options.filter((_, i) => i !== index),
    }));

  const {
    search: listSearch,
    setSearch: setListSearch,
    paginatedItems: paginatedFields,
    totalCount: fieldsTotalCount,
    currentPage: fieldsPage,
    setCurrentPage: setFieldsPage,
    pageSize: fieldsPageSize,
    setPageSize: setFieldsPageSize,
    totalPages: fieldsTotalPages,
    rangeStart: fieldsRangeStart,
    rangeEnd: fieldsRangeEnd,
    isSearching: isFieldsSearching,
  } = useSettingsListControls(fields, {
    searchAccessor: (field) =>
      [field.label, field.name, field.type].filter(Boolean).join(" "),
  });

  useEffect(() => {
    setListSearch("");
    setFieldsPage(1);
  }, [activeCategory, setListSearch, setFieldsPage]);

  const colSpan = canManage ? 5 : 4;
  const sheetTitle = editingField
    ? "Edit field"
    : `Create ${activeCategory} field`;

  return (
    <SettingsLayout activeSection="/settings/custom-fields">
      <TooltipProvider delayDuration={200}>
        <div className="mx-auto max-w-5xl px-8 py-8">
          <SettingsEntityPageHeader
            title="Custom fields"
            subtitle="Add custom data fields to events and leads."
            canManage={canManage}
            action={
              <SettingsPrimaryButton onClick={openCreate}>
                Create field
              </SettingsPrimaryButton>
            }
          />

          <SettingsPillTabs
            tabs={[
              { id: "event", label: "Events", icon: Calendar },
              { id: "lead", label: "Leads", icon: Users },
            ]}
            activeId={activeCategory}
            onChange={setActiveCategory}
            ariaLabel="Custom field categories"
            showDividerAfterFirst={false}
          />

          <SettingsEntitySearch
            value={listSearch}
            onChange={setListSearch}
            placeholder={`Search ${activeCategory} fields…`}
          />

          <SettingsEntityTableShell>
            <TableHeader>
              <TableRow className="border-b border-gray-100 bg-gray-50/80 hover:bg-gray-50/80">
                <SettingsEntityTableHead>Field name</SettingsEntityTableHead>
                <SettingsEntityTableHead>Key</SettingsEntityTableHead>
                <SettingsEntityTableHead>Type</SettingsEntityTableHead>
                <SettingsEntityTableHead>Required</SettingsEntityTableHead>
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
                      <span>Loading fields…</span>
                    </div>
                  }
                />
              ) : null}
              {!isLoading && fields.length === 0 ? (
                <SettingsEntityEmptyRow colSpan={colSpan}>
                  No custom fields yet. Create your first field to get started.
                </SettingsEntityEmptyRow>
              ) : null}
              {!isLoading &&
              fields.length > 0 &&
              paginatedFields.length === 0 ? (
                <SettingsEntityEmptyRow colSpan={colSpan}>
                  {isFieldsSearching
                    ? "No fields match your search."
                    : "No fields on this page."}
                </SettingsEntityEmptyRow>
              ) : null}
              {!isLoading &&
                paginatedFields.map((field) => {
                  const typeInfo =
                    FIELD_TYPES.find((t) => t.id === field.type) ||
                    FIELD_TYPES[0];
                  return (
                    <TableRow
                      key={String(field.id)}
                      className="group border-b border-gray-100 last:border-0 hover:bg-gray-50/60"
                    >
                      <SettingsEntityTableCell>
                        <span className="font-medium text-gray-900">
                          {String(field.label)}
                        </span>
                      </SettingsEntityTableCell>
                      <SettingsEntityTableCell>
                        <code className="rounded bg-gray-100 px-1.5 py-0.5 font-mono text-xs text-gray-700">
                          {String(field.name)}
                        </code>
                      </SettingsEntityTableCell>
                      <SettingsEntityTableCell>
                        {typeInfo.label}
                      </SettingsEntityTableCell>
                      <SettingsEntityTableCell>
                        {field.required ? (
                          <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-gray-600">
                            Required
                          </span>
                        ) : (
                          "—"
                        )}
                      </SettingsEntityTableCell>
                      {canManage ? (
                        <SettingsEntityTableCell className="w-[5.5rem] text-right">
                          <SettingsTableRowActions
                            onEdit={() => startEdit(field)}
                            onDelete={() => handleDelete(field)}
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
            rangeStart={fieldsRangeStart}
            rangeEnd={fieldsRangeEnd}
            totalCount={fieldsTotalCount}
            currentPage={fieldsPage}
            totalPages={fieldsTotalPages}
            onPageChange={setFieldsPage}
            pageSize={fieldsPageSize}
            onPageSizeChange={setFieldsPageSize}
            itemLabel="field"
          />
        </div>

        <Sheet
          open={isSheetOpen}
          onOpenChange={(open) => {
            if (!open) closeSheet();
          }}
        >
          <SheetContent className={settingsSheetContentClass}>
            <form
              onSubmit={handleCreateOrUpdate}
              className="flex min-h-0 flex-1 flex-col"
            >
              <SheetHeader className={settingsSheetHeaderClass}>
                <SheetTitle className="text-base font-semibold text-gray-900">
                  {sheetTitle}
                </SheetTitle>
              </SheetHeader>
              <div className={settingsSheetBodyClass}>
                <div>
                  <FieldLabel htmlFor="cf-label">Label</FieldLabel>
                  <Input
                    id="cf-label"
                    value={formData.label}
                    onChange={(e) => {
                      const label = e.target.value;
                      const name = label
                        .toLowerCase()
                        .replace(/[^a-z0-9]/g, "_");
                      setFormData((prev) => ({
                        ...prev,
                        label,
                        name: editingField ? prev.name : name,
                      }));
                    }}
                    placeholder="Field label"
                    className="h-10 rounded-lg border-gray-200"
                    required
                  />
                </div>
                <div>
                  <FieldLabel htmlFor="cf-name">Key</FieldLabel>
                  <Input
                    id="cf-name"
                    value={formData.name}
                    disabled={editingField != null}
                    onChange={(e) =>
                      setFormData((prev) => ({ ...prev, name: e.target.value }))
                    }
                    className="h-10 rounded-lg border-gray-200 font-mono text-sm disabled:bg-gray-50"
                    required
                  />
                </div>
                <div>
                  <FieldLabel htmlFor="cf-type">Type</FieldLabel>
                  <Select
                    value={formData.type}
                    onValueChange={(v) =>
                      setFormData((prev) => ({ ...prev, type: v }))
                    }
                  >
                    <SelectTrigger
                      id="cf-type"
                      className="h-10 rounded-lg border-gray-200"
                    >
                      <SelectValue placeholder="Select type" />
                    </SelectTrigger>
                    <SelectContent className="z-[200]">
                      {FIELD_TYPES.map((type) => (
                        <SelectItem key={type.id} value={type.id}>
                          {type.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <FieldLabel htmlFor="cf-placeholder">Placeholder</FieldLabel>
                  <Input
                    id="cf-placeholder"
                    value={formData.placeholder}
                    onChange={(e) =>
                      setFormData((prev) => ({
                        ...prev,
                        placeholder: e.target.value,
                      }))
                    }
                    placeholder="Optional"
                    className="h-10 rounded-lg border-gray-200"
                  />
                </div>
                {(formData.type === "single_select" ||
                  formData.type === "multi_select") && (
                  <div className="space-y-2 rounded-lg border border-gray-200 p-3">
                    <FieldLabel>Options</FieldLabel>
                    {formData.options.map((option, idx) => (
                      <div key={idx} className="flex gap-2">
                        <Input
                          value={option}
                          onChange={(e) => updateOption(idx, e.target.value)}
                          className="h-9 rounded-lg border-gray-200"
                        />
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          onClick={() => removeOption(idx)}
                          className="shrink-0 text-gray-500 hover:bg-red-50 hover:text-red-600"
                          aria-label="Remove option"
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    ))}
                    <button
                      type="button"
                      onClick={addOption}
                      className="text-sm font-medium text-gray-700 hover:text-gray-900"
                    >
                      + Add option
                    </button>
                  </div>
                )}
                <div className="flex items-center gap-2">
                  <Checkbox
                    id="cf-required"
                    checked={formData.required}
                    onCheckedChange={(checked) =>
                      setFormData((prev) => ({
                        ...prev,
                        required: Boolean(checked),
                      }))
                    }
                  />
                  <FieldLabel htmlFor="cf-required">Required field</FieldLabel>
                </div>
              </div>
              <SheetFooter className={settingsSheetFooterClass}>
                <Button
                  type="button"
                  variant="outline"
                  className="h-9 rounded-lg px-4 text-sm"
                  disabled={isSubmitting}
                  onClick={closeSheet}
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
                  ) : editingField ? (
                    "Save"
                  ) : (
                    "Create field"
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
            if (!open) setFieldToDelete(null);
          }}
          onConfirm={confirmDelete}
          isLoading={isSubmitting}
          title="Delete field?"
          description="This field will be hidden from forms. Existing data will be preserved."
        />
      </TooltipProvider>
    </SettingsLayout>
  );
}

CustomFieldsPage.getLayout = function getLayout(page: ReactElement) {
  return page;
};
