import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/router";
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
import { Input } from "@/components/ui/input";
import { Loader2, AlertTriangle } from "lucide-react";
import apiClient from "@/lib/apiClient";
import { workspacePath } from "@/lib/workspacePath";
import Link from "next/link";
import { mutate as globalMutate } from "swr";

type Blocker = {
  type: string;
  message?: string;
  action_url?: string;
  scheduled_for?: string;
};

type Eligibility = {
  eligible: boolean;
  blockers: Blocker[];
  warnings: string[];
  already_scheduled?: boolean;
  scheduled_for?: string | null;
  summary?: {
    member_count?: number;
    pending_invite_count?: number;
    event_count?: number;
    lead_count?: number;
  };
};

type WorkspaceDeletionWizardProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workspaceId: string;
  workspaceName: string;
};

function formatDeletionDate(isoDate: string | undefined): string {
  if (!isoDate) return "the scheduled date";
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  return parsed.toLocaleDateString(undefined, {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

export function WorkspaceDeletionWizard({
  open,
  onOpenChange,
  workspaceId,
  workspaceName,
}: WorkspaceDeletionWizardProps) {
  const router = useRouter();
  const [step, setStep] = useState(1);
  const [loading, setLoading] = useState(false);
  const [eligibility, setEligibility] = useState<Eligibility | null>(null);
  const [confirmation, setConfirmation] = useState("");
  const [scheduledDeletionDate, setScheduledDeletionDate] = useState<
    string | null
  >(null);
  const [remainingWorkspaceIds, setRemainingWorkspaceIds] = useState<string[]>(
    [],
  );

  const loadEligibility = useCallback(async () => {
    setLoading(true);
    try {
      const data = (await apiClient.getWorkspaceDeletionEligibility(
        workspaceId,
      )) as Eligibility;
      setEligibility(data);
      return data;
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to check eligibility",
      );
      return null;
    } finally {
      setLoading(false);
    }
  }, [workspaceId]);

  useEffect(() => {
    if (!open) {
      setStep(1);
      setConfirmation("");
      setEligibility(null);
      setScheduledDeletionDate(null);
      setRemainingWorkspaceIds([]);
      return;
    }
    loadEligibility();
  }, [open, loadEligibility]);

  const handleConfirmDeletion = async () => {
    if (confirmation.trim() !== workspaceName.trim()) {
      toast.error("Workspace name must match exactly");
      return;
    }

    setLoading(true);
    try {
      const result = (await apiClient.confirmWorkspaceDeletion(
        workspaceId,
        confirmation.trim(),
      )) as {
        remaining_workspace_ids?: string[];
        deletion_date?: string;
        message?: string;
      };

      await globalMutate("user-profile");
      setScheduledDeletionDate(result.deletion_date ?? null);
      setRemainingWorkspaceIds(result.remaining_workspace_ids ?? []);
      setStep(3);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to delete workspace",
      );
    } finally {
      setLoading(false);
    }
  };

  const handleSuccessDismiss = () => {
    onOpenChange(false);
    const remaining = remainingWorkspaceIds;
    if (remaining.length > 0) {
      router.replace(
        workspacePath(remaining[0], "/settings/general?workspaceDeletionScheduled=1"),
      );
    } else {
      router.replace("/onboarding?workspaceDeletionScheduled=1");
    }
  };

  const summary = eligibility?.summary;
  const alreadyScheduled = eligibility?.already_scheduled;
  const scheduledForLabel = formatDeletionDate(
    eligibility?.scheduled_for ?? undefined,
  );

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (step === 3 && !nextOpen) {
          handleSuccessDismiss();
          return;
        }
        onOpenChange(nextOpen);
      }}
    >
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-red-600">
            <AlertTriangle className="h-5 w-5" />
            {step === 3 ? "Workspace deletion scheduled" : "Delete workspace"}
          </DialogTitle>
          <DialogDescription>
            {step === 1 &&
              (alreadyScheduled
                ? `This workspace is already scheduled for deletion on ${scheduledForLabel}.`
                : "Remove this workspace for all members — not your personal account.")}
            {step === 2 && `Type the workspace name to confirm deletion.`}
            {step === 3 &&
              `Your workspace will be permanently deleted on ${formatDeletionDate(scheduledDeletionDate ?? undefined)}.`}
          </DialogDescription>
        </DialogHeader>

        {loading && !eligibility && step !== 3 ? (
          <div className="flex justify-center py-8">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        ) : (
          <>
            {step === 1 && (
              <div className="space-y-4 text-sm">
                {alreadyScheduled ? (
                  <div className="rounded-md border border-amber-200 bg-amber-50 p-3">
                    <p className="text-amber-900">
                      This workspace is already scheduled for deletion on{" "}
                      <strong>{scheduledForLabel}</strong>. Contact support to
                      cancel.
                    </p>
                  </div>
                ) : (
                  <>
                    <p className="font-medium text-foreground">
                      Deleting <strong>{workspaceName}</strong> will schedule
                      permanent removal in 30 days and immediately revoke access
                      for all members:
                    </p>
                    <ul className="list-disc pl-5 space-y-1 text-muted-foreground">
                      <li>All events, leads, and expenses</li>
                      <li>All forms and landing pages</li>
                      <li>All team members and their access</li>
                      <li>Any active subscription (cancelled automatically)</li>
                    </ul>

                    {summary ? (
                      <div className="rounded-md border border-gray-200 bg-gray-50 p-3 text-muted-foreground">
                        <p>
                          {summary.member_count ?? 0} members ·{" "}
                          {summary.event_count ?? 0} events ·{" "}
                          {summary.lead_count ?? 0} leads
                        </p>
                      </div>
                    ) : null}

                    {eligibility?.warnings?.map((warning) => (
                      <p key={warning} className="text-muted-foreground">
                        {warning}
                      </p>
                    ))}
                  </>
                )}

                {eligibility?.blockers?.length ? (
                  <div className="rounded-md border border-amber-200 bg-amber-50 p-3 space-y-2">
                    {eligibility.blockers.map((blocker) => (
                      <div key={blocker.type}>
                        <p className="text-amber-900">
                          {blocker.message || "Workspace deletion is blocked."}
                        </p>
                        {blocker.type === "active_subscription" ? (
                          <Link
                            href={workspacePath(workspaceId, "/settings/billing")}
                            className="text-sm font-medium text-orange-600 hover:underline"
                          >
                            Manage billing
                          </Link>
                        ) : null}
                      </div>
                    ))}
                  </div>
                ) : null}

                {!alreadyScheduled ? (
                  <p className="text-red-600 font-medium">
                    Access is revoked immediately. Data is permanently deleted
                    after 30 days.
                  </p>
                ) : null}
              </div>
            )}

            {step === 2 && (
              <div className="space-y-4">
                <p className="text-sm text-muted-foreground">
                  Type <strong>{workspaceName}</strong> to confirm scheduling
                  permanent deletion in 30 days.
                </p>
                <Input
                  value={confirmation}
                  onChange={(e) => setConfirmation(e.target.value)}
                  placeholder={workspaceName}
                  autoComplete="off"
                />
              </div>
            )}

            {step === 3 && (
              <div className="space-y-4 text-sm text-muted-foreground">
                <p>
                  Your workspace will be permanently deleted on{" "}
                  <strong>
                    {formatDeletionDate(scheduledDeletionDate ?? undefined)}
                  </strong>
                  .
                </p>
                <p>All members have been notified.</p>
              </div>
            )}
          </>
        )}

        <DialogFooter className="gap-2 sm:gap-0">
          {step !== 3 ? (
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={loading}
            >
              Cancel
            </Button>
          ) : null}
          {step === 1 && (
            <Button
              type="button"
              variant="destructive"
              onClick={() => setStep(2)}
              disabled={loading || !eligibility?.eligible || alreadyScheduled}
            >
              Continue
            </Button>
          )}
          {step === 2 && (
            <Button
              type="button"
              variant="destructive"
              onClick={handleConfirmDeletion}
              disabled={loading}
            >
              {loading ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Scheduling…
                </>
              ) : (
                "Delete workspace"
              )}
            </Button>
          )}
          {step === 3 && (
            <Button type="button" onClick={handleSuccessDismiss}>
              Got it
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
