import { useEffect, useState } from "react";
import useSWR, { useSWRConfig } from "swr";
import { Loader2 } from "lucide-react";
import toast from "react-hot-toast";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import apiClient from "@/lib/apiClient";
import type { LeadImportEnrichmentStatus } from "@/lib/lead-import-fields";
import { cn } from "@/lib/utils";

interface BulkEnrichDialogProps {
  open: boolean;
  onClose: () => void;
  workspaceId: string;
  leadIds: string[];
  /** Called once every queued lead has finished (refresh the table). */
  onDone?: () => void;
}

type Run = {
  queued_count: number;
  skipped_count: number;
  lead_ids: string[];
  started_at: string;
  credits_per_lead: string;
};

function formatCredits(raw: string | number | undefined | null): string {
  const n = typeof raw === "number" ? raw : Number.parseFloat(String(raw ?? ""));
  if (!Number.isFinite(n)) return "0";
  return Math.max(0, Math.round(n)).toLocaleString();
}

function creditsLabel(raw: string | number | undefined | null): string {
  const text = formatCredits(raw);
  return `${text} ${text === "1" ? "credit" : "credits"}`;
}

function leadsLabel(n: number): string {
  return `${n} ${n === 1 ? "lead" : "leads"}`;
}

/**
 * Enrich the selected leads in the background (same as each row's Enrich),
 * charging the workspace's product credits. Confirm shows the estimate; the
 * running view polls progress and the net credits consumed.
 */
