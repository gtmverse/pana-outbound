import { useCallback, useEffect, useRef, useState } from "react";
import toast from "react-hot-toast";
import { Linkedin, AlertCircle, Shield, ShieldCheck, CheckCircle2 } from "lucide-react";
import { apiClient } from "@/lib/apiClient";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  EMPTY_AUTH,
  LinkedInAuthState,
  type LinkedInAuthPayload,
  authPayloadFromError,
  codeFieldLabel,
  explanation,
  formatCountdown,
  isConnected,
  isWaitingForApproval,
  needsCode,
  needsRestart,
  normalizeAuthPayload,
  shouldPoll,
  showsCredentialsForm,
  statusLabel,
} from "@/lib/linkedinAuthState";

const POLL_INTERVAL_MS = 3000;

/**
 * Connect a LinkedIn account.
 *
 * Every screen this renders is a function of the state the backend reports.
 * The dialog never concludes on its own that the account is connected — not
 * from a successful request, not from a challenge appearing, not from the user
 * submitting a code. It asks, and it shows the answer.
 */
export function ConnectLinkedInModal({ open, onOpenChange, workspaceId, onSuccess }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [otpCode, setOtpCode] = useState("");
  const [auth, setAuth] = useState<LinkedInAuthPayload>(EMPTY_AUTH);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [loading, setLoading] = useState(false);
  const [restoring, setRestoring] = useState(false);

  const pollRef = useRef<any>(null);
  const countdownRef = useRef<any>(null);
  const successHandledRef = useRef(false);

  // The dialog can close mid-request; nothing should be written after that.
  const mountedRef = useRef(true);
  // Callers pass these as inline closures, so a new identity arrives on every
  // parent render. Held in a ref they cannot restart the poll or re-trigger the
  // state restore.
  const callbacksRef = useRef({ onSuccess, onOpenChange });
  callbacksRef.current = { onSuccess, onOpenChange };

  const base = `/v1/${workspaceId}/linkedin-connections`;

  const stopTimers = useCallback(() => {
    if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
    if (countdownRef.current) {
      clearInterval(countdownRef.current);
      countdownRef.current = null;
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      stopTimers();
    };
  }, [stopTimers]);

  const resetForm = useCallback(() => {
    stopTimers();
    setUsername("");
    setPassword("");
    setOtpCode("");
    setAuth(EMPTY_AUTH);
    setSecondsLeft(0);
    setLoading(false);
    successHandledRef.current = false;
  }, [stopTimers]);

  /** Adopt a state the backend just reported, and close out on success. */
  const applyAuth = useCallback(
    (payload: LinkedInAuthPayload) => {
      if (!mountedRef.current) return payload;
      setAuth(payload);
      setSecondsLeft(payload.expiresIn);

      if (isConnected(payload) && !successHandledRef.current) {
        successHandledRef.current = true;
        stopTimers();
        toast.success("LinkedIn account connected successfully!", { id: "linkedin-connect-success" });
        setPassword("");
        setOtpCode("");
        callbacksRef.current.onSuccess?.();
        callbacksRef.current.onOpenChange(false);
      }
      return payload;
    },
    [stopTimers],
  );

  /**
   * Ask the backend where this connection actually stands. Runs on open and on
   * every poll, which is what makes a refresh, a reopened dialog or a return
   * from another page resume the real state instead of a remembered one.
   */
  const syncFromBackend = useCallback(
    async (attemptId?: string) => {
      if (!workspaceId) return null;
      try {
        const path = attemptId
          ? `${base}/checkpoint-status/?attempt_id=${encodeURIComponent(attemptId)}`
          : `${base}/attempt-status/`;
        const res = await apiClient.get(path);
        return applyAuth(normalizeAuthPayload(res));
      } catch {
        // A failed poll says nothing about the login — keep the last known
        // state and try again on the next tick.
        return null;
      }
    },
    [applyAuth, base, workspaceId],
  );

  // Restore the real state whenever the dialog is opened.
  useEffect(() => {
    if (!open || !workspaceId) return;
    successHandledRef.current = false;
    let cancelled = false;
    setRestoring(true);
    (async () => {
      await syncFromBackend();
      if (!cancelled && mountedRef.current) setRestoring(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [open, workspaceId, syncFromBackend]);

  // Poll the states that resolve away from this screen (a phone approval), and
  // run the challenge countdown.
  useEffect(() => {
    stopTimers();
    if (!open) return;

    if (shouldPoll(auth)) {
      pollRef.current = setInterval(() => {
        void syncFromBackend(auth.attemptId);
      }, POLL_INTERVAL_MS);
    }

    if (auth.expiresIn > 0) {
      const deadline = Date.now() + auth.expiresIn * 1000;
      countdownRef.current = setInterval(() => {
        const remaining = Math.max(0, Math.round((deadline - Date.now()) / 1000));
        setSecondsLeft(remaining);
        if (remaining === 0) {
          stopTimers();
          // The window closed locally; confirm with the backend, which owns it.
          void syncFromBackend(auth.attemptId);
        }
      }, 1000);
    }

    return stopTimers;
  }, [open, auth, stopTimers, syncFromBackend]);

  const handleClose = (next: boolean) => {
    if (!next) resetForm();
    onOpenChange(next);
  };

  /** Abandon the attempt server-side so the next try starts from scratch. */
  const handleStartOver = async () => {
    setLoading(true);
    try {
      await apiClient.post(`${base}/cancel-auth/`, {});
    } catch {
      // Nothing to clean up if the backend has already closed it.
    } finally {
      if (mountedRef.current) {
        setOtpCode("");
        setPassword("");
        setAuth(EMPTY_AUTH);
        setSecondsLeft(0);
        setLoading(false);
      }
    }
  };

  const handleTryAnotherWay = async () => {
    if (!auth.attemptId) return;
    setLoading(true);
    try {
      const res = await apiClient.post(`${base}/checkpoint/try-another-way/`, {
        attempt_id: auth.attemptId,
      });
      const next = applyAuth(normalizeAuthPayload(res));
      if (!isConnected(next)) toast.success("LinkedIn sent a new verification request.");
    } catch (err: any) {
      applyAuth(
        authPayloadFromError(err, "LinkedIn couldn't offer another verification method"),
      );
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  };

  const submitCode = async () => {
    if (!otpCode.trim()) {
      toast.error("Please enter the verification code");
      return;
    }
    setLoading(true);
    // Optimistic only about *waiting* — never about the outcome.
    setAuth((prev) => ({ ...prev, state: LinkedInAuthState.VERIFYING, error: "" }));
    try {
      const res = await apiClient.post(`${base}/checkpoint/`, {
        attempt_id: auth.attemptId,
        account_id: auth.accountId,
        code: otpCode.trim(),
      });
      const next = applyAuth(normalizeAuthPayload(res));
      if (!isConnected(next)) setOtpCode("");
    } catch (err: any) {
      applyAuth(authPayloadFromError(err, "That code was not accepted"));
      setOtpCode("");
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  };

  const submitCredentials = async () => {
    if (!username.trim() || !password) {
      toast.error("Email and password are required");
      return;
    }
    setLoading(true);
    setAuth((prev) => ({ ...prev, state: LinkedInAuthState.AUTHENTICATING, error: "" }));
    try {
      const res = await apiClient.post(`${base}/credentials/`, {
        username: username.trim(),
        password,
      });
      const next = applyAuth(normalizeAuthPayload(res));
      // The password has done its job either way; do not keep it around.
      setPassword("");
      if (!isConnected(next) && next.state === LinkedInAuthState.TWO_FA_REQUIRED) {
        toast("LinkedIn needs to verify this login.");
      }
    } catch (err: any) {
      applyAuth(authPayloadFromError(err, "Failed to connect LinkedIn account"));
      setPassword("");
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!workspaceId || loading) return;
    if (needsCode(auth)) {
      await submitCode();
    } else {
      await submitCredentials();
    }
  };

  const onCredentialsStep = showsCredentialsForm(auth);
  const askingForCode = needsCode(auth);
  const waitingForApproval = isWaitingForApproval(auth);
  const mustRestart = needsRestart(auth);
  const verifying = auth.state === LinkedInAuthState.VERIFYING;
  const message = explanation(auth);
  const countdown = formatCountdown(secondsLeft);

  const submitLabel = loading
    ? askingForCode || verifying
      ? "Verifying…"
      : "Connecting…"
    : askingForCode
      ? "Verify Code"
      : "Connect Account";

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="sm:max-w-[440px]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-lg font-bold">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-orange-500/10 text-orange-500">
              <Linkedin className="h-4 w-4" />
            </div>
            Connect LinkedIn Account
          </DialogTitle>
          <DialogDescription>
            {onCredentialsStep
              ? "Add a LinkedIn account to run outreach campaigns and send messages."
              : "LinkedIn asked to verify this login before the account can be connected."}
          </DialogDescription>
        </DialogHeader>

        {/* The status the backend reports, always visible while a login is in
            flight, so the dialog can never look further along than it is. */}
        {!onCredentialsStep && (
          <div
            data-testid="linkedin-auth-status"
            data-state={auth.state}
            className="flex items-center justify-between rounded-lg border border-border bg-muted/40 px-3 py-2"
          >
            <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              {statusLabel(auth)}
            </span>
            {auth.account ? (
              <span className="text-[11px] text-muted-foreground">{auth.account}</span>
            ) : null}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4 py-2">
          {restoring ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              Checking connection status…
            </p>
          ) : askingForCode || waitingForApproval || verifying ? (
            <>
              <div className="flex gap-3 rounded-xl border border-border bg-muted/30 p-4">
                <ShieldCheck className="h-5 w-5 shrink-0 text-orange-500" />
                <div className="space-y-1">
                  <p className="text-sm font-medium text-foreground">
                    Additional verification required
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {message ||
                      "LinkedIn requires an extra step before this account can be connected."}
                  </p>
                </div>
              </div>

              {auth.error ? (
                <div
                  role="alert"
                  className="flex gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3"
                >
                  <AlertCircle className="h-4 w-4 shrink-0 text-amber-600" />
                  <p className="text-xs text-amber-800">{auth.error}</p>
                </div>
              ) : null}

              {askingForCode ? (
                <div className="space-y-1.5">
                  <Label htmlFor="modal-linkedin-otp">{codeFieldLabel(auth)}</Label>
                  <Input
                    id="modal-linkedin-otp"
                    type="text"
                    inputMode={auth.checkpointType === "PHONE_REGISTER" ? "tel" : "numeric"}
                    autoComplete="one-time-code"
                    placeholder={
                      auth.checkpointType === "PHONE_REGISTER" ? "+14155550123" : "123456"
                    }
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value)}
                    disabled={loading}
                    required
                    autoFocus
                  />
                  <p className="text-[11px] text-muted-foreground">
                    Expires in <span className="font-mono font-medium">{countdown}</span>
                  </p>
                </div>
              ) : (
                <div className="space-y-3 rounded-xl border border-border bg-muted/30 p-5 text-center">
                  <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-orange-500/10">
                    <Shield className="h-5 w-5 animate-pulse text-orange-500" />
                  </div>
                  <p className="text-sm font-medium text-foreground">
                    {auth.state === LinkedInAuthState.MOBILE_APPROVAL_REQUIRED 
                      ? "Waiting for approval…" 
                      : auth.state === LinkedInAuthState.AUTHENTICATING 
                        ? "Connecting…" 
                        : "Verifying…"}
                  </p>
                  {secondsLeft > 0 ? (
                    <p className="text-[11px] text-muted-foreground">
                      Expires in <span className="font-mono font-medium">{countdown}</span>
                    </p>
                  ) : null}
                </div>
              )}
            </>
          ) : (
            <>
              {auth.error ? (
                <div
                  role="alert"
                  className="flex gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3"
                >
                  <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
                  <div className="space-y-0.5">
                    <p className="text-xs font-medium text-rose-900">{statusLabel(auth)}</p>
                    <p className="text-xs text-rose-800">{auth.error}</p>
                  </div>
                </div>
              ) : null}

              <div className="space-y-1.5">
                <Label htmlFor="modal-linkedin-email">LinkedIn Email / Username</Label>
                <Input
                  id="modal-linkedin-email"
                  type="email"
                  placeholder="name@example.com"
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  disabled={loading}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="modal-linkedin-pass">LinkedIn Password</Label>
                <Input
                  id="modal-linkedin-pass"
                  type="password"
                  placeholder="••••••••"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={loading}
                  required
                />
              </div>
              <p className="flex items-start gap-1.5 text-[11px] text-muted-foreground">
                <CheckCircle2 className="mt-px h-3 w-3 shrink-0" />
                If two-factor authentication is on, we&apos;ll ask for the verification
                code in the next step. The account is only marked connected once
                LinkedIn confirms it.
              </p>
            </>
          )}

          <DialogFooter className="gap-2 pt-2 sm:gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => (onCredentialsStep ? handleClose(false) : handleStartOver())}
              disabled={loading}
              className="rounded-xl"
            >
              {onCredentialsStep ? "Cancel" : "Start over"}
            </Button>

            {(askingForCode || waitingForApproval) && !mustRestart && (
              <Button
                type="button"
                variant="ghost"
                onClick={handleTryAnotherWay}
                disabled={loading}
                className="rounded-xl text-xs"
              >
                Try another way
              </Button>
            )}

            {(onCredentialsStep || askingForCode) && (
              <Button
                type="submit"
                disabled={loading || restoring}
                className="gap-2 rounded-xl bg-orange-500 font-medium text-white hover:bg-orange-600"
              >
                {submitLabel}
              </Button>
            )}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
