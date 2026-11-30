// @ts-nocheck
import { useState } from "react";
import useSWR from "swr";
import Link from "next/link";
import { AlertTriangle, Mail } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { MailboxIntegrationsSection } from "@/components/integrations/MailboxIntegrationsSection";
import { apiClient } from "@/lib/apiClient";
import { workspacePath } from "@/lib/workspacePath";
import { cn } from "@/lib/utils";

/**
 * Amber banner when the workspace has no connected mailbox.
 * Customer-facing emails (auto-reply, lead/event triggers, follow-ups) need one.
 */
export function MailboxRequiredBanner({
  workspaceId,
  className,
  title = "No mailbox connected",
  description = "Customer emails are sent from your workspace mailbox. Connect Gmail, Outlook, or SMTP so these messages can be delivered.",
  /** When false, always hide (e.g. feature toggle off). */
  showWhen = true,
  canManage = true,
  /** Prefer inline Sheet connect; also link to Integrations. */
  allowInlineConnect = true,
}) {
  const [sheetOpen, setSheetOpen] = useState(false);
  const swrKey = workspaceId ? `mailbox-connections-${workspaceId}` : null;
  const { data: mailboxes, isLoading } = useSWR(swrKey, () =>
    apiClient.getMailboxConnections(workspaceId),
  );

  const list = Array.isArray(mailboxes)
    ? mailboxes
    : mailboxes?.results || [];
  const connectedCount = list.filter((m) => m?.status === "connected").length;
  const activeCount = list.filter((m) => m?.status !== "disconnected").length;

  if (!showWhen || !workspaceId || isLoading || connectedCount > 0) {
    return null;
  }

  const needsReconnect = activeCount > 0;
  const bannerTitle = needsReconnect
    ? "Mailbox needs reconnect"
    : title;
  const bannerDescription = needsReconnect
    ? "A mailbox is connected but cannot send right now. Reconnect Gmail or Outlook, or fix SMTP credentials under Integrations."
    : description;

  const integrationsHref = workspacePath(workspaceId, "/settings/integrations");

  return (
    <>
      <div
        className={cn(
          "flex flex-col gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 sm:flex-row sm:items-start sm:justify-between",
          className,
        )}
        role="status"
      >
        <div className="flex gap-2.5 min-w-0">
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700 mt-0.5" />
          <div className="min-w-0 space-y-0.5">
            <p className="text-sm font-medium text-amber-950">{bannerTitle}</p>
            <p className="text-xs text-amber-900/90">{bannerDescription}</p>
          </div>
        </div>
        {canManage ? (
          <div className="flex flex-wrap items-center gap-2 shrink-0 sm:pt-0.5">
            {allowInlineConnect ? (
              <Button
                type="button"
                size="sm"
                className="gap-1.5"
                onClick={() => setSheetOpen(true)}
              >
                <Mail className="h-3.5 w-3.5" />
                Connect mailbox
              </Button>
            ) : null}
            <Button type="button" size="sm" variant="outline" asChild>
              <Link href={integrationsHref}>
                {needsReconnect ? "Fix in Integrations" : "Open Integrations"}
              </Link>
            </Button>
          </div>
        ) : (
          <Button type="button" size="sm" variant="outline" asChild>
            <Link href={integrationsHref}>View Integrations</Link>
          </Button>
        )}
      </div>

      {allowInlineConnect && canManage ? (
        <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
          <SheetContent className="w-full sm:max-w-lg overflow-y-auto">
            <SheetHeader>
              <SheetTitle>Connect a mailbox</SheetTitle>
              <SheetDescription>
                Customer emails are sent from a connected Gmail, Outlook, or SMTP
                mailbox.
              </SheetDescription>
            </SheetHeader>
            <div className="mt-6">
              <MailboxIntegrationsSection
                workspaceId={workspaceId}
                canManage={canManage}
                compact
              />
            </div>
          </SheetContent>
        </Sheet>
      ) : null}
    </>
  );
}

/** Hook-friendly check used by parents that need the boolean. */
export function useHasConnectedMailbox(workspaceId) {
  const swrKey = workspaceId ? `mailbox-connections-${workspaceId}` : null;
  const { data: mailboxes, isLoading } = useSWR(swrKey, () =>
    apiClient.getMailboxConnections(workspaceId),
  );
  const list = Array.isArray(mailboxes)
    ? mailboxes
    : mailboxes?.results || [];
  const connectedCount = list.filter((m) => m?.status === "connected").length;
  return {
    hasConnectedMailbox: connectedCount > 0,
    connectedCount,
    isLoading,
  };
}