export default function BulkEnrichDialog({
  open,
  onClose,
  workspaceId,
  leadIds,
  onDone,
}: BulkEnrichDialogProps) {
  const { mutate } = useSWRConfig();
  const [starting, setStarting] = useState(false);
  const [run, setRun] = useState<Run | null>(null);

  useEffect(() => {
    if (open) {
      setRun(null);
      setStarting(false);
    }
  }, [open]);

  const { data: pricing } = useSWR(
    open && workspaceId ? ["bulk-enrich-pricing", workspaceId] : null,
    () => apiClient.get(`/v1/${workspaceId}/leads/bulk-enrich/`),
  );
  const { data: creditBalance } = useSWR(
    open && workspaceId ? ["workspace-credits", workspaceId] : null,
    () => apiClient.getWorkspaceCreditBalance(workspaceId),
  );

  const { data: runStatus } = useSWR<LeadImportEnrichmentStatus>(
    open && run && run.lead_ids.length > 0
      ? ["bulk-enrich-status", workspaceId, run.started_at]
      : null,
    () =>
      apiClient.post(`/v1/${workspaceId}/leads/bulk-enrich/status/`, {
        lead_ids: run?.lead_ids ?? [],
        since: run?.started_at,
      }),
    { refreshInterval: (latest) => (latest && latest.pending === 0 ? 0 : 3000) },
  );
  const done = Boolean(run && (run.lead_ids.length === 0 || runStatus?.pending === 0));

  useEffect(() => {
    if (!done || !run || run.lead_ids.length === 0) return;
    mutate(["workspace-credits", workspaceId]);
    onDone?.();
    // onDone is a fresh closure each render; run once per finished run.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [done, run?.started_at, workspaceId, mutate]);

  const selected = leadIds.length;
  const maxLeads = Number(pricing?.max_leads ?? 500);
  const perLead = Number.parseFloat(String(pricing?.credits_per_lead ?? ""));
  const billed = Number.isFinite(perLead) && perLead > 0;
  const estimate = billed ? perLead * selected : 0;
  const balance = Number.parseFloat(String(creditBalance?.balance ?? ""));
  const balanceKnown = Number.isFinite(balance);
  const short = billed && balanceKnown && estimate > balance;
  const tooMany = selected > maxLeads;

  const start = async () => {
    if (!workspaceId || selected === 0 || starting || tooMany) return;
    setStarting(true);
    try {
      const res = (await apiClient.post(`/v1/${workspaceId}/leads/bulk-enrich/`, {
        lead_ids: leadIds,
      })) as Run;
      setRun(res);
      if (res.queued_count === 0) {
        toast.error("None of the selected leads have enough details to enrich.");
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to start enrichment");
    } finally {
      setStarting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => (!next && !starting ? onClose() : null)}>
      <DialogContent className="gap-0 p-0 overflow-hidden sm:max-w-[440px]">
        <DialogHeader className="px-6 pt-6 pb-0 space-y-1">
          <DialogTitle className="text-base font-semibold tracking-tight">
            {run ? (done ? "Enrichment complete" : "Enriching leads") : `Enrich ${leadsLabel(selected)}`}
          </DialogTitle>
          {!run ? (
            <DialogDescription className="text-sm text-muted-foreground">
              Looks up each lead in Apollo and fills in missing details such as
              email, phone, job title and company info. Runs in the background.
            </DialogDescription>
          ) : null}
        </DialogHeader>

        <div className="px-6 py-5 text-sm">
          {!run ? (
            <div className="rounded-md border border-gray-200 bg-gray-50 p-3 space-y-1.5 text-xs">
              {billed ? (
                <dl className="grid grid-cols-2 gap-x-3 gap-y-1">
                  <dt className="text-muted-foreground">Cost per lead</dt>
                  <dd className="text-right text-gray-900 tabular-nums">
                    {creditsLabel(perLead)}
                  </dd>
                  <dt className="text-muted-foreground">Estimated total</dt>
                  <dd className="text-right font-medium text-gray-900 tabular-nums">
                    up to {creditsLabel(estimate)}
                  </dd>
                  <dt className="text-muted-foreground">Your balance</dt>
                  <dd className="text-right text-gray-900 tabular-nums">
                    {balanceKnown ? creditsLabel(balance) : "…"}
                  </dd>
                </dl>
              ) : pricing ? (
                <p className="text-muted-foreground">
                  Enrichment isn&apos;t billed in product credits for this workspace.
                </p>
              ) : (
                <p className="flex items-center gap-1.5 text-muted-foreground">
                  <Loader2 className="h-3 w-3 animate-spin" /> Loading cost…
                </p>
              )}
              {billed ? (
                <p className={cn(short ? "text-amber-700" : "text-muted-foreground")}>
                  {short
                    ? "Not enough credits for every lead; leads past your balance are skipped."
                    : "Uses your product credits. Leads already enriched before aren't charged again."}
                </p>
              ) : null}
              {tooMany ? (
                <p className="text-red-700">
                  Select at most {maxLeads} leads at a time.
                </p>
              ) : null}
            </div>
          ) : (
            <div className="rounded-md border border-gray-200 bg-gray-50 p-3 space-y-2">
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs font-medium text-gray-900">Progress</span>
                <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  {!done ? <Loader2 className="h-3 w-3 animate-spin shrink-0" /> : null}
                  {runStatus
                    ? `${runStatus.completed} of ${runStatus.total} done · ${runStatus.enriched} enriched`
                    : `Enriching ${leadsLabel(run.queued_count)}…`}
                </span>
              </div>
              <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
                <dt className="text-muted-foreground">
                  {done ? "Net credits consumed" : "Credits consumed so far"}
                </dt>
                <dd className="text-right font-medium text-gray-900 tabular-nums">
                  {creditsLabel(runStatus?.credits_consumed ?? 0)}
                </dd>
                <dt className="text-muted-foreground">Remaining balance</dt>
                <dd className="text-right text-gray-900 tabular-nums">
                  {creditsLabel(runStatus?.balance ?? creditBalance?.balance)}
                </dd>
              </dl>
              {run.skipped_count > 0 ? (
                <p className="text-xs text-muted-foreground">
                  {leadsLabel(run.skipped_count)} skipped: need an email, LinkedIn URL,
                  or name + company.
                </p>
              ) : null}
              {runStatus && runStatus.failed - runStatus.insufficient_credits > 0 ? (
                <p className="text-xs text-muted-foreground">
                  No match found for {leadsLabel(runStatus.failed - runStatus.insufficient_credits)}.
                </p>
              ) : null}
              {runStatus?.insufficient_credits ? (
                <p className="text-xs text-amber-700">
                  {leadsLabel(runStatus.insufficient_credits)} skipped: not enough credits.
                </p>
              ) : null}
              {!done ? (
                <p className="text-xs text-muted-foreground">
                  You can close this window; enrichment keeps running.
                </p>
              ) : null}
            </div>
          )}
        </div>

        <DialogFooter className="px-6 py-4 border-t border-gray-100 bg-gray-50/50 sm:justify-between">
          {!run ? (
            <>
              <Button variant="ghost" size="sm" onClick={onClose} disabled={starting}>
                Cancel
              </Button>
              <Button
                size="sm"
                onClick={start}
                disabled={starting || selected === 0 || tooMany || !pricing}
              >
                {starting ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
                    Starting…
                  </>
                ) : (
                  `Enrich ${leadsLabel(selected)}`
                )}
              </Button>
            </>
          ) : (
            <Button size="sm" className="ml-auto" onClick={onClose}>
              {done ? "Done" : "Close"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
