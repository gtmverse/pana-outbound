// @ts-nocheck
import { useEffect, useState } from "react";
import useSWR from "swr";
import { Info } from "lucide-react";
import { apiClient } from "@/lib/apiClient";
import { InlineLoader } from "@/components/ui/loader";
import {
  SettingsEntityTableShell,
  SettingsEntityTableHead,
  SettingsEntityTableCell,
  SettingsEntityEmptyRow,
} from "@/components/settings/settings-entity-ui";
import { TableBody, TableHeader, TableRow } from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { SettingsListPagination } from "@/components/settings/settings-list-pagination";
import {
  DEFAULT_PAGE_SIZE,
  PAGE_SIZE_OPTIONS,
} from "@/components/ui/table-list-pagination";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

const PREVIEW_LIMIT = 5;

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

function formatWhen(iso) {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString(undefined, {
      dateStyle: "medium",
      timeStyle: "short",
    });
  } catch {
    return iso;
  }
}

function SendsViewToggle({ value, onChange, upcomingCount, sentCount }) {
  const options = [
    { id: "upcoming", label: "Upcoming", count: upcomingCount },
    { id: "recent", label: "Recently sent", count: sentCount },
  ];

  return (
    <div
      className="inline-flex w-full rounded-lg border bg-muted/50 p-0.5 sm:w-auto"
      role="group"
      aria-label="Send activity view"
    >
      {options.map((opt) => {
        const active = value === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(opt.id)}
            className={cn(
              "inline-flex flex-1 items-center justify-center gap-2 rounded-md px-3 py-1.5 text-sm font-medium transition-colors sm:flex-none",
              active
                ? "bg-background text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <span>{opt.label}</span>
            <span
              className={cn(
                "rounded-full px-1.5 py-0.5 text-[11px] font-semibold tabular-nums leading-none",
                active
                  ? "bg-muted text-foreground"
                  : "bg-muted/70 text-muted-foreground",
              )}
            >
              {opt.count}
            </span>
          </button>
        );
      })}
    </div>
  );
}

function UpcomingRows({ rows, emptyMessage }) {
  return (
    <SettingsEntityTableShell className="border-0 shadow-none">
      <TableHeader>
        <TableRow>
          <SettingsEntityTableHead>When</SettingsEntityTableHead>
          <SettingsEntityTableHead>Lead</SettingsEntityTableHead>
          <SettingsEntityTableHead>Step</SettingsEntityTableHead>
          <SettingsEntityTableHead>Subject</SettingsEntityTableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.length === 0 ? (
          <SettingsEntityEmptyRow colSpan={4} message={emptyMessage} />
        ) : (
          rows.map((row) => (
            <TableRow key={row.enrollment_id}>
              <SettingsEntityTableCell className="whitespace-nowrap text-sm">
                {formatWhen(row.next_send_at)}
              </SettingsEntityTableCell>
              <SettingsEntityTableCell>
                <div className="min-w-0">
                  <p className="truncate font-medium">
                    {row.lead_name || "—"}
                  </p>
                  <p className="truncate text-xs text-muted-foreground">
                    {row.lead_email || ""}
                  </p>
                </div>
              </SettingsEntityTableCell>
              <SettingsEntityTableCell>
                {row.step_order ?? "—"}
              </SettingsEntityTableCell>
              <SettingsEntityTableCell className="max-w-[240px] truncate">
                {row.subject || "—"}
              </SettingsEntityTableCell>
            </TableRow>
          ))
        )}
      </TableBody>
    </SettingsEntityTableShell>
  );
}

