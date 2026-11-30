import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/router";
import {
  HiOutlineCalendarDays,
  HiOutlineMapPin,
  HiOutlinePhoto,
} from "react-icons/hi2";
import { MoreVertical, Pencil, Trash2 } from "lucide-react";
import { formatDateTime, getParticipationBadge, getStatusBadge } from "@/lib/eventUtils";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import apiClient from "@/lib/apiClient";
import { workspacePath } from "@/lib/workspacePath";
import toast from "react-hot-toast";
import EventOrganizerAvatars from "@/components/events/event-organizer-avatars";
import { cn } from "@/lib/utils";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { buttonVariants } from "@/components/ui/button";
import EventCoverPlaceholder from "@/components/events/EventCoverPlaceholder";

interface Event {
  id: string | number;
  name: string;
  cover_image?: string | null;
  start_date?: string | null;
  created_at?: string | null;
  status?: string | null;
  venue_name?: string | null;
  city?: string | null;
  state?: string | null;
  organizer?: string[] | null;
  custom_fields_data?: Record<string, unknown> | null;
}

interface ListViewProps {
  events: Event[];
  workspaceId?: string | null;
  onDeleteSuccess?: () => void;
  permissions?: {
    canView: boolean;
    canEdit: boolean;
    canDelete: boolean;
  };
}

export default function ListView({
  events,
  workspaceId: workspaceIdProp,
  onDeleteSuccess,
  permissions,
}: ListViewProps) {
  const router = useRouter();
  const [deleteTarget, setDeleteTarget] = useState<{
    id: string | number;
    name: string;
  } | null>(null);
  const [deleting, setDeleting] = useState(false);

  const confirmDelete = async () => {
    if (!deleteTarget) return;

    setDeleting(true);
    try {
      const userData = await apiClient.getMe();
      const workspaceId = workspaceIdProp ?? userData?.active_workspace?.id;

      if (!workspaceId) {
        toast.error("Workspace not found");
        return;
      }

      await apiClient.delete(`/v1/${workspaceId}/events/${deleteTarget.id}/`);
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

  return (
    <div className="flex w-full flex-col gap-2">
      {events.map((event) => {
        const startDateTime = formatDateTime(event.start_date);
        const createdDateTime = formatDateTime(event.created_at);
        const statusBadge = getStatusBadge(event.status);
        const participationBadge = getParticipationBadge(
          event.custom_fields_data,
        );
        const locationLabel =
          event.city || event.venue_name
            ? event.city
              ? `${event.city}${event.state ? `, ${event.state}` : ""}`
              : event.venue_name
            : null;

        return (
          <Link
            key={event.id}
            href={
              permissions?.canView && workspaceIdProp
                ? workspacePath(workspaceIdProp, `/${event.id}`)
                : "#"
            }
            className="group block outline-none focus-visible:ring-2 focus-visible:ring-gray-200 focus-visible:ring-offset-2"
          >
            <article
              className={cn(
                "flex flex-col gap-3 rounded-xl border border-gray-200/80 bg-white p-3 transition-all duration-200 hover:border-gray-300 hover:shadow-xs dark:border-border dark:bg-card dark:hover:border-border/80 sm:flex-row sm:items-center sm:gap-4",
                permissions?.canView ? "cursor-pointer" : "cursor-default",
              )}
            >
              <div className="relative h-28 w-full shrink-0 overflow-hidden rounded-lg bg-gray-100 dark:bg-muted sm:h-[72px] sm:w-[120px]">
                {event.cover_image ? (
                  <img
                    src={event.cover_image}
                    alt=""
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <EventCoverPlaceholder
                    title={event.name}
                    eventId={event.id}
                    size="md"
                  />
                )}
              </div>

              <div className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="line-clamp-1 min-w-0 flex-1 text-sm font-semibold text-gray-900 dark:text-gray-100">
                      {event.name}
                    </h3>
                    <span
                      className={cn(
                        "inline-flex shrink-0 items-center rounded-md border px-1.5 py-0.5 text-[10px] font-medium",
                        participationBadge.bg,
                        participationBadge.text,
                      )}
                    >
                      {participationBadge.label}
                    </span>
                    <span
                      className={cn(
                        "inline-flex shrink-0 items-center rounded-md border px-1.5 py-0.5 text-[10px] font-medium",
                        statusBadge.bg,
                        statusBadge.text,
                      )}
                    >
                      {statusBadge.label}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-500">
                    <span className="inline-flex items-center gap-1">
                      <HiOutlineCalendarDays className="h-3.5 w-3.5 shrink-0 text-gray-400" />
                      {startDateTime.date}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <HiOutlineCalendarDays className="h-3.5 w-3.5 shrink-0 text-gray-400" />
                      Created: {createdDateTime.date}
                    </span>
                    {locationLabel ? (
                      <span className="inline-flex min-w-0 items-center gap-1">
                        <HiOutlineMapPin className="h-3.5 w-3.5 shrink-0 text-gray-400" />
                        <span className="truncate">{locationLabel}</span>
                      </span>
                    ) : null}
                  </div>

                  <EventOrganizerAvatars
                    organizers={event.organizer}
                    workspaceId={workspaceIdProp}
                    size="xs"
                  />
                </div>

                {(permissions?.canEdit || permissions?.canDelete) && (
                  <div
                    className="shrink-0 self-start sm:self-center"
                    onClick={(e) => e.preventDefault()}
                  >
                    <DropdownMenu modal={false}>
                      <DropdownMenuTrigger asChild>
                        <button
                          type="button"
                          className="rounded-md p-1.5 text-gray-400 opacity-0 transition-opacity hover:bg-gray-100 hover:text-gray-700 group-hover:opacity-100"
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                          }}
                        >
                          <MoreVertical className="h-4 w-4" />
                        </button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-44">
                        {permissions?.canEdit && workspaceIdProp ? (
                          <DropdownMenuItem
                            onSelect={() => {
                              router.push(
                                workspacePath(
                                  workspaceIdProp,
                                  `/${event.id}/edit`,
                                ),
                              );
                            }}
                          >
                            <Pencil className="mr-2 h-4 w-4" />
                            Edit
                          </DropdownMenuItem>
                        ) : null}
                        {permissions?.canDelete ? (
                          <DropdownMenuItem
                            className="text-red-600 focus:bg-red-50 focus:text-red-600"
                            onSelect={() =>
                              setDeleteTarget({
                                id: event.id,
                                name: event.name,
                              })
                            }
                          >
                            <Trash2 className="mr-2 h-4 w-4" />
                            Delete
                          </DropdownMenuItem>
                        ) : null}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                )}
              </div>
            </article>
          </Link>
        );
      })}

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
    </div>
  );
}
