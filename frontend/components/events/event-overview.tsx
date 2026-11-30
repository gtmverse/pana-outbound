import useSWR from "swr";
import apiClient from "@/lib/apiClient";
import EventTopPerformers from "./event-top-performers";
import EventOverviewHighlights from "./event-overview-highlights";
import EventOverviewActivationChart from "./event-overview-activation-chart";
import EventOverviewNotesPreview from "./event-overview-notes-preview";
import { formatMoney } from "@/lib/formatMoney";
import { cn } from "@/lib/utils";
import { isOwnedEvent } from "@/lib/eventCreateFlow";
import {
  formatSessionSchedule,
  normalizeCompanyParticipation,
  participationModeLabels,
} from "@/lib/companyParticipation";
import { HiOutlineMapPin, HiOutlineMegaphone } from "react-icons/hi2";
import { IoIosCheckboxOutline } from "react-icons/io";
import { HiOutlineChartPie } from "react-icons/hi2";
import {
  recordDetailCardClass,
  recordDetailCardHeaderClass,
} from "@/lib/record-detail-ui";

interface EventOverviewProps {
  event: any;
  workspaceId: string;
  onEventUpdated?: () => void;
  canEdit?: boolean;
  onViewAllTasks?: () => void;
  onViewAllLeads?: () => void;
  onViewAllExpenses?: () => void;
  onOpenCampaignHub?: (hub?: "landing" | "form" | "emails") => void;
}

function OverviewSection({
  title,
  icon: Icon,
  action,
  children,
}: {
  title: string;
  icon?: React.ComponentType<{ className?: string }>;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className={recordDetailCardClass}>
      <div className={cn("flex items-center justify-between px-4 py-3", recordDetailCardHeaderClass)}>
        <h3 className="flex items-center gap-2 text-sm font-semibold text-gray-900 dark:text-gray-100">
          {Icon ? <Icon className="h-4 w-4 text-gray-400 dark:text-gray-500" aria-hidden /> : null}
          {title}
        </h3>
        {action}
      </div>
      <div className="px-4 py-3">{children}</div>
    </section>
  );
}

function ViewAllLink({ onClick, label = "View all" }: { onClick?: () => void; label?: string }) {
  if (!onClick) return null;
  return (
    <button
      type="button"
      onClick={onClick}
      className="text-xs font-medium text-[#8061FF] hover:underline"
    >
      {label}
    </button>
  );
}

