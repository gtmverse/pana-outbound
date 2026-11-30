import { useMemo, useState, useEffect } from "react";
import { SectionLoader } from "@/components/ui/loader";
import { HiOutlineArrowRight } from "react-icons/hi2";
import apiClient from "@/lib/apiClient";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import { UserAvatar } from "@/components/ui/user-avatar";
import {
  format,
  formatDistanceToNow,
  isToday,
  isYesterday,
  isThisWeek,
  isThisMonth,
} from "date-fns";
import { cn } from "@/lib/utils";

interface Change {
  old: any;
  new: any;
}

interface Activity {
  id: string;
  action: string;
  created_at: string;
  created_by?: string;
  created_by_email?: string;
  created_by_avatar_url?: string;
  details?: string;
  changes?: Record<string, Change>;
}

interface LeadActivityLogProps {
  leadId: string;
  workspaceId: string;
}

interface ActivityGroup {
  label: string;
  items: Activity[];
}

function getPeriodLabel(date: Date): string {
  if (Number.isNaN(date.getTime())) return "Earlier";
  try {
    if (isToday(date)) return "Today";
    if (isYesterday(date)) return "Yesterday";
    if (isThisWeek(date, { weekStartsOn: 1 })) return "This week";
    if (isThisMonth(date)) return "This month";
    return format(date, "MMMM yyyy");
  } catch {
    return "Earlier";
  }
}

function groupActivitiesByPeriod(activities: Activity[]): ActivityGroup[] {
  const grouped = new Map<string, Activity[]>();

  for (const activity of activities) {
    const date = new Date(activity.created_at);
    const label = getPeriodLabel(date);
    const existing = grouped.get(label) ?? [];
    existing.push(activity);
    grouped.set(label, existing);
  }

  const order = ["Today", "Yesterday", "This week", "This month"];
  const result: ActivityGroup[] = [];

  for (const label of order) {
    const items = grouped.get(label);
    if (items?.length) {
      result.push({ label, items });
      grouped.delete(label);
    }
  }

  for (const [label, items] of grouped) {
    result.push({ label, items });
  }

  return result;
}

function getActivityLabel(action: string): string {
  switch (action) {
    case "lead_created":
      return "Lead created";
    case "lead_recaptured":
      return "Captured again";
    case "lead_updated":
      return "Lead updated";
    case "status_changed":
      return "Status changed";
    case "demo_booking_created":
      return "Demo scheduled";
    case "demo_booking_updated":
      return "Demo updated";
    case "demo_booking_deleted":
      return "Demo removed";
    case "new_event_attendance":
      return "First event attendance";
    case "returning_event_attendance":
      return "Returning attendee";
    case "previous_event_attendance":
      return "Previous event";
    case "event_attendance":
      return "Event attended";
    case "event_checkin":
      return "Checked in";
    case "activation_visited":
      return "Activity visited";
    case "event_registration_email":
      return "Registration email sent";
    case "sequence_email_sent":
      return "Sequence email sent";
    case "campaign_email_sent":
      return "Broadcast email sent";
    case "lead_trigger_email_sent":
      return "Lead email sent";
    case "event_trigger_email_sent":
      return "Event email sent";
    case "form_auto_reply_email_sent":
      return "Form auto-reply sent";
    case "connection_follow_up_email_sent":
      return "Connection follow-up sent";
    case "customer_email_sent":
      return "Email sent";
    case "crm_pushed":
      return "Pushed to CRM";
    default:
      return action.replace(/_/g, " ");
  }
}

function formatRelativeTime(iso: string): string {
  try {
    return formatDistanceToNow(new Date(iso), { addSuffix: true });
  } catch {
    return "";
  }
}

function formatFieldName(field: string): string {
  return field.replace(/_/g, " ");
}

function formatChangeValue(value: unknown, kind: "old" | "new"): string {
  if (value === null || value === undefined || value === "") {
    return kind === "old" ? "Empty" : "Removed";
  }
  if (typeof value === "object") {
    try {
      return JSON.stringify(value);
    } catch {
      return String(value);
    }
  }
  return String(value);
}

function ActivityAvatar({
  name,
  email,
  avatarUrl,
}: {
  name?: string | null;
  email?: string | null;
  avatarUrl?: string | null;
}) {
  if (!name && !email) {
    return (
      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gray-100 text-[11px] font-semibold text-gray-500 ring-4 ring-white">
        ·
      </div>
    );
  }

  return (
    <UserAvatar
      name={name}
      email={email}
      toneSeed={email || name}
      src={avatarUrl}
      size="sm"
      className="h-8 w-8 shrink-0 text-[11px] ring-4 ring-white"
    />
  );
}

