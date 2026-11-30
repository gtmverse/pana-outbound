import { useEffect, useState } from "react";
import { SectionLoader } from "@/components/ui/loader";
import { UserAvatar } from "@/components/ui/user-avatar";
import apiClient from "@/lib/apiClient";
import { formatDistanceToNow } from "date-fns";
import { OverviewSection } from "@/components/leads/lead-overview-section";

interface Activity {
  id: string;
  action: string;
  created_at: string;
  created_by?: string;
  details?: string;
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

function ActivityAvatar({ name }: { name?: string | null }) {
  if (!name) {
    return (
      <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-gray-100 text-[10px] font-semibold text-gray-500">
        ·
      </div>
    );
  }

  return (
    <UserAvatar
      name={name}
      toneSeed={name}
      size="sm"
      className="h-7 w-7 shrink-0 text-[10px]"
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

interface LeadOverviewActivityPreviewProps {
  leadId: string;
  workspaceId: string;
  onViewAll?: () => void;
}

export default function LeadOverviewActivityPreview({
  leadId,
  workspaceId,
  onViewAll,
}: LeadOverviewActivityPreviewProps) {
  const [activities, setActivities] = useState<Activity[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;

    async function fetchActivityLog() {
      try {
        setLoading(true);
        const data = await apiClient.get(
          `/v1/${workspaceId}/leads/${leadId}/activity-log/`,
        );
        if (!cancelled) {
          setActivities(Array.isArray(data) ? data : []);
        }
      } catch {
        if (!cancelled) setActivities([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void fetchActivityLog();
    return () => {
      cancelled = true;
    };
  }, [leadId, workspaceId]);

  const preview = activities.slice(0, 3);

  return (
    <OverviewSection title="Activity" onViewAll={onViewAll}>
      {loading ? (
        <SectionLoader />
      ) : preview.length === 0 ? (
        <p className="text-sm text-gray-500">No activity yet.</p>
      ) : (
        <ul className="space-y-3">
          {preview.map((activity) => {
            const actor = activity.created_by?.trim() || null;
            return (
              <li key={activity.id} className="flex items-start gap-3">
                <ActivityAvatar name={actor} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <ActivitySummary activity={activity} />
                    </div>
                    <time className="shrink-0 whitespace-nowrap text-xs text-gray-400">
                      {formatRelativeTime(activity.created_at)}
                    </time>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </OverviewSection>
  );
}
