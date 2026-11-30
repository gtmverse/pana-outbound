import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/router";
import { ArrowUpRight, MapPin, MoreHorizontal, Pencil, Trash2 } from "lucide-react";
import { getParticipationBadge, getStatusBadge } from "@/lib/eventUtils";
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

import EventCoverPlaceholder from "@/components/events/EventCoverPlaceholder";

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
  duplicate_leads?: number | null;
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
  title,
}: {
  label: string;
  value: string;
  title?: string;
}) {
  return (
    <div
      title={title}
      className="min-w-0 flex-1 rounded-xl bg-gray-50 px-3 py-2.5 dark:bg-muted/50"
    >
      <p className="truncate text-[10px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
        {label}
      </p>
      <p className="mt-0.5 truncate text-[15px] font-semibold tabular-nums text-gray-900 dark:text-gray-100">
        {value}
      </p>
    </div>
  );
}

/** Pill on the cover image, with a colored dot like the Discover cards. */
function CoverPill({ label, dotClass }: { label: string; dotClass: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-white/95 px-2.5 py-1 text-[11px] font-medium text-gray-800 shadow-sm ring-1 ring-black/5 backdrop-blur-sm dark:bg-gray-900/90 dark:text-gray-100 dark:ring-white/10">
      <span className={cn("h-1.5 w-1.5 rounded-full", dotClass)} aria-hidden />
      {label}
    </span>
  );
}