function formatActivityDetails(text?: string | null): string {
  if (!text) return "";
  return text
    .replace(/\blead created via ocr\b/gi, "Lead created via scanning event badge")
    .replace(/\blead was created via ocr\b/gi, "Lead was created via scanning event badge")
    .replace(/\bcreated via ocr\b/gi, "created via scanning event badge")
    .replace(/\bvia ocr\b/gi, "via scanning event badge");
}

function ActivitySummary({ activity }: { activity: Activity }) {
  const actor = activity.created_by?.trim() || null;
  const rawDetails = activity.details?.trim();
  const details = formatActivityDetails(rawDetails);
  const fallback = getActivityLabel(activity.action);

  if (!actor) {
    return (
      <p className="text-sm leading-snug text-gray-700">
        {details || fallback}
      </p>
    );
  }

  if (details) {
    const lowerDetails = details.toLowerCase();
    const lowerActor = actor.toLowerCase();
    const startsWithActor = lowerDetails.startsWith(lowerActor);

    return (
      <p className="text-sm leading-snug text-gray-700">
        <span className="font-semibold text-gray-900">{actor}</span>
        {startsWithActor ? (
          <span>{details.slice(actor.length)}</span>
        ) : (
          <>
            {" "}
            <span>{details.charAt(0).toLowerCase() + details.slice(1)}</span>
          </>
        )}
      </p>
    );
  }

  return (
    <p className="text-sm leading-snug text-gray-700">
      <span className="font-semibold text-gray-900">{actor}</span>{" "}
      <span>{fallback.charAt(0).toLowerCase() + fallback.slice(1)}</span>
    </p>
  );
}

function ChangesPreviewLink({
  activity,
  onClick,
}: {
  activity: Activity;
  onClick: () => void;
}) {
  const changes = activity.changes ?? {};
  const fields = Object.keys(changes);
  if (fields.length === 0) return null;

  const preview = fields.slice(0, 2).map(formatFieldName).join(", ");
  const extra = fields.length > 2 ? ` +${fields.length - 2} more` : "";

  return (
    <button
      type="button"
      onClick={onClick}
      className="mt-1.5 inline-flex max-w-full flex-wrap items-center gap-1 rounded-md border border-gray-200 bg-gray-50/60 px-2 py-1 text-left text-xs text-gray-600 transition-colors hover:border-gray-300 hover:bg-gray-100 hover:text-gray-900"
    >
      <span className="font-medium text-gray-800">
        {fields.length === 1 ? "1 field changed" : `${fields.length} fields changed`}
      </span>
      <span className="text-gray-300">·</span>
      <span className="min-w-0 break-words">
        {preview}
        {extra}
      </span>
    </button>
  );
}

function ChangeValueBlock({
  label,
  value,
  empty,
}: {
  label: string;
  value: string;
  empty: boolean;
}) {
  return (
    <div className="min-w-0 flex-1 rounded-md border border-gray-200 bg-gray-50/80 px-2.5 py-2">
      <p className="mb-1 text-[10px] font-medium uppercase tracking-wide text-gray-400">
        {label}
      </p>
      <p
        className={cn(
          "break-all text-sm leading-snug",
          empty ? "italic text-gray-400" : "text-gray-900",
        )}
      >
        {value}
      </p>
    </div>
  );
}

function ChangeFieldRow({
  field,
  change,
}: {
  field: string;
  change: Change;
}) {
  const normalized =
    change &&
    typeof change === "object" &&
    ("old" in change || "new" in change)
      ? change
      : { old: null, new: change };
  const oldEmpty =
    normalized.old === null || normalized.old === undefined || normalized.old === "";
  const newEmpty =
    normalized.new === null || normalized.new === undefined || normalized.new === "";
  const oldText = formatChangeValue(normalized.old, "old");
  const newText = formatChangeValue(normalized.new, "new");

  return (
    <div className="border-b border-[#e5e7eb] py-3 last:border-b-0">
      <p className="mb-2 text-xs font-medium text-gray-500">
        {formatFieldName(field)}
      </p>
      <div className="flex min-w-0 flex-col gap-2">
        <ChangeValueBlock label="Previous" value={oldText} empty={oldEmpty} />
        <div className="flex items-center gap-2 px-1 text-gray-300">
          <HiOutlineArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden />
        </div>
        <ChangeValueBlock label="New" value={newText} empty={newEmpty} />
      </div>
    </div>
  );
}

