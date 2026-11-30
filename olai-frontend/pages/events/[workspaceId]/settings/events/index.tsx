// @ts-nocheck
import { useState } from "react";
import useSWR from "swr";
import { Loader2 } from "lucide-react";
import toast from "react-hot-toast";
import SettingsLayout from "@/components/settings/settings-layout";
import apiClient from "@/lib/apiClient";
import {
  createEvent,
  deleteEvent,
  listEvents,
  updateEvent,
} from "@/lib/eventsService";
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
import { DeleteDialog } from "@/components/ui/delete-dialog";
import { SettingsTableRowActions } from "@/components/settings/settings-table-row-actions";
import { useSettingsListControls } from "@/lib/useSettingsListControls";
import { TableBody, TableHeader, TableRow } from "@/components/ui/table";
import { TooltipProvider } from "@/components/ui/tooltip";
import { InlineLoader } from "@/components/ui/loader";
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

const EMPTY_FORM = {
  name: "",
  description: "",
  start_date: "",
  end_date: "",
};

function dateInputValue(value) {
  if (!value) return "";
  return String(value).slice(0, 10);
}

function formatDate(value) {
  const raw = dateInputValue(value);
  if (!raw) return "—";
  const [year, month, day] = raw.split("-").map(Number);
  if (!year || !month || !day) return "—";
  return new Date(year, month - 1, day).toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export default function SettingsEventsPage() {
  const { data: userData } = useSWR("user-profile", () => apiClient.getMe());
  const workspaceId = userData?.active_workspace?.id;

  const {
    data: events = [],
    error,
    isLoading,
    mutate,
  } = useSWR(workspaceId ? ["settings-events", workspaceId] : null, async () => {
    const data = await listEvents(workspaceId, {
      segment: "all",
      page_size: 500,
    });
    if (Array.isArray(data)) return data;
    return data?.results || [];
  });

  const [isSheetOpen, setIsSheetOpen] = useState(false);
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const [eventToDelete, setEventToDelete] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [editingEvent, setEditingEvent] = useState(null);
  const [formData, setFormData] = useState({ ...EMPTY_FORM });

  const resetForm = () => setFormData({ ...EMPTY_FORM });

  const handleOpenSheet = (event = null) => {
    setEditingEvent(event);
    if (event) {
      setFormData({
        name: event.name || "",
        description: event.description || "",
        start_date: dateInputValue(event.start_date),
        end_date: dateInputValue(event.end_date),
      });
    } else {
      resetForm();
    }
    setIsSheetOpen(true);
  };

  const handleSheetOpenChange = (open) => {
    setIsSheetOpen(open);
    if (!open) {
      setEditingEvent(null);
      resetForm();
    }
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    const name = formData.name.trim();
    if (!name) {
      toast.error("Enter an event name");
      return;
    }
    if (!workspaceId) {
      toast.error("Workspace not found");
      return;
    }
    if (
      formData.start_date &&
      formData.end_date &&
      formData.end_date < formData.start_date
    ) {
      toast.error("End date must be on or after the start date");
      return;
    }

    const payload = {
      name,
      description: formData.description.trim(),
      start_date: formData.start_date || null,
      end_date: formData.end_date || null,
    };

    setIsSubmitting(true);
    try {
      if (editingEvent?.id) {
        await updateEvent(workspaceId, editingEvent.id, payload);
        toast.success("Event updated");
      } else {
        await createEvent(workspaceId, payload);
        toast.success("Event created");
      }
      handleSheetOpenChange(false);
      await mutate();
    } catch (err) {
      toast.error(err?.message || "Could not save the event");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteConfirm = async () => {
    if (!eventToDelete?.id || !workspaceId) return;
    setIsSubmitting(true);
    try {
      await deleteEvent(workspaceId, eventToDelete.id);
      toast.success("Event deleted");
      setIsDeleteDialogOpen(false);
      setEventToDelete(null);
      await mutate();
    } catch (err) {
      toast.error(err?.message || "Could not delete the event");
    } finally {
      setIsSubmitting(false);
    }
  };

  const eventsList = Array.isArray(events) ? events : [];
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
    isSearching,
  } = useSettingsListControls(eventsList, {
    searchAccessor: (event) =>
      [event.name, event.description].filter(Boolean).join(" "),
  });

  const colSpan = 6;
  const sheetTitle = editingEvent ? "Edit event" : "Create event";

  return (
    <SettingsLayout activeSection="/settings/events">
      <TooltipProvider delayDuration={200}>
        <div className="mx-auto max-w-5xl px-8 py-8">
          <SettingsEntityPageHeader
            title="Events"
            subtitle="Create events for this workspace and keep their dates up to date."
            action={
              <SettingsPrimaryButton onClick={() => handleOpenSheet(null)}>
                Create event
              </SettingsPrimaryButton>
            }
          />

          <SettingsEntitySearch
            value={listSearch}
            onChange={setListSearch}
            placeholder="Search events…"
          />

          {error ? (
            <div className="rounded-lg border border-red-200 bg-red-50/50 p-4 text-sm text-red-700">
              Could not load events.
            </div>
          ) : (
            <>
              <SettingsEntityTableShell tableClassName="table-fixed">
                <TableHeader>
                  <TableRow className="border-b border-gray-100 bg-gray-50/80 hover:bg-gray-50/80">
                    <SettingsEntityTableHead className="w-[18%]">
                      Event name
                    </SettingsEntityTableHead>
                    <SettingsEntityTableHead>Description</SettingsEntityTableHead>
                    <SettingsEntityTableHead>Start date</SettingsEntityTableHead>
                    <SettingsEntityTableHead>End date</SettingsEntityTableHead>
                    <SettingsEntityTableHead>Created</SettingsEntityTableHead>
                    <SettingsEntityTableHead className="w-[5.5rem] text-right">
                      <span className="sr-only">Actions</span>
                    </SettingsEntityTableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {isLoading ? (
                    <SettingsEntityLoadingRow
                      colSpan={colSpan}
                      label={
                        <div className="flex items-center justify-center gap-2">
                          <InlineLoader />
                          <span>Loading events…</span>
                        </div>
                      }
                    />
                  ) : null}
                  {!isLoading && eventsList.length === 0 ? (
                    <SettingsEntityEmptyRow colSpan={colSpan}>
                      No events yet. Create your first event to get started.
                    </SettingsEntityEmptyRow>
                  ) : null}
                  {!isLoading &&
                  eventsList.length > 0 &&
                  paginatedItems.length === 0 ? (
                    <SettingsEntityEmptyRow colSpan={colSpan}>
                      {isSearching
                        ? "No events match your search."
                        : "No events on this page."}
                    </SettingsEntityEmptyRow>
                  ) : null}
                  {!isLoading &&
                    paginatedItems.map((event) => (
                      <TableRow
                        key={event.id}
                        className="group border-b border-gray-100 last:border-0 hover:bg-gray-50/60"
                      >
                        <SettingsEntityTableCell className="font-medium text-gray-900">
                          {event.name}
                        </SettingsEntityTableCell>
                        <SettingsEntityTableCell className="max-w-0">
                          <span
                            className="block truncate"
                            title={event.description || undefined}
                          >
                            {event.description || "—"}
                          </span>
                        </SettingsEntityTableCell>
                        <SettingsEntityTableCell className="whitespace-nowrap">
                          {formatDate(event.start_date)}
                        </SettingsEntityTableCell>
                        <SettingsEntityTableCell className="whitespace-nowrap">
                          {formatDate(event.end_date)}
                        </SettingsEntityTableCell>
                        <SettingsEntityTableCell className="whitespace-nowrap tabular-nums">
                          {formatSettingsDateTime(event.created_at)}
                        </SettingsEntityTableCell>
                        <SettingsEntityTableCell className="w-[5.5rem] text-right">
                          <SettingsTableRowActions
                            onEdit={() => handleOpenSheet(event)}
                            onDelete={() => {
                              setEventToDelete(event);
                              setIsDeleteDialogOpen(true);
                            }}
                            editLabel="Edit"
                            deleteLabel="Delete"
                          />
                        </SettingsEntityTableCell>
                      </TableRow>
                    ))}
                </TableBody>
              </SettingsEntityTableShell>

              <SettingsEntityPagination
                show={!isLoading}
                rangeStart={rangeStart}
                rangeEnd={rangeEnd}
                totalCount={totalCount}
                currentPage={currentPage}
                totalPages={totalPages}
                onPageChange={setCurrentPage}
                pageSize={pageSize}
                onPageSizeChange={setPageSize}
                itemLabel="event"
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
                  <FieldLabel htmlFor="settings-event-name">Name</FieldLabel>
                  <Input
                    id="settings-event-name"
                    placeholder="Event name"
                    value={formData.name}
                    onChange={(event) =>
                      setFormData({ ...formData, name: event.target.value })
                    }
                    required
                    className="h-10 rounded-lg border-gray-200"
                  />
                </div>
                <div>
                  <FieldLabel htmlFor="settings-event-description">
                    Description
                  </FieldLabel>
                  <Textarea
                    id="settings-event-description"
                    placeholder="What is this event about?"
                    value={formData.description}
                    onChange={(event) =>
                      setFormData({
                        ...formData,
                        description: event.target.value,
                      })
                    }
                    rows={3}
                    className="resize-none rounded-lg border-gray-200 text-sm"
                  />
                </div>
                <div>
                  <FieldLabel htmlFor="settings-event-start">
                    Start date
                  </FieldLabel>
                  <Input
                    id="settings-event-start"
                    type="date"
                    value={formData.start_date}
                    onChange={(event) =>
                      setFormData({
                        ...formData,
                        start_date: event.target.value,
                      })
                    }
                    className="h-10 rounded-lg border-gray-200"
                  />
                </div>
                <div>
                  <FieldLabel htmlFor="settings-event-end">End date</FieldLabel>
                  <Input
                    id="settings-event-end"
                    type="date"
                    value={formData.end_date}
                    min={formData.start_date || undefined}
                    onChange={(event) =>
                      setFormData({ ...formData, end_date: event.target.value })
                    }
                    className="h-10 rounded-lg border-gray-200"
                  />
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
                  disabled={isSubmitting || !formData.name.trim()}
                  className="h-9 rounded-lg px-4 text-sm"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      Saving…
                    </>
                  ) : editingEvent ? (
                    "Save"
                  ) : (
                    "Create event"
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
            if (!open) setEventToDelete(null);
          }}
          onConfirm={handleDeleteConfirm}
          title="Delete event?"
          description={
            eventToDelete?.name
              ? `"${eventToDelete.name}" will be removed from this workspace. This action cannot be undone.`
              : "This event will be removed from your workspace. This action cannot be undone."
          }
          isLoading={isSubmitting}
        />
      </TooltipProvider>
    </SettingsLayout>
  );
}
