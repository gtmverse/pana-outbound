import React from "react";
import useSWR from "swr";
import { apiClient } from "@/lib/apiClient";
// Only the dialog's close button carries an icon now. The metric tiles had one
// each; the email panel's have none, and matching it is the point.
import { X } from "lucide-react";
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
    (url) => apiClient.fetch(url)
  );

  if (error) {
    return (
      <div className="p-8 text-center text-red-500 border rounded-xl bg-red-50">
        Failed to load analytics data.
      </div>
    );
  }

  if (!analytics) {
    return (
      <div className="p-8 text-center text-muted-foreground">
        Loading analytics...
      </div>
    );
  }

  const { pipeline, overall_metrics, steps_metrics, outcomes } = analytics;

  // Only an rsvp_accepted campaign is built with an Event Invitation step
  // (insert_invitation_first / remove_invitation_first decide this from the
  // trigger), and the invitation is what creates the EventInvitation rows the
  // RSVP figures are counted from. On a registration campaign those rows cannot
  // exist, so the tiles were not "nothing yet" — they were a question the
  // campaign never asked, reported as a zero result.
  const isRsvp = campaign?.trigger_type === "rsvp_accepted";

  const optedOut = {
    outcome: "opted_out",
    title: "Opted out",
    value: outcomes?.opted_out ?? 0,
    hint: "Replied STOP",
  };

  /**
   * Each trigger gets the outcomes its own campaign can actually produce.
   *
   * An RSVP campaign asks "will you come?", so its result is whether they
   * registered. A registration campaign messages people who have *already*
   * registered — "Registered after messaging" can never count there, because
   * the enrolment is caused by the registration and so always comes after it.
   * Its open question is whether those people then turned up, and when they did
   * not, whether this campaign is why: pass delivery and dropped reminders are
   * the two answers it can give. Poor attendance with poor delivery is a
   * messaging problem; poor attendance with good delivery is a demand problem.
   */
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
          // Only when this event records check-ins at all. An organiser who
          // never scans anybody in would otherwise read a hard 0 as "nobody
          // came" — the same trap the RSVP tiles fell into here.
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
      {/* 0. Outcomes — first, because "did it fill my event?" is the question
          everything below is a detail of. The panel used to open with message
          counts, which answer what the campaign did, not what it achieved. */}
      {outcomes ? (
        <section>
          <h2 className="text-lg font-semibold text-gray-900 mb-1">Results</h2>
          <p className="text-sm text-muted-foreground mb-4">
            What the campaign achieved, not just what it sent.
          </p>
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
          {/* Said plainly rather than in a tooltip, and only beside the tile it
              is about: presenting a timing correlation as proven attribution is
              how a dashboard starts lying politely. */}
          <p className="text-xs text-muted-foreground mt-3">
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
      <section>
        <h2 className="text-lg font-semibold text-gray-900 mb-4">Enrollment Pipeline</h2>
        <div
          className={cn(
            "grid grid-cols-2 md:grid-cols-4 gap-4",
            isRsvp ? "lg:grid-cols-7" : "lg:grid-cols-6",
          )}
        >
          {/* "Total Enrolled" was the one label wide enough to wrap at seven
              cards across, leaving it two lines tall beside six one-line
              labels. The section is already called Enrollment Pipeline and
              every other card here is a subset of this one, so "total" carried
              no meaning the position did not. */}
          <MetricCard
            title="Enrolled"
            value={pipeline.total_enrolled}
          />
          <MetricCard
            title="Active"
            value={pipeline.active}
          />
          <MetricCard
            title="Paused"
            value={pipeline.paused}
          />
          {/* waiting_for_condition only arises from the step that waits on an
              RSVP reply, which a registration campaign does not have. */}
          {isRsvp && (
            <MetricCard
              title="Waiting (RSVP)"
              value={pipeline.waiting || 0}
            />
          )}
          <MetricCard
            title="Completed"
            value={pipeline.completed}
          />
          <MetricCard
            title="Expired"
            value={pipeline.expired || 0}
          />
          <MetricCard
            title="Failed"
            value={pipeline.failed}
          />
        </div>
      </section>

      {/* 2. Overall Metrics */}
      <section>
        <h2 className="text-lg font-semibold text-gray-900 mb-4">Overall Performance</h2>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <MetricCard
            title="Sent"
            value={overall_metrics.sent}
          />
          <MetricCard
            title="Delivered"
            value={overall_metrics.delivered}
          />
          <MetricCard
            title="Read"
            value={overall_metrics.read}
          />
          <MetricCard
            title="Failed"
            value={overall_metrics.failed}
          />
        </div>
      </section>

      {/* 3. Per-step Breakdown */}
      <section>
        <h2 className="text-lg font-semibold text-gray-900 mb-4">Per-Step Breakdown</h2>
        {steps_metrics && steps_metrics.length > 0 ? (
          <div className="space-y-4">
            {steps_metrics.map((step: any) => (
              <div key={step.id} className="rounded-xl border bg-white p-5 shadow-sm">
                <div className="flex items-center justify-between mb-4">
                  <h3 className="font-medium text-gray-900">
                    Step {step.step_order}: {TEMPLATE_DISPLAY[step.template_type as keyof typeof TEMPLATE_DISPLAY] || step.template_type}
                  </h3>
                </div>
                <div className="grid grid-cols-4 gap-4 divide-x">
                  <div className="px-2 text-center">
                    <div className="text-2xl font-semibold text-gray-900">{step.metrics.sent}</div>
                    <div className="text-xs text-muted-foreground uppercase tracking-wider mt-1">Sent</div>
                  </div>
                  <div className="px-2 text-center">
                    <div className="text-2xl font-semibold text-gray-900">{step.metrics.delivered}</div>
                    <div className="text-xs text-muted-foreground uppercase tracking-wider mt-1">Delivered</div>
                  </div>
                  <div className="px-2 text-center">
                    <div className="text-2xl font-semibold text-gray-900">{step.metrics.read}</div>
                    <div className="text-xs text-muted-foreground uppercase tracking-wider mt-1">Read</div>
                  </div>
                  <div className="px-2 text-center">
                    <div className={cn(
                      "text-2xl font-semibold",
                      step.metrics.failed > 0 ? "text-red-600" : "text-gray-900",
                    )}>
                      {step.metrics.failed}
                    </div>
                    <div className="text-xs text-muted-foreground uppercase tracking-wider mt-1">Failed</div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="text-center p-8 border border-dashed rounded-xl text-muted-foreground">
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

  // Paginated responses come back under `results`; short ones the same way.
  const people: any[] = data?.results ?? [];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-label={OUTCOME_TITLES[outcome] ?? "Campaign audience"}
      onClick={onClose}
    >
      <div
        className="bg-white rounded-xl shadow-xl w-full max-w-2xl max-h-[80vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 p-5 border-b">
          <div>
            <h3 className="font-semibold text-gray-900">
              {OUTCOME_TITLES[outcome] ?? outcome}
            </h3>
            {data ? (
              <p className="text-sm text-muted-foreground mt-0.5">
                {people.length} {people.length === 1 ? "person" : "people"}
              </p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="text-gray-400 hover:text-gray-900 rounded p-1"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="overflow-y-auto p-5">
          {error ? (
            <p className="text-sm text-red-600">Could not load this list.</p>
          ) : !data ? (
            <p className="text-sm text-muted-foreground">Loading…</p>
          ) : people.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nobody yet.</p>
          ) : (
            <ul className="divide-y">
              {people.map((p) => (
                <li key={p.lead_id} className="py-3 flex flex-wrap gap-x-4 gap-y-1">
                  <span className="font-medium text-gray-900 min-w-[9rem]">
                    {p.name || "—"}
                  </span>
                  <span className="text-sm text-muted-foreground">{p.phone}</span>
                  {p.email ? (
                    <span className="text-sm text-muted-foreground">{p.email}</span>
                  ) : null}
                  {p.company ? (
                    <span className="text-sm text-muted-foreground">{p.company}</span>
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

/** The card the email builder uses, to the pixel — see SequenceAnalyticsPanel's
    MetricCard. The two panels sit one tab apart and were built at different
    times, so WhatsApp had bolder numbers, a heavier border, a drop shadow, an
    icon per tile and title-case labels, while email had none of it. Reading one
    after the other, the same number looked like a different kind of number.

    Icons and the shadow are gone rather than added to email: email is the
    older, plainer surface and the labels already say what each figure is. */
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
      {/* Two lines' worth of height, always. The pipeline puts seven of these
          in a row, so a label like "TOTAL ENROLLED" wraps at that width while
          "ACTIVE" does not — and the numbers below then sat at two different
          heights across one row. Reserving the space costs a few pixels on the
          short labels and keeps the row readable as a row. */}
      <p className="min-h-[2rem] text-xs font-medium uppercase tracking-wide text-muted-foreground">
        {title}
      </p>
      <p className="mt-1 text-2xl font-semibold tabular-nums text-gray-900">
        {value}
      </p>
      {hint ? (
        <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>
      ) : null}
    </>
  );

  // A tile with nobody behind it should not invite a click that opens an empty
  // list, so the drill-down is only offered when there is something to show.
  // This is the one thing the email card has no equivalent of, so it is added
  // below the shared shape rather than changing it.
  if (!onSelect || !value) {
    return (
      <div className="rounded-xl border border-record-detail-border bg-white p-4">
        {body}
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={onSelect}
      className="rounded-xl border border-record-detail-border bg-white p-4 text-left w-full transition hover:border-gray-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-gray-900"
    >
      {body}
      <p className="mt-2 text-xs font-medium text-gray-900 underline underline-offset-2">
        See who
      </p>
    </button>
  );
}