export default function EventOverview({
  event,
  workspaceId,
  canEdit = false,
  onViewAllTasks,
  onViewAllLeads,
  onViewAllExpenses,
  onOpenCampaignHub,
}: EventOverviewProps) {
  const { data: userData } = useSWR("user-profile", () => apiClient.getMe());
  const workspaceCurrency = userData?.active_workspace?.currency || "USD";
  const { data: tasksData } = useSWR(
    workspaceId && event?.id
      ? `/v1/${workspaceId}/events/${event.id}/tasks/`
      : null,
    (url) => apiClient.get(url),
  );

  const tasks = tasksData?.results || tasksData || [];

  const formatDate = (dateString: string) => {
    if (!dateString) return "";
    const date = new Date(dateString);
    return date.toLocaleDateString("en-US", {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  };

  const displayCurrency =
    event.budget_base_currency || workspaceCurrency;
  const allocatedBudget =
    Number(event.effective_allocated_budget ?? event.allocated_budget) || 0;
  const spent = Number(event.actual_expenses) || 0;

  const spentPct =
    allocatedBudget > 0 ? Math.min((spent / allocatedBudget) * 100, 100) : 0;

  const isOwned = isOwnedEvent(event);
  const participation = normalizeCompanyParticipation(event.company_participation);
  const participationLabels = participationModeLabels(participation);
  const legacySessionTiming =
    typeof event.company_participation === "object" &&
    event.company_participation !== null
      ? String(
          (event.company_participation as Record<string, unknown>)
            .session_timing ?? "",
        )
      : "";
  const sessionSchedule = formatSessionSchedule(
    participation,
    legacySessionTiming,
  );

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <EventOverviewHighlights event={event} workspaceId={workspaceId} />

      <EventOverviewNotesPreview
        workspaceId={workspaceId}
        eventId={event.id}
        canEdit={canEdit}
      />

      {!isOwned && participationLabels.length > 0 ? (
        <OverviewSection title="Your participation">
          <div className="flex flex-wrap gap-2">
            {participationLabels.map((label) => (
              <span
                key={label}
                className="inline-flex items-center rounded-full bg-violet-50 px-2.5 py-0.5 text-xs font-medium text-violet-700 ring-1 ring-violet-200"
              >
                {label}
              </span>
            ))}
          </div>
          {(participation.sponsor_tier || participation.booth_number) && (
            <dl className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
              {participation.sponsor_tier ? (
                <div>
                  <dt className="text-xs text-gray-500">Sponsorship tier</dt>
                  <dd className="mt-0.5 text-sm text-gray-900">
                    {participation.sponsor_tier}
                  </dd>
                </div>
              ) : null}
              {participation.booth_number ? (
                <div>
                  <dt className="text-xs text-gray-500">Booth number</dt>
                  <dd className="mt-0.5 text-sm text-gray-900">
                    {participation.booth_number}
                  </dd>
                </div>
              ) : null}
            </dl>
          )}
          {(participation.session_title ||
            participation.speaker_name ||
            sessionSchedule ||
            participation.session_location) && (
            <dl className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
              {participation.session_title ? (
                <div>
                  <dt className="text-xs text-gray-500">Session</dt>
                  <dd className="mt-0.5 text-sm text-gray-900">
                    {participation.session_title}
                  </dd>
                </div>
              ) : null}
              {participation.speaker_name ? (
                <div>
                  <dt className="text-xs text-gray-500">Speaker</dt>
                  <dd className="mt-0.5 text-sm text-gray-900">
                    {participation.speaker_name}
                  </dd>
                </div>
              ) : null}
              {sessionSchedule ? (
                <div>
                  <dt className="text-xs text-gray-500">Session schedule</dt>
                  <dd className="mt-0.5 text-sm text-gray-900">
                    {sessionSchedule}
                  </dd>
                </div>
              ) : null}
              {participation.session_location ? (
                <div>
                  <dt className="text-xs text-gray-500">Location</dt>
                  <dd className="mt-0.5 text-sm text-gray-900">
                    {participation.session_location}
                  </dd>
                </div>
              ) : null}
            </dl>
          )}
        </OverviewSection>
      ) : null}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <OverviewSection
          title="Lead sources"
          icon={HiOutlineChartPie}
          action={<ViewAllLink onClick={onViewAllLeads} />}
        >
          {event.lead_sources && event.lead_sources.length > 0 ? (
            <div className="space-y-2">
              {event.lead_sources.map((source: any, index: number) => (
                <div
                  key={index}
                  className="flex items-center justify-between text-sm"
                >
                  <div className="flex items-center gap-2">
                    <div
                      className="h-2 w-2 rounded-full"
                      style={{
                        backgroundColor: [
                          "#3b82f6",
                          "#8b5cf6",
                          "#ec4899",
                          "#f59e0b",
                        ][index % 4],
                      }}
                    />
                    <span className="text-gray-700 dark:text-gray-300">
                      {source.name || `Source ${index + 1}`}
                    </span>
                  </div>
                  <span className="font-medium tabular-nums text-gray-900 dark:text-gray-100">
                    {source.count || 0}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm text-gray-500 dark:text-gray-400">No lead sources yet</p>
          )}
        </OverviewSection>

        <OverviewSection
          title="Budget summary"
          action={<ViewAllLink onClick={onViewAllExpenses} />}
        >
          <div className="space-y-3 text-sm">
            <div className="flex justify-between">
              <span className="text-gray-500 dark:text-gray-400">Allocated</span>
              <span className="font-medium text-gray-900 dark:text-gray-100">
                {formatMoney(allocatedBudget, displayCurrency)}
              </span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-gray-100 dark:bg-muted">
              <div
                className="h-1.5 rounded-full bg-gray-900 dark:bg-primary"
                style={{ width: `${spentPct}%` }}
              />
            </div>
            <div className="flex justify-between">
              <span className="text-gray-500 dark:text-gray-400">Spent</span>
              <span className="font-medium text-gray-900 dark:text-gray-100">
                {formatMoney(spent, displayCurrency)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-gray-500 dark:text-gray-400">Remaining</span>
              <span className="font-medium text-emerald-700 dark:text-emerald-400">
                {formatMoney(
                  Math.max(allocatedBudget - spent, 0),
                  displayCurrency,
                )}
              </span>
            </div>
          </div>
        </OverviewSection>
      </div>

      <EventOverviewActivationChart
        workspaceId={workspaceId}
        eventId={event.id}
      />

      <EventTopPerformers workspaceId={workspaceId} eventId={event.id} />

      <OverviewSection
        title="Campaign hub"
        icon={HiOutlineMegaphone}
        action={
          <ViewAllLink
            onClick={() => onOpenCampaignHub?.("emails")}
            label="Open hub"
          />
        }
      >
        <p className="text-sm text-gray-600 dark:text-gray-300">
          Landing page, registration form, and transactional emails for this
          event live in the Campaign hub.
        </p>
        <dl className="mt-3 space-y-1.5 text-sm">
          <div className="flex justify-between gap-3">
            <dt className="text-gray-500 dark:text-gray-400">Lead email</dt>
            <dd className="min-w-0 truncate text-right text-gray-900 dark:text-gray-100">
              {event.external_lead_email_enabled === false
                ? "Off"
                : "On"}
              {" · "}
              {event.external_lead_template_name?.trim() ||
                "Workspace default"}
            </dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-gray-500 dark:text-gray-400">Team email</dt>
            <dd className="min-w-0 truncate text-right text-gray-900 dark:text-gray-100">
              {event.internal_lead_email_enabled === false
                ? "Off"
                : "On"}
              {" · "}
              {event.internal_lead_template_name?.trim() ||
                "Workspace default"}
            </dd>
          </div>
        </dl>
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => onOpenCampaignHub?.("landing")}
            className="rounded-md border border-gray-200 bg-white px-2.5 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50 dark:border-border dark:bg-card dark:text-gray-200 dark:hover:bg-accent"
          >
            Landing
          </button>
          <button
            type="button"
            onClick={() => onOpenCampaignHub?.("form")}
            className="rounded-md border border-gray-200 bg-white px-2.5 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50 dark:border-border dark:bg-card dark:text-gray-200 dark:hover:bg-accent"
          >
            Registration
          </button>
          <button
            type="button"
            onClick={() => onOpenCampaignHub?.("emails")}
            className="rounded-md border border-gray-200 bg-white px-2.5 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50 dark:border-border dark:bg-card dark:text-gray-200 dark:hover:bg-accent"
          >
            Emails
          </button>
        </div>
      </OverviewSection>

      <OverviewSection
        title="Tasks"
        icon={IoIosCheckboxOutline}
        action={<ViewAllLink onClick={onViewAllTasks} />}
      >
        {tasks && tasks.length > 0 ? (
          <div className="space-y-2">
            {tasks.slice(0, 5).map((task: any) => (
              <div key={task.id} className="flex items-start gap-2.5">
                <input
                  type="checkbox"
                  checked={task.status === "DONE"}
                  readOnly
                  className="mt-0.5 h-3.5 w-3.5 rounded border-gray-300 text-primary"
                />
                <div className="min-w-0 flex-1">
                  <p
                    className={`text-sm ${
                      task.status === "DONE"
                        ? "text-gray-400 line-through"
                        : "text-gray-800"
                    }`}
                  >
                    {task.title || "Untitled task"}
                  </p>
                  {task.due_date ? (
                    <p className="mt-0.5 text-xs text-gray-500">
                      Due {formatDate(task.due_date)}
                    </p>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-sm text-gray-500">No tasks yet</p>
        )}
      </OverviewSection>

      {(event.venue_name ||
        event.address ||
        event.city ||
        event.state ||
        event.country ||
        event.map_link) && (
        <OverviewSection title="Location" icon={HiOutlineMapPin}>
          <p className="text-sm text-gray-700">
            {[event.venue_name, event.address, event.city, event.state, event.country]
              .filter(Boolean)
              .join(", ") || "—"}
          </p>
          {event.map_link ? (
            <a
              href={event.map_link}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-2 inline-block text-xs font-medium text-[#8061FF] hover:underline"
            >
              Open in maps
            </a>
          ) : null}
        </OverviewSection>
      )}
    </div>
  );
}
