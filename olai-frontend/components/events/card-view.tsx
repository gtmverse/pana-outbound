import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/router";
import type { IconType } from "react-icons";
import {
  HiOutlineCalendarDays,
  HiOutlineChartBar,
  HiOutlineCurrencyDollar,
  HiOutlineMapPin,
  HiOutlinePhoto,
  HiOutlineUserGroup,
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
import { formatMoneyCompact } from "@/lib/formatMoney";
import useSWR from "swr";
import toast from "react-hot-toast";
import EventOrganizerAvatars from "@/components/events/event-organizer-avatars";
import { cn } from "@/lib/utils";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { buttonVariants } from "@/components/ui/button";

interface Event {
  allocated_budget: string;
  effective_allocated_budget?: number | string | null;
  budget_base_currency?: string | null;
  actual_expenses?: number | string | null;
  id: string | number;
  name: string;
  cover_image?: string | null;
  start_date?: string | null;
  status?: string | null;
  venue_name?: string | null;
  city?: string | null;
  state?: string | null;
  actual_leads?: string | number | null;
  expense?: string | number | null;
  roi?: string | number | null;
  organizer?: string[] | null;
  custom_fields_data?: Record<string, unknown> | null;
}

interface CardViewProps {
  events: Event[];
  workspaceId?: string | null;
  onDeleteSuccess?: () => void;
  permissions?: {
    canView: boolean;
    canEdit: boolean;
    canDelete: boolean;
  };
}

function StatTile({
  label,
  value,
  icon: Icon,
}: {
  label: string;
  value: string;
  icon: IconType;
}) {
  return (
    <div className="min-w-0 flex-1 rounded-lg border border-gray-100 bg-gray-50/60 px-2.5 py-2">
      <div className="flex items-center justify-between gap-1">
        <span className="truncate text-[11px] font-medium text-gray-500">
          {label}
        </span>
        <Icon className="h-3.5 w-3.5 shrink-0 text-gray-400" aria-hidden />
      </div>
      <p className="mt-1 truncate text-sm font-semibold tabular-nums text-gray-900">
        {value}
      </p>
    </div>
  );
}

export default function CardView({
  events,
  workspaceId: workspaceIdProp,
  onDeleteSuccess,
  permissions,
}: CardViewProps) {
  const router = useRouter();
  const { data: userData } = useSWR("user-profile", () => apiClient.getMe());
  const workspaceCurrency = userData?.active_workspace?.currency || "USD";

  const [deleteTarget, setDeleteTarget] = useState<{
    id: string | number;
    name: string;
  } | null>(null);
  const [deleting, setDeleting] = useState(false);

  const confirmDelete = async () => {
    if (!deleteTarget) return;

    setDeleting(true);
    try {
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
    <div className="grid w-full grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
      {events.map((event) => {
        const startDateTime = formatDateTime(event.start_date);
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

        const displayCurrency =
          event.budget_base_currency || workspaceCurrency;
        const allocatedBudget =
          event.effective_allocated_budget ?? event.allocated_budget ?? 0;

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
                "flex h-full flex-col overflow-hidden rounded-lg border border-[#e5e7eb] bg-white transition-colors hover:border-gray-300",
                permissions?.canView ? "cursor-pointer" : "cursor-default",
              )}
            >
              <div className="relative aspect-[2/1] max-h-[140px] w-full overflow-hidden bg-gray-100">
                {event.cover_image ? (
                  <img
                    src={event.cover_image}
                    alt=""
                    className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-gray-50 to-gray-100">
                    <HiOutlinePhoto
                      className="h-8 w-8 text-gray-300"
                      aria-hidden
                    />
                  </div>
                )}
                <span
                  className={cn(
                    "absolute left-2 top-2 inline-flex items-center rounded-md border px-1.5 py-0.5 text-[10px] font-medium",
                    participationBadge.bg,
                    participationBadge.text,
                  )}
                >
                  {participationBadge.label}
                </span>
                <span
                  className={cn(
                    "absolute right-2 top-2 inline-flex items-center rounded-md border px-1.5 py-0.5 text-[10px] font-medium",
                    statusBadge.bg,
                    statusBadge.text,
                  )}
                >
                  {statusBadge.label}
                </span>
              </div>

              <div className="flex flex-1 flex-col gap-3 p-3.5">
                <div className="flex items-start gap-2">
                  <h3 className="line-clamp-2 min-w-0 flex-1 text-sm font-semibold leading-snug text-gray-900">
                    {event.name}
                  </h3>
                  {(permissions?.canEdit || permissions?.canDelete) && (
                    <div
                      className="shrink-0"
                      onClick={(e) => e.preventDefault()}
                    >
                      <DropdownMenu modal={false}>
                        <DropdownMenuTrigger asChild>
                          <button
                            type="button"
                            className="rounded-md p-1 text-gray-400 opacity-0 transition-opacity hover:bg-gray-100 hover:text-gray-700 group-hover:opacity-100"
                            onClick={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                            }}
                          >
                            <MoreVertical className="h-4 w-4" />
                          </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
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

                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-500">
                  <span className="inline-flex items-center gap-1">
                    <HiOutlineCalendarDays className="h-3.5 w-3.5 shrink-0 text-gray-400" />
                    {startDateTime.date}
                  </span>
                  {locationLabel ? (
                    <span className="inline-flex min-w-0 items-center gap-1">
                      <HiOutlineMapPin className="h-3.5 w-3.5 shrink-0 text-gray-400" />
                      <span className="truncate">{locationLabel}</span>
                    </span>
                  ) : null}
                </div>

                <div className="mt-auto flex gap-2">
                  <StatTile
                    label="Leads"
                    value={String(event.actual_leads ?? 0)}
                    icon={HiOutlineUserGroup}
                  />
                  <StatTile
                    label="Allocated budget"
                    value={formatMoneyCompact(
                      allocatedBudget,
                      displayCurrency,
                    )}
                    icon={HiOutlineCurrencyDollar}
                  />
                  <StatTile
                    label="ROI"
                    value={`${event.roi ?? 0}%`}
                    icon={HiOutlineChartBar}
                  />
                </div>

                <div className="border-t border-gray-100 pt-2.5">
                  <EventOrganizerAvatars
                    organizers={event.organizer}
                    workspaceId={workspaceIdProp}
                    size="xs"
                  />
                </div>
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
