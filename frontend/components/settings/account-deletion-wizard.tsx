import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/router";
import { signOut, getSession } from "next-auth/react";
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

type Blocker = {
  type: string;
  workspace_id?: string;
  workspace_name?: string;
  has_other_admins?: boolean;
  member_count?: number;
  action?: string;
  action_url?: string;
  scheduled_at?: string;
};

type Eligibility = {
  eligible: boolean;
  blockers: Blocker[];
  warnings: string[];
  auth_method: string;
  grace_period_days: number;
};

type AccountDeletionWizardProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  userEmail: string;
  workspaceId?: string | null;
};

export function AccountDeletionWizard({
  open,
  onOpenChange,
  userEmail,
  workspaceId,
}: AccountDeletionWizardProps) {
  const router = useRouter();
  const [step, setStep] = useState(1);
  const [loading, setLoading] = useState(false);
  const [eligibility, setEligibility] = useState<Eligibility | null>(null);
  const [otpCode, setOtpCode] = useState("");
  const [confirmation, setConfirmation] = useState("");

  const loadEligibility = useCallback(async () => {
    setLoading(true);
    try {
      const data = (await apiClient.getAccountDeletionEligibility()) as Eligibility;
      setEligibility(data);
      return data;
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Failed to check eligibility";
      toast.error(message);
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) {
      setStep(1);
      setOtpCode("");
      setConfirmation("");
      setEligibility(null);
      return;
    }
    loadEligibility();
  }, [open, loadEligibility]);

  const handleContinueFromStep1 = async () => {
    if (!eligibility?.eligible) return;
    setLoading(true);
    try {
      await apiClient.initiateAccountDeletion();
      setStep(2);
      toast.success("Verification code sent to your email");
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Failed to send verification code";
      toast.error(message);
    } finally {
      setLoading(false);
    }
  };

  const handleContinueFromStep2 = () => {
    if (otpCode.trim().length !== 6) {
      toast.error("Enter the 6-digit code from your email");
      return;
    }
    setStep(3);
  };

  const handleResendCode = async () => {
    setLoading(true);
    try {
      await apiClient.initiateAccountDeletion();
      toast.success("A new code has been sent");
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Failed to resend code";
      toast.error(message);
    } finally {
      setLoading(false);
    }
  };

  const handleConfirmDeletion = async () => {
    if (confirmation.trim().toLowerCase() !== userEmail.trim().toLowerCase()) {
      toast.error("Email must match your account exactly");
      return;
    }

    setLoading(true);
    try {
      const session = await getSession();
      const refreshToken =
        session && "refreshToken" in session
          ? (session as { refreshToken?: string }).refreshToken
          : undefined;

      await apiClient.confirmAccountDeletion({
        otpCode: otpCode.trim(),
        confirmation: confirmation.trim(),
        refreshToken,
      });

      onOpenChange(false);
      await apiClient.logout();
      await signOut({ redirect: false });
      router.replace("/login?deleted=1");
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Failed to schedule deletion";
      toast.error(message);
    } finally {
      setLoading(false);
    }
  };

  const graceDays = eligibility?.grace_period_days ?? 7;

  const blockerLabel = (blocker: Blocker) => {
    if (blocker.type === "workspace_owner") {
      return `You own "${blocker.workspace_name}". Transfer ownership before deleting your account.`;
    }
    if (blocker.type === "sole_admin") {
      return `You are the only admin in "${blocker.workspace_name}" (${blocker.member_count} members). Promote another admin first.`;
    }
    if (blocker.type === "deletion_already_scheduled") {
      return "Your account is already scheduled for deletion.";
    }
    return "Account deletion is blocked.";
  };

  const blockerHref = (blocker: Blocker) => {
    const wsId = blocker.workspace_id || workspaceId;
    if (blocker.type === "workspace_owner" && wsId) {
      return `${workspacePath(wsId, "/settings/team")}?action=transfer-ownership`;
    }
    if (blocker.action_url && blocker.workspace_id) {
      return workspacePath(blocker.workspace_id, "/settings/team");
    }
    if (blocker.workspace_id) {
      return workspacePath(blocker.workspace_id, "/settings/team");
    }
    return workspacePath(workspaceId, "/settings/team");
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-red-600">
            <AlertTriangle className="h-5 w-5" />
            Delete your account
          </DialogTitle>
          <DialogDescription>
            {step === 1 &&
              "Remove your personal login and profile — not the workspace."}
            {step === 2 && "Confirm your identity with the code we emailed you."}
            {step === 3 && "Type your email to schedule permanent deletion."}
          </DialogDescription>
        </DialogHeader>

        {loading && !eligibility ? (
          <div className="flex justify-center py-8">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        ) : (
          <>
            {step === 1 && (
              <div className="space-y-4 text-sm">

                {eligibility?.warnings?.map((warning) => (
                  <p key={warning} className="text-muted-foreground">
                    {warning}
                  </p>
                ))}

                {eligibility?.blockers?.length ? (
                  <div className="rounded-md border border-amber-200 bg-amber-50 p-3 space-y-2">
                    {eligibility.blockers.map((blocker) => (
                      <div key={`${blocker.type}-${blocker.workspace_id ?? "x"}`}>
                        <p className="text-amber-900">{blockerLabel(blocker)}</p>
                        {blocker.type !== "deletion_already_scheduled" && (
                          <Link
                            href={blockerHref(blocker)}
                            className="text-sm font-medium text-orange-600 hover:underline"
                          >
                            {blocker.type === "workspace_owner"
                              ? "Transfer ownership"
                              : "Go to team settings"}
                          </Link>
                        )}
                      </div>
                    ))}
                  </div>
                ) : null}

                <p className="text-muted-foreground">
                  After confirmation, deletion is scheduled in {graceDays} days.
                  You can cancel via the link in your email.
                </p>
              </div>
            )}

            {step === 2 && (
              <div className="space-y-4">
                <p className="text-sm text-muted-foreground">
                  We sent a 6-digit code to{" "}
                  <span className="font-medium text-foreground">{userEmail}</span>
                </p>
                <Input
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  placeholder="000000"
                  value={otpCode}
                  onChange={(e) =>
                    setOtpCode(e.target.value.replace(/\D/g, "").slice(0, 6))
                  }
                  className="text-center text-lg tracking-widest"
                />
                <Button
                  type="button"
                  variant="link"
                  className="h-auto p-0 text-sm"
                  onClick={handleResendCode}
                  disabled={loading}
                >
                  Resend code
                </Button>
              </div>
            )}

            {step === 3 && (
              <div className="space-y-4">
                <p className="text-sm text-muted-foreground">
                  Type your email address to confirm. Your account will be
                  scheduled for deletion in {graceDays} days.
                </p>
                <Input
                  type="email"
                  placeholder={userEmail}
                  value={confirmation}
                  onChange={(e) => setConfirmation(e.target.value)}
                  autoComplete="off"
                />
              </div>
            )}
          </>
        )}

        <DialogFooter className="gap-2 sm:gap-0">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={loading}
          >
            Cancel
          </Button>
          {step === 1 && (
            <Button
              type="button"
              variant="destructive"
              onClick={handleContinueFromStep1}
              disabled={loading || !eligibility?.eligible}
            >
              {loading ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Please wait
                </>
              ) : (
                "Continue"
              )}
            </Button>
          )}
          {step === 2 && (
            <Button
              type="button"
              variant="destructive"
              onClick={handleContinueFromStep2}
              disabled={loading || otpCode.length !== 6}
            >
              Continue
            </Button>
          )}
          {step === 3 && (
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
                "Delete my account"
              )}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