function RecentRows({ rows, emptyMessage }) {
  return (
    <SettingsEntityTableShell className="border-0 shadow-none">
      <TableHeader>
        <TableRow>
          <SettingsEntityTableHead>Sent</SettingsEntityTableHead>
          <SettingsEntityTableHead>Lead</SettingsEntityTableHead>
          <SettingsEntityTableHead>Step</SettingsEntityTableHead>
          <SettingsEntityTableHead>Subject</SettingsEntityTableHead>
          <SettingsEntityTableHead>Engagement</SettingsEntityTableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.length === 0 ? (
          <SettingsEntityEmptyRow colSpan={5} message={emptyMessage} />
        ) : (
          rows.map((row) => (
            <TableRow key={row.log_id}>
              <SettingsEntityTableCell className="whitespace-nowrap text-sm">
                {formatWhen(row.sent_at)}
              </SettingsEntityTableCell>
              <SettingsEntityTableCell>
                <div className="min-w-0">
                  <p className="truncate font-medium">
                    {row.lead_name || "—"}
                  </p>
                  <p className="truncate text-xs text-muted-foreground">
                    {row.lead_email || ""}
                  </p>
                </div>
              </SettingsEntityTableCell>
              <SettingsEntityTableCell>
                {row.step_order ?? "—"}
              </SettingsEntityTableCell>
              <SettingsEntityTableCell className="max-w-[240px] truncate">
                {row.subject || "—"}
              </SettingsEntityTableCell>
              <SettingsEntityTableCell className="text-xs text-muted-foreground">
                {[
                  row.bounced
                    ? row.bounce_type === "soft"
                      ? "Soft bounce"
                      : "Bounced"
                    : null,
                  row.opened ? "Opened" : null,
                  row.clicked ? "Clicked" : null,
                ]
                  .filter(Boolean)
                  .join(" · ") || "—"}
              </SettingsEntityTableCell>
            </TableRow>
          ))
        )}
      </TableBody>
    </SettingsEntityTableShell>
  );
}

