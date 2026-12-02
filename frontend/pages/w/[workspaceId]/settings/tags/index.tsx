// @ts-nocheck
import { useState } from "react";
import useSWR, { mutate } from "swr";
import { Loader2, Search, X } from "lucide-react";
import { InlineLoader } from "@/components/ui/loader";
import SettingsLayout from "@/components/settings/settings-layout";
import apiClient from "@/lib/apiClient";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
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
import { SettingsListPagination } from "@/components/settings/settings-list-pagination";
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
import TagColorField, { TAG_COLORS } from "@/components/settings/tag-color-field";

export const COLORS = TAG_COLORS;

const EMPTY_FORM = {
  tag_id: null,
  title: "",
  description: "",
  color: COLORS[0].value,
  team: "",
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

export default function TagsPage() {
  const { data: userData } = useSWR("user-profile", () => apiClient.getMe());
  const workspaceId = userData?.active_workspace?.id;
  const { canManageEventContent: canManageTags } = usePermissions(workspaceId);

  const {
    data: tags,
    error,
    isLoading,
  } = useSWR(workspaceId ? `/v1/${workspaceId}/tags/` : null, (url) =>
    apiClient.fetch(url),
  );

  const { data: teamsRaw } = useSWR(
    workspaceId ? `workspace-teams-${workspaceId}` : null,
    () => apiClient.listTeams(workspaceId),
  );

  const teamsList = Array.isArray(teamsRaw)
    ? teamsRaw
    : teamsRaw?.results || [];

  const [isSheetOpen, setIsSheetOpen] = useState(false);
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const [tagToDelete, setTagToDelete] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [editingTag, setEditingTag] = useState(null);
  const [formData, setFormData] = useState({ ...EMPTY_FORM });

  const resetForm = () => setFormData({ ...EMPTY_FORM });

  const handleOpenSheet = (tag = null) => {
    setEditingTag(tag);
    if (tag) {
      setFormData({
        tag_id: tag.tag_id,
        title: tag.title,
        description: tag.description || "",
        color: tag.color || COLORS[0].value,
        team: tag.team || "",
      });
    } else {
      resetForm();
    }
    setIsSheetOpen(true);
  };

  const handleSheetOpenChange = (open) => {
    setIsSheetOpen(open);
    if (!open) {
      setEditingTag(null);
      resetForm();
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!workspaceId) {
      toast.error("Workspace not found");
      return;
    }

    if (!formData.title.trim()) {
      toast.error("Tag name is required");
      return;
    }

    setIsSubmitting(true);
    try {
      const body = {
        title: formData.title.trim(),
        description: formData.description.trim(),
        color: formData.color,
        ...(formData.team ? { team: formData.team } : { team: null }),
      };

      if (formData.tag_id) {
        await apiClient.fetch(`/v1/${workspaceId}/tags/${formData.tag_id}/`, {
          method: "PATCH",
          body: JSON.stringify(body),
        });
        toast.success("Tag updated");
      } else {
        await apiClient.fetch(`/v1/${workspaceId}/tags/`, {
          method: "POST",
          body: JSON.stringify(body),
        });
        toast.success("Tag created");
      }

      setIsSheetOpen(false);
      setEditingTag(null);
      resetForm();
      mutate(`/v1/${workspaceId}/tags/`);
    } catch (err) {
      toast.error(err.message || "Failed to save tag");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteClick = (id) => {
    setTagToDelete(id);
    setIsDeleteDialogOpen(true);
  };

  const handleDeleteConfirm = async () => {
    if (!tagToDelete || !workspaceId) return;
    setIsSubmitting(true);
    try {
      await apiClient.fetch(`/v1/${workspaceId}/tags/${tagToDelete}/`, {
        method: "DELETE",
      });
      toast.success("Tag deleted");
      mutate(`/v1/${workspaceId}/tags/`);
      setIsDeleteDialogOpen(false);
      setTagToDelete(null);
    } catch (err) {
      toast.error(err.message || "Failed to delete tag");
    } finally {
      setIsSubmitting(false);
    }
  };

  const tagsList = tags?.results ?? [];

  const {
    search: listSearch,
    setSearch: setListSearch,
    paginatedItems: paginatedTags,
    totalCount: tagsTotalCount,
    currentPage: tagsPage,
    setCurrentPage: setTagsPage,
    pageSize: tagsPageSize,
    setPageSize: setTagsPageSize,
    totalPages: tagsTotalPages,
    rangeStart: tagsRangeStart,
    rangeEnd: tagsRangeEnd,
    isSearching: isTagsSearching,
  } = useSettingsListControls(tagsList, {
    searchAccessor: (tag) =>
      [tag.title, tag.description, tag.team_name, tag.created_by_name]
        .filter(Boolean)
        .join(" "),
  });

  const sheetTitle = editingTag ? "Edit tag" : "Create tag";

  return (
    <SettingsLayout activeSection="/settings/tags">
      <TooltipProvider delayDuration={200}>
        <div className="mx-auto max-w-5xl px-8 py-8">
          <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <h1 className="text-2xl font-semibold tracking-tight text-gray-900">
                Tags
              </h1>
              <p className="mt-1 text-sm text-gray-500">
                Manage tags for your workspace.
              </p>
            </div>
            {canManageTags ? (
              <Button
                type="button"
                className="h-9 shrink-0 rounded-lg px-4"
                onClick={() => handleOpenSheet(null)}
              >
                Create tag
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
              placeholder="Search tags…"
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
              Could not load tags.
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
                      Sub-team
                    </TableHead>
                    <TableHead className="h-11 px-5 text-xs font-semibold uppercase tracking-wide text-gray-500">
                      Created by
                    </TableHead>
                    <TableHead className="h-11 px-5 text-xs font-semibold uppercase tracking-wide text-gray-500">
                      Created
                    </TableHead>
                    {canManageTags ? (
                      <TableHead className="h-11 w-[5.5rem] px-5 text-right text-xs font-semibold uppercase tracking-wide text-gray-500">
                        <span className="sr-only">Actions</span>
                      </TableHead>
                    ) : null}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {isLoading && (
                    <TableRow className="hover:bg-transparent">
                      <TableCell
                        colSpan={canManageTags ? 6 : 5}
                        className="h-24 text-center text-sm text-gray-500"
                      >
                        <div className="flex items-center justify-center gap-2">
                          <InlineLoader />
                          <span>Loading tags…</span>
                        </div>
                      </TableCell>
                    </TableRow>
                  )}
                  {!isLoading && tagsList.length === 0 && (
                    <TableRow className="hover:bg-transparent">
                      <TableCell
                        colSpan={canManageTags ? 6 : 5}
                        className="py-12 text-center text-sm text-gray-500"
                      >
                        No tags yet. Create your first tag to get started.
                      </TableCell>
                    </TableRow>
                  )}
                  {!isLoading &&
                    tagsList.length > 0 &&
                    paginatedTags.length === 0 && (
                      <TableRow className="hover:bg-transparent">
                        <TableCell
                          colSpan={canManageTags ? 6 : 5}
                          className="py-12 text-center text-sm text-gray-500"
                        >
                          {isTagsSearching
                            ? "No tags match your search."
                            : "No tags on this page."}
                        </TableCell>
                      </TableRow>
                    )}
                  {!isLoading &&
                    paginatedTags.map((tag) => {
                      const isDefault = tag.is_system_default;
                      return (
                        <TableRow
                          key={tag.tag_id}
                          className="group border-b border-gray-100 last:border-0 hover:bg-gray-50/60"
                        >
                          <TableCell className="px-5 py-3.5 align-middle text-sm">
                            <div className="flex items-center gap-2">
                              <span
                                className="h-2.5 w-2.5 shrink-0 rounded-full ring-1 ring-black/5"
                                style={{ backgroundColor: tag.color }}
                                aria-hidden
                              />
                              <span className="font-medium text-gray-900">
                                {tag.title}
                              </span>
                              {isDefault ? (
                                <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-gray-600">
                                  Default
                                </span>
                              ) : null}
                            </div>
                          </TableCell>
                          <TableCell className="max-w-xs px-5 py-3.5 align-middle text-sm text-gray-600">
                            {tag.description || "—"}
                          </TableCell>
                          <TableCell className="px-5 py-3.5 align-middle text-sm text-gray-600">
                            {tag.team_name || "Workspace-wide"}
                          </TableCell>
                          <TableCell className="px-5 py-3.5 align-middle text-sm text-gray-600">
                            {tag.created_by_name || "—"}
                          </TableCell>
                          <TableCell className="px-5 py-3.5 align-middle text-sm tabular-nums text-gray-600">
                            {formatDateTime(tag.created_at)}
                          </TableCell>
                          {canManageTags ? (
                            <TableCell className="w-[5.5rem] px-5 py-3.5 align-middle text-right">
                              <SettingsTableRowActions
                                onEdit={() => {
                                  if (isDefault) {
                                    toast.error("Default tags can't be edited");
                                    return;
                                  }
                                  handleOpenSheet(tag);
                                }}
                                onDelete={() => {
                                  if (isDefault) {
                                    toast.error("Default tags can't be deleted");
                                    return;
                                  }
                                  handleDeleteClick(tag.tag_id);
                                }}
                                editLabel="Edit"
                                deleteLabel="Delete"
                              />
                            </TableCell>
                          ) : null}
                        </TableRow>
                      );
                    })}
                </TableBody>
              </Table>
              </div>

              {!isLoading && tagsTotalCount > 0 ? (
                <div className="mt-3">
                  <SettingsListPagination
                    rangeStart={tagsRangeStart}
                    rangeEnd={tagsRangeEnd}
                    totalCount={tagsTotalCount}
                    currentPage={tagsPage}
                    totalPages={tagsTotalPages}
                    onPageChange={setTagsPage}
                    pageSize={tagsPageSize}
                    onPageSizeChange={setTagsPageSize}
                    itemLabel="tag"
                  />
                </div>
              ) : null}
            </>
          )}
        </div>

        <Sheet open={isSheetOpen} onOpenChange={handleSheetOpenChange}>
          <SheetContent className="flex w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-md">
            <form
              onSubmit={handleSubmit}
              className="flex min-h-0 flex-1 flex-col"
            >
              <SheetHeader className="border-b border-gray-200 px-6 py-4 text-left">
                <SheetTitle className="text-base font-semibold text-gray-900">
                  {sheetTitle}
                </SheetTitle>
              </SheetHeader>

              <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-5">
                <div>
                  <FieldLabel htmlFor="tag-title">Name</FieldLabel>
                  <Input
                    id="tag-title"
                    placeholder="Tag name"
                    value={formData.title}
                    onChange={(e) =>
                      setFormData({ ...formData, title: e.target.value })
                    }
                    required
                    className="h-10 rounded-lg border-gray-200"
                  />
                </div>

                <div>
                  <FieldLabel htmlFor="tag-description">Description</FieldLabel>
                  <Textarea
                    id="tag-description"
                    placeholder="Optional"
                    value={formData.description}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        description: e.target.value,
                      })
                    }
                    rows={2}
                    className="resize-none rounded-lg border-gray-200 text-sm"
                  />
                </div>

                <div>
                  <FieldLabel htmlFor="tag-team">Sub-team</FieldLabel>
                  <Select
                    value={formData.team || "__none__"}
                    onValueChange={(value) =>
                      setFormData({
                        ...formData,
                        team: value === "__none__" ? "" : value,
                      })
                    }
                  >
                    <SelectTrigger
                      id="tag-team"
                      className="h-10 rounded-lg border-gray-200"
                    >
                      <SelectValue placeholder="Workspace-wide" />
                    </SelectTrigger>
                    <SelectContent className="z-[200]">
                      <SelectItem value="__none__">Workspace-wide</SelectItem>
                      {teamsList.map((t) => (
                        <SelectItem key={t.team_id} value={String(t.team_id)}>
                          {t.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <TagColorField
                  id="tag-color"
                  value={formData.color}
                  onChange={(color) => setFormData({ ...formData, color })}
                  labelClassName="mb-1.5 block text-sm font-medium text-gray-900"
                />
              </div>

              <SheetFooter className="mt-auto flex shrink-0 justify-end gap-2 border-t border-gray-200 bg-gray-50/60 px-6 py-4">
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
                  ) : editingTag ? (
                    "Save"
                  ) : (
                    "Create tag"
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
            if (!open) setTagToDelete(null);
          }}
          onConfirm={handleDeleteConfirm}
          title="Delete tag?"
          description="This tag will be removed from your workspace. This action cannot be undone."
          isLoading={isSubmitting}
        />
      </TooltipProvider>
    </SettingsLayout>
  );
}

TagsPage.getLayout = function getLayout(page) {
  return page;
};
