// @ts-nocheck
import { useMemo, useState } from "react";
import { useRouter } from "next/router";
import Link from "next/link";
import useSWR from "swr";
import {
  HiOutlineCalendarDays,
  HiOutlineMapPin,
  HiOutlinePhoto,
} from "react-icons/hi2";
import { Pencil, Trash2 } from "lucide-react";
import { SortableTableHead } from "@/components/ui/sortable-table-head";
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
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { buttonVariants } from "@/components/ui/button";
import { formatDateTime, getParticipationBadge, getStatusBadge } from "@/lib/eventUtils";
import { workspacePath } from "@/lib/workspacePath";
import apiClient from "@/lib/apiClient";
import { formatMoneyCompact } from "@/lib/formatMoney";
import EventOrganizerAvatars from "@/components/events/event-organizer-avatars";
import { cn } from "@/lib/utils";
import toast from "react-hot-toast";

function formatOptionalNumber(n) {
  const num = Number(n ?? 0);
  return Number.isFinite(num) ? num : 0;
}

function locationLabel(event) {
  return event.city || event.venue_name
    ? event.city
      ? `${event.city}${event.state ? `, ${event.state}` : ""}`
      : event.venue_name
    : null;
}

function stickyActionsCellClass() {
  return "sticky right-0 z-30 bg-white group-hover:bg-gray-50";
}

const DATE_COLUMN_CLASS =
  "w-[200px] min-w-[200px] max-w-[200px] shrink-0 whitespace-nowrap";
const EVENT_COLUMN_CLASS = "min-w-[220px] max-w-[320px] w-[320px]";
const STATUS_COLUMN_CLASS = "w-[120px] min-w-[120px] shrink-0";
const TEXT_COLUMN_CLASS = "min-w-[120px] max-w-[140px]";
const LOCATION_COLUMN_CLASS = "min-w-[140px] max-w-[180px]";
const ORGANIZERS_COLUMN_CLASS = "min-w-[140px] max-w-[160px]";
const NUMERIC_COLUMN_CLASS = "w-[88px] min-w-[88px] shrink-0 whitespace-nowrap";
const CREATED_BY_COLUMN_CLASS = "min-w-[130px] max-w-[150px]";

function formatDateTimeLine(parts) {
  if (!parts?.date || parts.date === "TBA") return "TBA";
  if (!parts.time || parts.time === "TBA") return parts.date;
  return `${parts.date} · ${parts.time}`;
}