function SendActivityModal({
  open,
  onOpenChange,
  workspaceId,
  sequenceId,
  kind,
}) {
  const isUpcoming = kind === "upcoming";
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);

  useEffect(() => {
    if (open) setPage(1);
  }, [open, kind]);

  const offset = (page - 1) * pageSize;
  const { data, isLoading, isValidating, error } = useSWR(
    open && workspaceId && sequenceId
      ? ["seq-send-activity", workspaceId, sequenceId, kind, page, pageSize]
      : null,
    ([, wsId, seqId, activityKind, pageNum]) =>
      apiClient.getSequenceSendActivity(wsId, seqId, {
        kind: activityKind === "upcoming" ? "upcoming" : "recent",
        limit: pageSize,
        offset: (pageNum - 1) * pageSize,
      }),
  );

  const dataMatchesPage =
    data != null &&
    (data.offset == null || Number(data.offset) === offset);
  const rows = dataMatchesPage ? data?.results || [] : [];
  const total = data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const rangeStart = total === 0 || !dataMatchesPage ? 0 : offset + 1;
  const rangeEnd = !dataMatchesPage
    ? 0
    : Math.min(offset + rows.length, total);
  const showLoader = (isLoading || isValidating) && !dataMatchesPage;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[85vh] max-w-3xl flex-col gap-0 overflow-hidden p-0">
        <DialogHeader className="border-b px-6 py-4 text-left">
          <DialogTitle>
            {isUpcoming ? "All upcoming sends" : "All recently sent"}
          </DialogTitle>
          <DialogDescription>
            {showLoader
              ? "Loading…"
              : error
                ? "Could not load send activity."
                : `${total} total · page ${page} of ${totalPages}`}
          </DialogDescription>
        </DialogHeader>
        <div className="min-h-0 flex-1 overflow-auto px-2 pb-2 sm:px-4">
          {showLoader ? (
            <div className="py-10">
              <InlineLoader />
            </div>
          ) : error ? (
            <p className="px-4 py-8 text-sm text-muted-foreground">
              Unable to load details right now.
            </p>
          ) : isUpcoming ? (
            <UpcomingRows
              rows={rows}
              emptyMessage="No upcoming sends."
            />
          ) : (
            <RecentRows rows={rows} emptyMessage="No sends yet." />
          )}
        </div>
        {total > PAGE_SIZE_OPTIONS[0] ? (
          <div className="border-t px-4 py-2">
            <SettingsListPagination
              rangeStart={rangeStart || offset + 1}
              rangeEnd={
                rangeEnd || Math.min(offset + pageSize, total)
              }
              totalCount={total}
              currentPage={page}
              totalPages={totalPages}
              onPageChange={setPage}
              pageSize={pageSize}
              onPageSizeChange={(size) => {
                setPageSize(size);
                setPage(1);
              }}
              itemLabel="send"
            />
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function SendActivityCard({
  workspaceId,
  sequenceId,
  upcoming,
  upcomingTotal,
  recentlySent,
  recentlySentTotal,
  dailyCapacity,
}) {
  const [sendsView, setSendsView] = useState("upcoming");
  const [modalOpen, setModalOpen] = useState(false);
  const showUpcoming = sendsView === "upcoming";
  const previewRows = showUpcoming ? upcoming : recentlySent;
  const total = showUpcoming ? upcomingTotal : recentlySentTotal;
  const hasMore = total > previewRows.length;

  return (
    <>
      <div className="overflow-hidden rounded-xl border bg-card">
        <div className="flex flex-wrap items-center gap-2 border-b px-4 py-3">
          <div className="flex items-center gap-1.5">
            <h2 className="text-base font-semibold text-gray-900">
              Send activity
            </h2>
            <TooltipProvider delayDuration={200}>
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    className="inline-flex text-muted-foreground hover:text-foreground"
                    aria-label={
                      showUpcoming
                        ? "About upcoming sends"
                        : "About recently sent"
                    }
                  >
                    <Info className="h-4 w-4" />
                  </button>
                </TooltipTrigger>
                <TooltipContent
                  side="top"
                  className="max-w-xs text-xs leading-relaxed"
                >
                  {showUpcoming
                    ? `Next scheduled emails, paced by your mailbox daily limit${dailyCapacity ? ` (${dailyCapacity}/day)` : ""}. Pause → change senders or schedule → Activate to rebalance this queue.`
                    : "Latest emails that actually went out from this campaign."}
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>
          </div>
          <div className="w-full sm:ml-auto sm:w-auto">
            <SendsViewToggle
              value={sendsView}
              onChange={setSendsView}
              upcomingCount={upcomingTotal}
              sentCount={recentlySentTotal}
            />
          </div>
        </div>

        <div className="px-1 sm:px-2">
          {showUpcoming ? (
            <UpcomingRows
              rows={previewRows}
              emptyMessage="No upcoming sends. Enroll leads and Activate the sequence."
            />
          ) : (
            <RecentRows
              rows={previewRows}
              emptyMessage="No sends yet. Activate the sequence and keep workers running."
            />
          )}
        </div>

        {hasMore ? (
          <div className="border-t px-4 py-3 text-center">
            <button
              type="button"
              className="text-sm font-medium text-foreground underline-offset-4 hover:underline"
              onClick={() => setModalOpen(true)}
            >
              {showUpcoming
                ? `See all upcoming sends (${total})`
                : `See all recently sent (${total})`}
            </button>
          </div>
        ) : null}
      </div>

      <SendActivityModal
        open={modalOpen}
        onOpenChange={setModalOpen}
        workspaceId={workspaceId}
        sequenceId={sequenceId}
        kind={sendsView}
      />
    </>
  );
}

export function SequenceAnalyticsPanel({ workspaceId, sequenceId }) {
  const { data, isLoading, error } = useSWR(
    workspaceId && sequenceId
      ? `email-sequence-analytics-${workspaceId}-${sequenceId}`
      : null,
    () => apiClient.getEmailSequenceAnalytics(workspaceId, sequenceId),
    { refreshInterval: 30000 },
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

  const sends = data.sends || {};
  const enrollments = data.enrollments || {};
  const funnel = data.funnel || {};
  const steps = data.steps || [];
  const upcoming = (data.upcoming || []).slice(0, PREVIEW_LIMIT);
  const recentlySent = (data.recently_sent || []).slice(0, PREVIEW_LIMIT);
  const upcomingTotal =
    data.upcoming_total ?? (data.upcoming || []).length;
  const recentlySentTotal =
    data.recently_sent_total ?? (data.recently_sent || []).length;
  const dailyCapacity = data.schedule?.daily_capacity;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div>
        <h2 className="text-base font-semibold text-gray-900">Pipeline</h2>
        <p className="text-sm text-muted-foreground">
          How many people are in the sequence, waiting on a step, or finished.
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCard
          label="In campaign"
          value={funnel.enrolled ?? enrollments.total ?? 0}
        />
        <MetricCard
          label="In sequence"
          value={funnel.in_sequence ?? 0}
          hint={`${funnel.active ?? 0} active · ${funnel.paused ?? 0} paused`}
        />
        <MetricCard
          label="Pending next email"
          value={funnel.pending_sends ?? funnel.active ?? 0}
          hint="Active leads waiting for their next step"
        />
        <MetricCard
          label="Completed"
          value={funnel.completed ?? enrollments.completed ?? 0}
          hint={`${funnel.finished ?? 0} finished (incl. replied / unsubscribed / bounced)`}
        />
      </div>

      <div>
        <h2 className="text-base font-semibold text-gray-900">Engagement</h2>
        <p className="text-sm text-muted-foreground">
          Opens and clicks from tracking. Replies and hard bounces stop further
          steps for that lead.
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <MetricCard label="Sent" value={sends.sent ?? 0} />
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
        <MetricCard
          label="Bounced"
          value={enrollments.bounced ?? sends.hard_bounced ?? 0}
          hint={`${sends.bounce_rate ?? 0}% hard bounce rate`}
        />
        <MetricCard
          label="Stopped"
          value={
            (enrollments.replied ?? 0) +
            (enrollments.unsubscribed ?? 0) +
            (enrollments.bounced ?? 0)
          }
          hint={`${enrollments.replied ?? 0} replied · ${enrollments.unsubscribed ?? 0} unsubscribed · ${enrollments.bounced ?? 0} bounced`}
        />
      </div>

      <div>
        <h3 className="mb-2 text-sm font-semibold text-gray-900">
          Per step funnel
        </h3>
        <p className="mb-3 text-xs text-muted-foreground">
          Passed = received this email. Due = on this step and send time has
          arrived (or overdue). Later = on this step but scheduled after mailbox
          capacity / send window. Yet to reach = still earlier in the sequence.
          {dailyCapacity != null ? (
            <> Daily capacity across mailboxes: {dailyCapacity}.</>
          ) : null}
        </p>
        <SettingsEntityTableShell>
          <TableHeader>
            <TableRow>
              <SettingsEntityTableHead>Step</SettingsEntityTableHead>
              <SettingsEntityTableHead>Subject</SettingsEntityTableHead>
              <SettingsEntityTableHead>Passed</SettingsEntityTableHead>
              <SettingsEntityTableHead>Due</SettingsEntityTableHead>
              <SettingsEntityTableHead>Later</SettingsEntityTableHead>
              <SettingsEntityTableHead>Yet to reach</SettingsEntityTableHead>
              <SettingsEntityTableHead>Opened</SettingsEntityTableHead>
              <SettingsEntityTableHead>Clicked</SettingsEntityTableHead>
              <SettingsEntityTableHead>Replied</SettingsEntityTableHead>
              <SettingsEntityTableHead>Bounced</SettingsEntityTableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {steps.length === 0 ? (
              <SettingsEntityEmptyRow
                colSpan={10}
                message="No steps yet. Add emails in the Sequence tab."
              />
            ) : (
              steps.map((step) => (
                <TableRow key={step.step_id}>
                  <SettingsEntityTableCell>
                    {step.step_order}
                  </SettingsEntityTableCell>
                  <SettingsEntityTableCell>
                    {step.subject || "—"}
                  </SettingsEntityTableCell>
                  <SettingsEntityTableCell>
                    {step.passed ?? step.sent ?? 0}
                  </SettingsEntityTableCell>
                  <SettingsEntityTableCell>
                    <span
                      className={
                        (step.waiting_due ?? 0) > 0
                          ? "font-medium text-amber-700"
                          : undefined
                      }
                    >
                      {step.waiting_due ?? 0}
                    </span>
                  </SettingsEntityTableCell>
                  <SettingsEntityTableCell>
                    <div>
                      {step.waiting_scheduled ?? Math.max(0, (step.waiting ?? 0) - (step.waiting_due ?? 0))}
                    </div>
                    {step.next_send_at && (step.waiting_scheduled ?? 0) > 0 ? (
                      <p className="text-[10px] text-muted-foreground leading-snug">
                        next{" "}
                        {new Date(step.next_send_at).toLocaleString(undefined, {
                          month: "short",
                          day: "numeric",
                          hour: "numeric",
                          minute: "2-digit",
                        })}
                      </p>
                    ) : null}
                  </SettingsEntityTableCell>
                  <SettingsEntityTableCell>
                    {step.yet_to_reach ?? 0}
                  </SettingsEntityTableCell>
                  <SettingsEntityTableCell>
                    {step.opened}
                    <span className="ml-1 text-xs text-muted-foreground">
                      ({step.open_rate}%)
                    </span>
                  </SettingsEntityTableCell>
                  <SettingsEntityTableCell>
                    {step.clicked}
                    <span className="ml-1 text-xs text-muted-foreground">
                      ({step.click_rate}%)
                    </span>
                  </SettingsEntityTableCell>
                  <SettingsEntityTableCell>
                    {step.replied}
                  </SettingsEntityTableCell>
                  <SettingsEntityTableCell>
                    {step.bounced ?? 0}
                  </SettingsEntityTableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </SettingsEntityTableShell>
      </div>

      <SendActivityCard
        workspaceId={workspaceId}
        sequenceId={sequenceId}
        upcoming={upcoming}
        upcomingTotal={upcomingTotal}
        recentlySent={recentlySent}
        recentlySentTotal={recentlySentTotal}
        dailyCapacity={dailyCapacity}
      />
    </div>
  );
}
