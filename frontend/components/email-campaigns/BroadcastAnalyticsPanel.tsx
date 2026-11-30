// @ts-nocheck
import useSWR from "swr";
import { apiClient } from "@/lib/apiClient";
import { InlineLoader } from "@/components/ui/loader";

function MetricCard({ label, value, hint }) {
  return (
    <div className="rounded-xl border border-record-detail-border bg-white p-4">
      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
        {label}
      </p>
      <p className="mt-1 text-2xl font-semibold tabular-nums text-gray-900">
        {value}
      </p>
      {hint ? (
        <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  );
}

function formatDays(days) {
  if (days == null) return "—";
  if (days === 0) return "Done / ready";
  return `~${days} day${days === 1 ? "" : "s"}`;
}

export function BroadcastAnalyticsPanel({ workspaceId, campaignId }) {
  const { data, isLoading, error } = useSWR(
    workspaceId && campaignId
      ? `email-campaign-analytics-${workspaceId}-${campaignId}`
      : null,
    () => apiClient.getEmailCampaignAnalytics(workspaceId, campaignId),
    { refreshInterval: 15000 },
  );

  if (isLoading) {
    return <InlineLoader />;
  }

  if (error || !data) {
    return (
      <p className="text-sm text-muted-foreground">
        Unable to load analytics right now.
      </p>
    );
  }

  const pipeline = data.pipeline || {};
  const pace = data.pace || {};
  const sends = data.sends || {};
  const audience = data.audience || {};
  const progress = pipeline.progress_pct ?? 0;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div>
        <h2 className="text-base font-semibold text-gray-900">Pipeline</h2>
        <p className="text-sm text-muted-foreground">
          Audience progress for this broadcast
          {audience.view_title ? ` · ${audience.view_title}` : ""}.
        </p>
      </div>

      <div className="rounded-xl border border-record-detail-border bg-white p-4 space-y-2">
        <div className="flex justify-between text-sm">
          <span>
            {pipeline.sent ?? 0} / {pipeline.total ?? 0} sent
          </span>
          <span className="text-muted-foreground tabular-nums">{progress}%</span>
        </div>
        <div className="h-2 rounded-full bg-muted overflow-hidden">
          <div
            className="h-full bg-primary transition-all"
            style={{ width: `${Math.min(100, progress)}%` }}
          />
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCard label="Audience" value={pipeline.total ?? 0} />
        <MetricCard label="Sent" value={pipeline.sent ?? 0} />
        <MetricCard
          label="Remaining"
          value={pipeline.remaining ?? pipeline.pending ?? 0}
          hint="Still in the send pipeline"
        />
        <MetricCard
          label="Failed / skipped"
          value={(pipeline.failed ?? 0) + (pipeline.skipped ?? 0)}
          hint={`${pipeline.failed ?? 0} failed · ${pipeline.skipped ?? 0} skipped`}
        />
      </div>

      <div>
        <h2 className="text-base font-semibold text-gray-900">Pace & ETA</h2>
        <p className="text-sm text-muted-foreground">
          Based on mailbox daily caps and the campaign send window.
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCard
          label="Days to complete"
          value={formatDays(pace.estimated_days)}
          hint={
            pace.daily_capacity
              ? `~${pace.daily_capacity}/day across ${pace.mailbox_count ?? 0} mailbox${
                  pace.mailbox_count === 1 ? "" : "es"
                }`
              : "No mailbox capacity"
          }
        />
        <MetricCard
          label="Daily capacity"
          value={pace.daily_capacity ?? 0}
          hint={`${pace.remaining_today ?? 0} remaining today`}
        />
        <MetricCard
          label="Per-mailbox limit"
          value={pace.per_mailbox_daily_limit ?? "—"}
        />
        <MetricCard
          label="Send window"
          value={
            pace.send_window_start && pace.send_window_end
              ? `${pace.send_window_start}–${pace.send_window_end}`
              : "—"
          }
          hint={pace.timezone || "UTC"}
        />
      </div>

      <div>
        <h2 className="text-base font-semibold text-gray-900">Engagement</h2>
        <p className="text-sm text-muted-foreground">
          Opens and clicks from tracking on sent messages.
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCard label="Logged sends" value={sends.sent ?? 0} />
        <MetricCard
          label="Opened"
          value={sends.opened ?? 0}
          hint={`${sends.open_rate ?? 0}% open rate`}
        />
        <MetricCard
          label="Clicked"
          value={sends.clicked ?? 0}
          hint={`${sends.click_rate ?? 0}% click rate`}
        />
        <MetricCard label="Status" value={data.status || "—"} />
      </div>
    </div>
  );
}