/** Month + day chip for the cover; TBA when the event has no start date yet. */
function DateChip({ value }: { value?: string | null }) {
  const date = value ? new Date(value) : null;
  const valid = date && !Number.isNaN(date.getTime());
  let top = "Date";
  let bottom = "TBA";
  if (valid) {
    top = date.toLocaleDateString("en-US", { month: "short" });
    if (date.getFullYear() !== new Date().getFullYear()) {
      top += ` \u2019${String(date.getFullYear()).slice(-2)}`;
    }
    bottom = String(date.getDate());
  }
  return (
    <div
      title={valid ? date.toLocaleDateString("en-US", { dateStyle: "full" }) : "Date not set"}
      className="flex min-w-[52px] flex-col items-center rounded-xl bg-white px-2.5 py-1.5 shadow-sm ring-1 ring-black/5 dark:bg-gray-900 dark:ring-white/10"
    >
      <span className="text-[10px] font-bold uppercase tracking-wider text-orange-600 dark:text-orange-400">
        {top}
      </span>
      <span className="text-lg font-bold leading-tight tabular-nums text-gray-900 dark:text-gray-100">
        {bottom}
      </span>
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
    <div className="grid w-full grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
      {events.map((event) => {
        const statusBadge = getStatusBadge(event.status);
        const participationBadge = getParticipationBadge(
          event.custom_fields_data,
        );
        const isOwned = participationBadge.label === "Owned";
        const isActive = statusBadge.label === "Active";
        const cityLabel = event.city
          ? `${event.city}${event.state ? `, ${event.state}` : ""}`
          : null;
        const locationLabel =
          [cityLabel, event.venue_name]
            .filter(Boolean)
            .filter((v, i, all) => all.indexOf(v) === i)
            .join(" \u00b7 ") || "Location TBA";

        const displayCurrency =
          event.budget_base_currency || workspaceCurrency;
        const allocatedBudget =
          event.effective_allocated_budget ?? event.allocated_budget ?? 0;
        const canOpen = Boolean(permissions?.canView && workspaceIdProp);

        return (
          <Link
            key={event.id}
            href={canOpen ? workspacePath(workspaceIdProp!, `/${event.id}`) : "#"}
            className="group block rounded-2xl outline-none focus-visible:ring-2 focus-visible:ring-orange-300 focus-visible:ring-offset-2"
          >
            <article
              className={cn(
                "flex h-full flex-col rounded-2xl border border-gray-200/80 bg-white p-2 transition-all duration-200",
                "hover:-translate-y-0.5 hover:border-gray-300 hover:shadow-[0_12px_32px_-16px_rgba(15,23,42,0.25)]",
                "dark:border-border dark:bg-card dark:hover:border-border/80",
                canOpen ? "cursor-pointer" : "cursor-default",
              )}
            >
              <div className="relative aspect-[2.2/1] w-full overflow-hidden rounded-xl bg-gray-100 dark:bg-muted">
                {event.cover_image ? (
                  <img
                    src={event.cover_image}
                    alt=""
                    className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
                  />
                ) : (
                  <EventCoverPlaceholder
                    title={event.name}
                    eventId={event.id}
                    size="lg"
                  />
                )}

                <div className="absolute left-2.5 top-2.5 flex flex-wrap items-center gap-1.5">
                  <CoverPill
                    label={participationBadge.label}
                    dotClass={isOwned ? "bg-violet-500" : "bg-sky-500"}
                  />
                  <CoverPill
                    label={statusBadge.label}
                    dotClass={isActive ? "bg-emerald-500" : "bg-gray-400"}
                  />
                </div>

                {(permissions?.canEdit || permissions?.canDelete) && (
                  <div
                    className="absolute right-2.5 top-2.5"
                    onClick={(e) => e.preventDefault()}
                  >
                    <DropdownMenu modal={false}>
                      <DropdownMenuTrigger asChild>
                        <button
                          type="button"
                          aria-label={`Actions for ${event.name}`}
                          className={cn(
                            "flex h-8 w-8 items-center justify-center rounded-full bg-white/95 text-gray-600 shadow-sm ring-1 ring-black/5 backdrop-blur-sm",
                            "hover:text-gray-900 dark:bg-gray-900/90 dark:text-gray-300 dark:ring-white/10 dark:hover:text-white",
                            "opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100",
                            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-300",
                          )}
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                          }}
                        >
                          <MoreHorizontal className="h-4 w-4" />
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

                <div className="absolute bottom-2.5 left-2.5">
                  <DateChip value={event.start_date} />
                </div>
              </div>

              <div className="flex flex-1 flex-col gap-3 px-2 pb-1 pt-3">
                <div className="min-w-0">
                  <h3 className="truncate text-base font-semibold tracking-tight text-gray-900 dark:text-gray-100">
                    {event.name}
                  </h3>
                  <p className="mt-1 flex min-w-0 items-center gap-1.5 text-[13px] text-gray-500 dark:text-gray-400">
                    <MapPin className="h-3.5 w-3.5 shrink-0 text-gray-400 dark:text-gray-500" aria-hidden />
                    <span className="truncate">{locationLabel}</span>
                  </p>
                </div>

                <div className="mt-auto flex gap-2">
                  <StatTile
                    label="Leads"
                    value={
                      event.duplicate_leads
                        ? `${event.actual_leads ?? 0} (+${event.duplicate_leads} dup)`
                        : String(event.actual_leads ?? 0)
                    }
                    title={
                      event.duplicate_leads
                        ? `${event.duplicate_leads} duplicate lead${event.duplicate_leads === 1 ? "" : "s"} for people already counted`
                        : undefined
                    }
                  />
                  <StatTile
                    label="Budget"
                    title="Allocated budget"
                    value={formatMoneyCompact(
                      allocatedBudget,
                      displayCurrency,
                    )}
                  />
                  <StatTile label="ROI" value={`${event.roi ?? 0}%`} />
                </div>

                <div className="flex items-center justify-between gap-2 border-t border-gray-100 pt-2.5 dark:border-border">
                  <EventOrganizerAvatars
                    organizers={event.organizer}
                    workspaceId={workspaceIdProp}
                    size="sm"
                  />
                  {canOpen ? (
                    <span className="inline-flex shrink-0 items-center gap-0.5 text-xs font-medium text-orange-600 opacity-0 transition-opacity group-hover:opacity-100 dark:text-orange-400">
                      Open
                      <ArrowUpRight className="h-3.5 w-3.5" aria-hidden />
                    </span>
                  ) : null}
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