export default function EventsTableView({
  events,
  workspaceId: workspaceIdProp,
  permissions,
  onDeleteSuccess,
  sortField,
  sortDirection,
  onSort,
}: {
  events: any[];
  workspaceId?: string | null;
  permissions?: { canView: boolean; canEdit: boolean; canDelete: boolean };
  onDeleteSuccess?: () => void;
  sortField: string;
  sortDirection: "asc" | "desc";
  onSort: (field: string) => void;
}) {
  const router = useRouter();
  const { data: userData } = useSWR("user-profile", () => apiClient.getMe());
  const workspaceCurrency = userData?.active_workspace?.currency || "USD";

  const [deleteTarget, setDeleteTarget] = useState<null | { id: string | number; name: string }>(null);
  const [deleting, setDeleting] = useState(false);

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const resolvedWorkspaceId = workspaceIdProp ?? userData?.active_workspace?.id;
      if (!resolvedWorkspaceId) {
        toast.error("Workspace not found");
        return;
      }
      await apiClient.delete(`/v1/${resolvedWorkspaceId}/events/${deleteTarget.id}/`);
      toast.success("Event deleted successfully");
      setDeleteTarget(null);
      onDeleteSuccess?.();
    } catch (error) {
      console.error("Failed to delete event", error);
      toast.error("Failed to delete event");
    } finally {
      setDeleting(false);
    }
  };

  const canNavigate = Boolean(permissions?.canView && workspaceIdProp);
  const showRowActions = Boolean(permissions?.canEdit || permissions?.canDelete);

  const renderStatusCell = (event) => {
    const statusBadge = getStatusBadge(event.status);
    const participationBadge = getParticipationBadge(event.custom_fields_data);
    return (
      <div className="flex flex-col items-start gap-1">
        <span
          className={cn(
            "inline-flex shrink-0 items-center rounded-md border px-1.5 py-0.5 text-[10px] font-medium",
            statusBadge.bg,
            statusBadge.text,
          )}
        >
          {statusBadge.label}
        </span>
        <span
          className={cn(
            "inline-flex shrink-0 items-center rounded-md border px-1.5 py-0.5 text-[10px] font-medium",
            participationBadge.bg,
            participationBadge.text,
          )}
        >
          {participationBadge.label}
        </span>
      </div>
    );
  };

  const handleRowClick = (eventId) => {
    if (!canNavigate) return;
    router.push(workspacePath(workspaceIdProp, `/${eventId}`));
  };

  const visibleEvents = useMemo(() => events ?? [], [events]);

  return (
    <TooltipProvider delayDuration={300}>
      <Table className="min-w-[1680px] table-fixed">
        <TableHeader>
          <TableRow>
            <TableHead className={EVENT_COLUMN_CLASS}>
              <SortableTableHead
                label="Event"
                field="name"
                sortField={sortField}
                sortDirection={sortDirection}
                onSort={onSort}
              />
            </TableHead>
            <TableHead className={STATUS_COLUMN_CLASS}>Status</TableHead>
            <TableHead className={DATE_COLUMN_CLASS}>
              <SortableTableHead
                label="Start"
                field="start_date"
                sortField={sortField}
                sortDirection={sortDirection}
                onSort={onSort}
              />
            </TableHead>
            <TableHead className={DATE_COLUMN_CLASS}>
              <SortableTableHead
                label="Created"
                field="created_at"
                sortField={sortField}
                sortDirection={sortDirection}
                onSort={onSort}
              />
            </TableHead>
            <TableHead className={LOCATION_COLUMN_CLASS}>Location</TableHead>
            <TableHead className={TEXT_COLUMN_CLASS}>Type</TableHead>
            <TableHead className={TEXT_COLUMN_CLASS}>Category</TableHead>
            <TableHead className={TEXT_COLUMN_CLASS}>Team</TableHead>
            <TableHead className={ORGANIZERS_COLUMN_CLASS}>Organizers</TableHead>
            <TableHead className={NUMERIC_COLUMN_CLASS}>
              <SortableTableHead
                label="Leads"
                field="actual_leads"
                sortField={sortField}
                sortDirection={sortDirection}
                onSort={onSort}
              />
            </TableHead>
            <TableHead className={NUMERIC_COLUMN_CLASS}>
              <SortableTableHead
                label="Allocated"
                field="effective_allocated_budget"
                sortField={sortField}
                sortDirection={sortDirection}
                onSort={onSort}
              />
            </TableHead>
            <TableHead className={NUMERIC_COLUMN_CLASS}>ROI</TableHead>
            <TableHead className={CREATED_BY_COLUMN_CLASS}>Created by</TableHead>
            {showRowActions ? (
              <TableHead className={cn("sticky right-0 z-30 w-[5.5rem] bg-gray-50 px-2 text-right")}>
                <span className="sr-only">Actions</span>
              </TableHead>
            ) : null}
          </TableRow>
        </TableHeader>
        <TableBody>
          {visibleEvents.map((event) => {
            const start = formatDateTime(event.start_date);
            const created = formatDateTime(event.created_at);
            const statusCell = renderStatusCell(event);
            const loc = locationLabel(event);
            const allocatedBudget = event.effective_allocated_budget ?? event.allocated_budget ?? 0;
            const displayCurrency = event.budget_base_currency || workspaceCurrency;
            const roi = formatOptionalNumber(event.roi);

            return (
              <TableRow
                key={event.id}
                onClick={() => handleRowClick(event.id)}
                className={cn(
                  "group transition-colors",
                  canNavigate ? "cursor-pointer hover:bg-gray-50" : "cursor-default",
                )}
              >
                <TableCell className={EVENT_COLUMN_CLASS}>
                  <div className="flex items-center gap-3">
                    <div className="relative h-10 w-10 shrink-0 overflow-hidden rounded-md bg-gray-100">
                      {event.cover_image ? (
                        <img src={event.cover_image} alt="" className="h-full w-full object-cover" />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-gray-50 to-gray-100">
                          <HiOutlinePhoto className="h-5 w-5 text-gray-300" aria-hidden />
                        </div>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <div className="truncate text-sm font-semibold text-gray-900">
                            {event.name}
                          </div>
                        </TooltipTrigger>
                        <TooltipContent side="top" className="max-w-sm">
                          {event.name}
                        </TooltipContent>
                      </Tooltip>
                      <div className="mt-0.5 flex items-center gap-1 text-xs text-gray-500">
                        <HiOutlineCalendarDays className="h-3.5 w-3.5 shrink-0 text-gray-400" />
                        <span className="truncate">{start.date}</span>
                      </div>
                    </div>
                  </div>
                </TableCell>
                <TableCell className={STATUS_COLUMN_CLASS}>{statusCell}</TableCell>
                <TableCell className={DATE_COLUMN_CLASS}>
                  <span className="text-sm text-gray-900">
                    {formatDateTimeLine(start)}
                  </span>
                </TableCell>
                <TableCell className={DATE_COLUMN_CLASS}>
                  <span className="text-sm text-gray-900">
                    {formatDateTimeLine(created)}
                  </span>
                </TableCell>
                <TableCell className={LOCATION_COLUMN_CLASS}>
                  {loc ? (
                    <div className="flex items-center gap-1 text-sm text-gray-700">
                      <HiOutlineMapPin className="h-4 w-4 shrink-0 text-gray-400" aria-hidden />
                      <span className="truncate">{loc}</span>
                    </div>
                  ) : (
                    <span className="text-sm text-gray-500">—</span>
                  )}
                </TableCell>
                <TableCell className={TEXT_COLUMN_CLASS}>
                  <span className="block truncate text-sm text-gray-700">
                    {event.event_type_name || "—"}
                  </span>
                </TableCell>
                <TableCell className={TEXT_COLUMN_CLASS}>
                  <span className="block truncate text-sm text-gray-700">
                    {event.category_name || "—"}
                  </span>
                </TableCell>
                <TableCell className={TEXT_COLUMN_CLASS}>
                  <span className="block truncate text-sm text-gray-700">
                    {event.team_name || "—"}
                  </span>
                </TableCell>
                <TableCell className={ORGANIZERS_COLUMN_CLASS}>
                  <EventOrganizerAvatars
                    organizers={event.organizer}
                    workspaceId={workspaceIdProp}
                    size="xs"
                    maxVisible={2}
                    showLabel={false}
                    emptyLabel="—"
                  />
                </TableCell>
                <TableCell className={NUMERIC_COLUMN_CLASS}>
                  <div className="text-sm font-medium text-gray-900 tabular-nums">
                    {formatOptionalNumber(event.actual_leads)}
                  </div>
                </TableCell>
                <TableCell className={NUMERIC_COLUMN_CLASS}>
                  <div className="text-sm font-medium text-gray-900 tabular-nums">
                    {formatMoneyCompact(Number(allocatedBudget ?? 0), displayCurrency)}
                  </div>
                </TableCell>
                <TableCell className={NUMERIC_COLUMN_CLASS}>
                  <div className="text-sm font-medium text-gray-900 tabular-nums">
                    {Number.isFinite(roi) ? `${roi}%` : "0%"}
                  </div>
                </TableCell>
                <TableCell className={CREATED_BY_COLUMN_CLASS}>
                  <span className="block truncate text-sm text-gray-700">
                    {event.owner_name || "—"}
                  </span>
                </TableCell>
                {showRowActions ? (
                  <TableCell
                    className={cn("w-[5.5rem] px-2 text-right align-middle", stickyActionsCellClass())}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="inline-flex items-center justify-end gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
                      {permissions?.canEdit && workspaceIdProp ? (
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Link
                              href={workspacePath(workspaceIdProp, `/${event.id}/edit`)}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-gray-500 transition-colors hover:bg-gray-100 hover:text-gray-900"
                              aria-label={`Edit ${event.name}`}
                            >
                              <Pencil className="h-4 w-4" />
                            </Link>
                          </TooltipTrigger>
                          <TooltipContent side="top">Edit event</TooltipContent>
                        </Tooltip>
                      ) : null}
                      {permissions?.canDelete ? (
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <button
                              type="button"
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-gray-500 transition-colors hover:bg-red-50 hover:text-red-600"
                              aria-label={`Delete ${event.name}`}
                              onClick={() =>
                                setDeleteTarget({
                                  id: event.id,
                                  name: event.name,
                                })
                              }
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </TooltipTrigger>
                          <TooltipContent side="top">Delete event</TooltipContent>
                        </Tooltip>
                      ) : null}
                    </div>
                  </TableCell>
                ) : null}
              </TableRow>
            );
          })}
        </TableBody>
      </Table>

      <AlertDialog
        open={!!deleteTarget}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete event?</AlertDialogTitle>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
            <button
              type="button"
              onClick={confirmDelete}
              disabled={deleting}
              className={buttonVariants({ variant: "destructive" })}
            >
              {deleting ? "Deleting…" : "Delete"}
            </button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </TooltipProvider>
  );
}
