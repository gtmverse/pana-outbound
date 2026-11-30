import React from "react";
import useSWR from "swr";
import { apiClient } from "@/lib/apiClient";
import {
  X,
  TrendingUp,
  BarChart3,
  CheckCircle2,
  Users,
  Send,
  MessageSquare,
  AlertCircle,
  Eye,
  ArrowRight,
  ShieldCheck,
} from "lucide-react";
import { FaWhatsapp } from "react-icons/fa6";
import { cn } from "@/lib/utils";

// Map internal template names to display names
const TEMPLATE_DISPLAY = {
  registration_confirmation: "Registration Confirmation",
  event_invitation: "Event Invitation & RSVP",
  pre_event_reminder: "Pre-Event Reminder",
  post_event_thank_you: "Post-Event Thank You",
};

export function WhatsAppAnalyticsPanel({
  campaign,
  workspaceId,
}: {
  campaign: any;
  workspaceId: string;
}) {
  const [openOutcome, setOpenOutcome] = React.useState<string | null>(null);

  const { data: analytics, error } = useSWR(
    campaign?.id
      ? `/v1/${workspaceId}/whatsapp-campaigns/${campaign.id}/analytics/`
      : null,
    (url) => apiClient.fetch(url),
  );

  if (error) {
    return (
      <div className="p-8 text-center text-red-500 border border-red-200 rounded-2xl bg-red-50/50 dark:bg-red-950/20">
        Failed to load analytics data.
      </div>
    );
  }

  if (!analytics) {
    return (
      <div className="p-8 text-center text-muted-foreground text-sm font-medium">
        Loading analytics...
      </div>
    );
  }

  const { pipeline, overall_metrics, steps_metrics, outcomes } = analytics;
  const isRsvp = campaign?.trigger_type === "rsvp_accepted";

  const optedOut = {
    outcome: "opted_out",
    title: "Opted out",
    value: outcomes?.opted_out ?? 0,
    hint: "Replied STOP",
  };

  const tiles = !outcomes
    ? []
    : isRsvp
      ? [
          {
            outcome: "registered",
            title: "Registered after messaging",
            value: outcomes.registered_after_message ?? 0,
            hint:
              outcomes.conversion_pct != null
                ? `${outcomes.conversion_pct}% of everyone enrolled`
                : undefined,
          },
          {
            outcome: "rsvp_accepted",
            title: "RSVP accepted",
            value: outcomes.rsvp?.accepted ?? 0,
            hint: outcomes.rsvp
              ? `${outcomes.rsvp.declined ?? 0} declined · ${outcomes.rsvp.no_response ?? 0} no reply`
              : undefined,
          },
          optedOut,
          {
            outcome: "rsvp_no_response",
            title: "Reached but no reply",
            value: outcomes.rsvp?.no_response ?? 0,
            hint: "Invitation sent, no answer yet",
          },
        ]
      : [
          ...(outcomes.checkin_recorded
            ? [
                {
                  outcome: "attended",
                  title: "Attended",
                  value: outcomes.attended ?? 0,
                  hint:
                    outcomes.attendance_pct != null
                      ? `${outcomes.attendance_pct}% of everyone enrolled`
                      : undefined,
                },
              ]
            : []),
          {
            outcome: "pass_delivered",
            title: "Pass delivered",
            value: outcomes.pass_delivered ?? 0,
            hint: "Confirmation reached the handset",
          },
          {
            outcome: "reminder_missed",
            title: "Reminder missed",
            value: outcomes.reminder_missed ?? 0,
            hint: "Its moment had already passed",
          },
          optedOut,
        ];

  return (
    <div className="space-y-8">
      {/* 0. Outcomes / Results */}
      {outcomes ? (
        <section className="space-y-3">
          <div className="flex items-center justify-between pb-1">
            <div>
              <h2 className="text-base font-bold text-foreground">Results & Conversion</h2>
              <p className="text-xs text-muted-foreground mt-0.5">
                Key campaign impact and attendee response metrics.
              </p>
            </div>
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-600">
              <TrendingUp className="h-4 w-4" />
            </div>
          </div>

          <div
            className={cn(
              "grid grid-cols-2 gap-4",
              tiles.length >= 4 ? "md:grid-cols-4" : "md:grid-cols-3",
            )}
          >
            {tiles.map((tile) => (
              <MetricCard
                key={tile.outcome}
                title={tile.title}
                value={tile.value}
                hint={tile.hint}
                onSelect={() => setOpenOutcome(tile.outcome)}
              />
            ))}
          </div>

          <p className="text-[11px] text-muted-foreground leading-relaxed pt-1">
            {isRsvp ? (
              <>
                &ldquo;Registered after messaging&rdquo; counts people who
                registered once this campaign had them enrolled. They may also
                have seen an email or an ad, so treat it as a strong signal
                rather than proof.
              </>
            ) : (
              <>
                &ldquo;Attended&rdquo; counts enrolled people checked in at this
                event. &ldquo;Reminder missed&rdquo; is the ones whose reminder
                was dropped because its moment had gone by the time the sequence
                reached them — shorten the wait so it lands inside the window.
              </>
            )}
          </p>
        </section>
      ) : null}

      {openOutcome ? (
        <OutcomeAudienceDialog
          workspaceId={workspaceId}
          campaignId={campaign.id}
          outcome={openOutcome}
          onClose={() => setOpenOutcome(null)}
        />
      ) : null}

      {/* 1. Pipeline Info */}
      <section className="space-y-3">
        <div className="flex items-center justify-between pb-1">
          <div>
            <h2 className="text-base font-bold text-foreground">Enrollment Pipeline</h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              Live distribution of enrolled contacts across sequence stages.
            </p>
          </div>
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-blue-500/10 text-blue-600">
            <Users className="h-4 w-4" />
          </div>
        </div>

        <div
          className={cn(
            "grid grid-cols-2 md:grid-cols-4 gap-3",
            isRsvp ? "lg:grid-cols-7" : "lg:grid-cols-6",
          )}
        >
          <MetricCard title="Enrolled" value={pipeline.total_enrolled} />
          <MetricCard title="Active" value={pipeline.active} />
          <MetricCard title="Paused" value={pipeline.paused} />
          {isRsvp && (
            <MetricCard
              title="Waiting (RSVP)"
              value={pipeline.waiting || 0}
            />
          )}
          <MetricCard title="Completed" value={pipeline.completed} />
          <MetricCard title="Expired" value={pipeline.expired || 0} />
          <MetricCard title="Failed" value={pipeline.failed} />
        </div>
      </section>

      {/* 2. Overall Performance */}
      <section className="space-y-3">
        <div className="flex items-center justify-between pb-1">
          <div>
            <h2 className="text-base font-bold text-foreground">Overall Performance</h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              Cumulative message dispatch, delivery, and engagement stats.
            </p>
          </div>
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-purple-500/10 text-purple-600">
            <BarChart3 className="h-4 w-4" />
          </div>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <MetricCard title="Sent" value={overall_metrics.sent} />
          <MetricCard title="Delivered" value={overall_metrics.delivered} />
          <MetricCard title="Read" value={overall_metrics.read} />
          <MetricCard title="Failed" value={overall_metrics.failed} />
        </div>
      </section>

      {/* 3. Per-step Breakdown */}
      <section className="space-y-3">
        <div className="flex items-center justify-between pb-1">
          <div>
            <h2 className="text-base font-bold text-foreground">Per-Step Breakdown</h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              Performance metrics for each individual WhatsApp template.
            </p>
          </div>
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#25D366]/15 text-[#25D366]">
            <FaWhatsapp className="h-4 w-4" />
          </div>
        </div>

        {steps_metrics && steps_metrics.length > 0 ? (
          <div className="space-y-3.5">
            {steps_metrics.map((step: any) => (
              <div
                key={step.id}
                className="rounded-2xl border border-border/80 bg-card p-5 shadow-xs transition-all hover:border-border"
              >
                <div className="flex items-center justify-between mb-4 pb-2 border-b border-border/60">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-600 text-xs font-bold">
                      {step.step_order}
                    </div>
                    <h3 className="text-xs font-bold text-foreground">
                      Step {step.step_order}: {TEMPLATE_DISPLAY[step.template_type as keyof typeof TEMPLATE_DISPLAY] || step.template_type}
                    </h3>
                  </div>
                  <span className="text-[10px] font-semibold text-muted-foreground uppercase">
                    WhatsApp Message
                  </span>
                </div>

                <div className="grid grid-cols-4 gap-4 divide-x divide-border/60">
                  <div className="px-2 text-center">
                    <div className="text-xl font-bold tabular-nums text-foreground">{step.metrics.sent}</div>
                    <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground mt-1">Sent</div>
                  </div>
                  <div className="px-2 text-center">
                    <div className="text-xl font-bold tabular-nums text-foreground">{step.metrics.delivered}</div>
                    <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground mt-1">Delivered</div>
                  </div>
                  <div className="px-2 text-center">
                    <div className="text-xl font-bold tabular-nums text-emerald-600 dark:text-emerald-400">{step.metrics.read}</div>
                    <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground mt-1">Read</div>
                  </div>
                  <div className="px-2 text-center">
                    <div
                      className={cn(
                        "text-xl font-bold tabular-nums",
                        step.metrics.failed > 0 ? "text-red-600 dark:text-red-400" : "text-foreground",
                      )}
                    >
                      {step.metrics.failed}
                    </div>
                    <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground mt-1">Failed</div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="text-center p-8 border border-dashed border-border rounded-2xl text-xs text-muted-foreground">
            No sequence steps have been added yet.
          </div>
        )}
      </section>
    </div>
  );
}

const OUTCOME_TITLES: Record<string, string> = {
  registered: "Registered after messaging",
  rsvp_accepted: "Accepted the invitation",
  rsvp_declined: "Declined the invitation",
  rsvp_no_response: "Invited, no answer yet",
  opted_out: "Opted out",
};

function OutcomeAudienceDialog({
  workspaceId,
  campaignId,
  outcome,
  onClose,
}: {
  workspaceId: string;
  campaignId: string;
  outcome: string;
  onClose: () => void;
}) {
  const { data, error } = useSWR(
    `/v1/${workspaceId}/whatsapp-campaigns/${campaignId}/outcome-audience/?outcome=${outcome}`,
    (url) => apiClient.fetch(url),
  );

  const people: any[] = data?.results ?? [];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-label={OUTCOME_TITLES[outcome] ?? "Campaign audience"}
      onClick={onClose}
    >
      <div
        className="bg-card border border-border rounded-2xl shadow-xl w-full max-w-2xl max-h-[80vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 p-5 border-b border-border/60">
          <div>
            <h3 className="font-bold text-foreground text-sm">
              {OUTCOME_TITLES[outcome] ?? outcome}
            </h3>
            {data ? (
              <p className="text-xs text-muted-foreground mt-0.5">
                {people.length} {people.length === 1 ? "person" : "people"}
              </p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="text-muted-foreground hover:text-foreground rounded-lg p-1 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="overflow-y-auto p-5">
          {error ? (
            <p className="text-xs text-red-600">Could not load this list.</p>
          ) : !data ? (
            <p className="text-xs text-muted-foreground">Loading…</p>
          ) : people.length === 0 ? (
            <p className="text-xs text-muted-foreground">Nobody yet.</p>
          ) : (
            <ul className="divide-y divide-border/60">
              {people.map((p) => (
                <li key={p.lead_id} className="py-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                  <span className="font-semibold text-foreground min-w-[9rem]">
                    {p.name || "—"}
                  </span>
                  <span className="text-muted-foreground font-mono">{p.phone}</span>
                  {p.email ? (
                    <span className="text-muted-foreground">{p.email}</span>
                  ) : null}
                  {p.company ? (
                    <span className="text-muted-foreground">{p.company}</span>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}

function MetricCard({
  title,
  value,
  hint,
  onSelect,
}: {
  title: string;
  value: number;
  hint?: string;
  onSelect?: () => void;
}) {
  const body = (
    <>
      <p className="min-h-[1.75rem] text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
        {title}
      </p>
      <p className="mt-1 text-2xl font-bold tabular-nums text-foreground">
        {value}
      </p>
      {hint ? (
        <p className="mt-1 text-[11px] font-medium text-muted-foreground">{hint}</p>
      ) : null}
    </>
  );

  if (!onSelect || !value) {
    return (
      <div className="rounded-2xl border border-border/80 bg-card p-4 shadow-xs">
        {body}
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={onSelect}
      className="rounded-2xl border border-border/80 bg-card p-4 text-left w-full shadow-xs transition-all hover:border-emerald-500/60 hover:shadow-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-emerald-500"
    >
      {body}
      <p className="mt-2.5 inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 hover:underline">
        <span>See who</span>
        <ArrowRight className="h-3 w-3" />
      </p>
    </button>
  );
}