export default function LeadActivityLog({
  leadId,
  workspaceId,
}: LeadActivityLogProps) {
  const [activities, setActivities] = useState<Activity[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedActivity, setSelectedActivity] = useState<Activity | null>(
    null,
  );
  const [isSheetOpen, setIsSheetOpen] = useState(false);

  useEffect(() => {
    fetchActivityLog();
  }, [leadId, workspaceId]);

  const fetchActivityLog = async () => {
    try {
      setLoading(true);
      const activitiesData = await apiClient.get(
        `/v1/${workspaceId}/leads/${leadId}/activity-log/`,
      );
      setActivities(Array.isArray(activitiesData) ? activitiesData : []);
    } catch (err) {
      console.error("Failed to fetch activity log:", err);
      setActivities([]);
    } finally {
      setLoading(false);
    }
  };

  const groupedActivities = useMemo(
    () => groupActivitiesByPeriod(activities),
    [activities],
  );

  const openChanges = (activity: Activity) => {
    setSelectedActivity(activity);
    setIsSheetOpen(true);
  };

  if (loading) {
    return (
      <div className="flex min-h-[min(420px,50vh)] flex-1 items-center justify-center">
        <SectionLoader />
      </div>
    );
  }

  if (activities.length === 0) {
    return (
      <div className="flex min-h-[min(420px,50vh)] flex-1 flex-col items-center justify-center px-4 py-16 text-center">
        <p className="text-sm font-medium text-gray-900">No activity yet</p>
        <p className="mt-1 text-sm text-gray-500">
          Updates to this lead will show up here.
        </p>
      </div>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col">
      {groupedActivities.map((group) => (
        <section key={group.label} className="mb-6 last:mb-0">
          <h4 className="mb-3 text-sm font-semibold text-gray-900">
            {group.label}
          </h4>

          <ol className="space-y-3">
            {group.items.map((activity) => {
              const actor = activity.created_by?.trim() || null;
              const hasChanges =
                activity.changes && Object.keys(activity.changes).length > 0;

              return (
                <li
                  key={activity.id}
                  className="flex items-start gap-3 rounded-xl border border-[#e5e7eb] bg-white px-4 py-4 sm:px-5"
                >
                  <ActivityAvatar
                    name={actor}
                    email={activity.created_by_email}
                    avatarUrl={activity.created_by_avatar_url}
                  />

                  <div className="min-w-0 flex-1 pt-0.5">
                    <div className="flex items-start justify-between gap-4">
                      <div className="min-w-0 flex-1">
                        <ActivitySummary activity={activity} />
                      </div>
                      <time className="shrink-0 whitespace-nowrap text-xs text-gray-400">
                        {formatRelativeTime(activity.created_at)}
                      </time>
                    </div>

                    {hasChanges ? (
                      <ChangesPreviewLink
                        activity={activity}
                        onClick={() => openChanges(activity)}
                      />
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ol>
        </section>
      ))}

      <Sheet open={isSheetOpen} onOpenChange={setIsSheetOpen}>
        <SheetContent
          side="right"
          className="flex h-full max-h-[100dvh] w-full flex-col gap-0 overflow-hidden border-l border-gray-200 p-0 sm:max-w-md"
        >
          <SheetHeader className="shrink-0 space-y-0.5 border-b border-[#e5e7eb] px-5 pb-4 pt-5 text-left">
            <SheetTitle className="text-base font-semibold text-gray-900">
              Change details
            </SheetTitle>
            {selectedActivity ? (
              <SheetDescription className="break-words text-sm text-gray-500">
                {selectedActivity.details ||
                  getActivityLabel(selectedActivity.action)}
                {" · "}
                {formatRelativeTime(selectedActivity.created_at)}
              </SheetDescription>
            ) : null}
          </SheetHeader>

          <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-5 py-4">
            {selectedActivity?.changes ? (
              <div className="min-w-0">
                {Object.entries(selectedActivity.changes).map(
                  ([field, change]) => (
                    <ChangeFieldRow key={field} field={field} change={change} />
                  ),
                )}
              </div>
            ) : null}
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}
