// @ts-nocheck
import { useMemo, useState } from "react";
import useSWR from "swr";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import MainLayout from "@/components/main-layout";
import { InlineLoader } from "@/components/ui/loader";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { apiClient } from "@/lib/apiClient";
import { workspacePath } from "@/lib/workspacePath";
import {
  SettingsEntityPageHeader,
  SettingsEntityTableShell,
  SettingsEntityTableHead,
  SettingsEntityTableCell,
  SettingsEntityEmptyRow,
  formatSettingsDateTime,
} from "@/components/settings/settings-entity-ui";
import { TableBody, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import {
  EmailCampaignsDisabledRedirect,
  useEmailCampaignsGate,
} from "@/lib/useEmailCampaignsGate";
import { useWorkspaceBilling } from "@/lib/useWorkspaceBilling";
import { PlanUpgradePanel } from "@/components/billing/PlanUpgradePanel";

function StatusPill({ status }) {
  const colors = {
    sent: "bg-emerald-50 text-emerald-700",
    failed: "bg-red-50 text-red-700",
    skipped: "bg-gray-100 text-gray-600",
    queued: "bg-blue-50 text-blue-700",
  };
  return (
    <span
      className={cn(
        "inline-flex rounded-full px-2 py-0.5 text-xs font-medium capitalize",
        colors[status] || colors.queued,
      )}
    >
      {status}
    </span>
  );
}

// Sends without a sequence (registration confirmations, lead triggers, …)
// otherwise show "—" in the Sequence column, which hides what they were.
const SOURCE_LABELS = {
  campaign: "Broadcast",
  event_trigger: "Event email (e.g. registration)",
  lead_trigger: "Lead email",
  form_auto_reply: "Form auto-reply",
  connection_follow_up: "Connection follow-up",
  mailbox_test: "Mailbox test",
  manual_reply: "Manual reply",
};

function YesNo({ value }) {
  return value ? (
    <span className="text-emerald-700">Yes</span>
  ) : (
    <span className="text-muted-foreground">—</span>
  );
}

export default function EmailSendLogsPage() {
  const { data: userProfile } = useSWR("user-profile", () => apiClient.getMe());
  const workspaceId = userProfile?.active_workspace?.id;
  const campaignsEnabled = useEmailCampaignsGate(workspaceId);
  const {
    billingLoaded,
    hasEmailCampaigns,
    isLoading: billingLoading,
  } = useWorkspaceBilling(workspaceId);
  const [sequenceId, setSequenceId] = useState("all");
  const [opened, setOpened] = useState("all");
  const [clicked, setClicked] = useState("all");

  const { data: sequencesData } = useSWR(
    campaignsEnabled && workspaceId ? `email-sequences-${workspaceId}` : null,
    () => apiClient.getEmailSequences(workspaceId),
  );
  const sequences = sequencesData?.results || sequencesData || [];

  const logParams = useMemo(() => {
    const params = {};
    if (sequenceId && sequenceId !== "all") params.sequence_id = sequenceId;
    if (opened === "true" || opened === "false") params.opened = opened;
    if (clicked === "true" || clicked === "false") params.clicked = clicked;
    return params;
  }, [sequenceId, opened, clicked]);

  const { data, isLoading } = useSWR(
    campaignsEnabled && workspaceId
      ? `email-send-logs-${workspaceId}-${JSON.stringify(logParams)}`
      : null,
    () => apiClient.getEmailSendLogs(workspaceId, logParams),
  );

  const logs = data?.results || data || [];

  if (!campaignsEnabled) {
    return (
      <MainLayout>
        <EmailCampaignsDisabledRedirect workspaceId={workspaceId} />
      </MainLayout>
    );
  }

  if (!workspaceId || (billingLoading && !billingLoaded)) {
    return (
      <MainLayout>
        <InlineLoader />
      </MainLayout>
    );
  }

  if (billingLoaded && !hasEmailCampaigns()) {
    return (
      <MainLayout>
        <PlanUpgradePanel
          workspaceId={workspaceId}
          title="Campaigns"
          description="Campaigns are available on Team plans. Upgrade to connect your mailbox and send outreach."
        />
      </MainLayout>
    );
  }

  return (
    <MainLayout>
      <div className="space-y-6 p-6 max-w-6xl mx-auto">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon" asChild>
            <Link href={workspacePath(workspaceId, "/email-campaigns")}>
              <ArrowLeft className="h-4 w-4" />
            </Link>
          </Button>
          <SettingsEntityPageHeader
            title="Send logs"
            subtitle="Delivery, opens, and clicks for sequence campaign emails."
          />
        </div>

        <div className="flex flex-wrap gap-3">
          <Select value={sequenceId} onValueChange={setSequenceId}>
            <SelectTrigger className="w-[220px]">
              <SelectValue placeholder="Sequence" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All sequences</SelectItem>
              {sequences.map((s) => (
                <SelectItem key={s.id} value={String(s.id)}>
                  {s.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={opened} onValueChange={setOpened}>
            <SelectTrigger className="w-[140px]">
              <SelectValue placeholder="Opened" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Opened: all</SelectItem>
              <SelectItem value="true">Opened</SelectItem>
              <SelectItem value="false">Not opened</SelectItem>
            </SelectContent>
          </Select>
          <Select value={clicked} onValueChange={setClicked}>
            <SelectTrigger className="w-[140px]">
              <SelectValue placeholder="Clicked" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Clicked: all</SelectItem>
              <SelectItem value="true">Clicked</SelectItem>
              <SelectItem value="false">Not clicked</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <SettingsEntityTableShell>
          <TableHeader>
            <TableRow>
              <SettingsEntityTableHead>Recipient</SettingsEntityTableHead>
              <SettingsEntityTableHead>Sequence</SettingsEntityTableHead>
              <SettingsEntityTableHead>Status</SettingsEntityTableHead>
              <SettingsEntityTableHead>Opened</SettingsEntityTableHead>
              <SettingsEntityTableHead>Clicked</SettingsEntityTableHead>
              <SettingsEntityTableHead>Replied</SettingsEntityTableHead>
              <SettingsEntityTableHead>Sent at</SettingsEntityTableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading ? (
              <SettingsEntityEmptyRow colSpan={7} message="Loading..." />
            ) : logs.length === 0 ? (
              <SettingsEntityEmptyRow colSpan={7} message="No sends yet." />
            ) : (
              logs.map((log) => (
                <TableRow key={log.id}>
                  <SettingsEntityTableCell>
                    {log.recipient_email}
                  </SettingsEntityTableCell>
                  <SettingsEntityTableCell>
                    {log.sequence_name || SOURCE_LABELS[log.source] || "—"}
                    {log.step_order != null ? (
                      <span className="ml-1 text-xs text-muted-foreground">
                        · step {log.step_order}
                      </span>
                    ) : null}
                  </SettingsEntityTableCell>
                  <SettingsEntityTableCell>
                    <StatusPill status={log.status} />
                    {(log.status === "failed" || log.status === "skipped") &&
                    log.error_message ? (
                      <p
                        className={cn(
                          "mt-1 max-w-xs text-xs",
                          log.status === "failed" ? "text-red-700" : "text-gray-600",
                        )}
                      >
                        {log.error_message}
                      </p>
                    ) : null}
                  </SettingsEntityTableCell>
                  <SettingsEntityTableCell>
                    <YesNo value={log.opened_at} />
                  </SettingsEntityTableCell>
                  <SettingsEntityTableCell>
                    <YesNo value={log.clicked_at} />
                  </SettingsEntityTableCell>
                  <SettingsEntityTableCell>
                    <YesNo value={log.replied_at} />
                  </SettingsEntityTableCell>
                  <SettingsEntityTableCell>
                    {formatSettingsDateTime(log.sent_at || log.created_at)}
                  </SettingsEntityTableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </SettingsEntityTableShell>
      </div>
    </MainLayout>
  );
}

EmailSendLogsPage.getLayout = function getLayout(page) {
  return page;
};
