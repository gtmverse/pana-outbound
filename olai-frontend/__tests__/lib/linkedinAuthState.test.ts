import {
  EMPTY_AUTH,
  LinkedInAuthState,
  authPayloadFromError,
  explanation,
  formatCountdown,
  isBusy,
  isConnected,
  isWaitingForApproval,
  needsCode,
  needsRestart,
  normalizeAuthPayload,
  shouldPoll,
  showsCredentialsForm,
  statusLabel,
} from "@/lib/linkedinAuthState";

const connectedPayload = (overrides = {}) => ({
  attempt_id: "a-1",
  state: "connected",
  connection: { id: "c-1", status: "connected" },
  ...overrides,
});

describe("normalizeAuthPayload", () => {
  it("reads the backend state verbatim", () => {
    const payload = normalizeAuthPayload({
      attempt_id: "a-1",
      state: "2fa_required",
      account_id: "acct_1",
      checkpoint_type: "2FA",
      requires_code: true,
      expires_in: 280,
      message: "Enter the code",
    });

    expect(payload.state).toBe(LinkedInAuthState.TWO_FA_REQUIRED);
    expect(payload.requiresCode).toBe(true);
    expect(payload.expiresIn).toBe(280);
    expect(payload.attemptId).toBe("a-1");
  });

  it("treats an unrecognised response as not connected", () => {
    expect(normalizeAuthPayload({ ok: true }).state).toBe(LinkedInAuthState.NOT_CONNECTED);
    expect(normalizeAuthPayload(null).state).toBe(LinkedInAuthState.NOT_CONNECTED);
    expect(normalizeAuthPayload("created").state).toBe(LinkedInAuthState.NOT_CONNECTED);
  });

  it("never reads a bare success response as connected", () => {
    // A 201 body from an older backend: an account exists, the login may not
    // have finished. This must not light up "Connected".
    const payload = normalizeAuthPayload({ id: "c-1", status: "connected" });

    expect(isConnected(payload)).toBe(false);
    expect(payload.state).toBe(LinkedInAuthState.NOT_CONNECTED);
  });

  it("maps a legacy checkpoint response to a challenge, not to success", () => {
    const otp = normalizeAuthPayload({ checkpoint_required: true, account_id: "acct_1" });
    expect(otp.state).toBe(LinkedInAuthState.TWO_FA_REQUIRED);

    const approval = normalizeAuthPayload({
      checkpoint_required: true,
      requires_code: false,
      account_id: "acct_1",
    });
    expect(approval.state).toBe(LinkedInAuthState.MOBILE_APPROVAL_REQUIRED);
    expect(isConnected(approval)).toBe(false);
  });
});

describe("isConnected", () => {
  it("requires both the backend verdict and the verified connection record", () => {
    expect(isConnected(normalizeAuthPayload(connectedPayload()))).toBe(true);
  });

  it("rejects a connected state with no connection record", () => {
    const payload = normalizeAuthPayload({ attempt_id: "a-1", state: "connected" });
    expect(isConnected(payload)).toBe(false);
    expect(statusLabel(payload)).toBe("Verifying…");
  });

  it("rejects a connection record that is not itself connected", () => {
    const payload = normalizeAuthPayload(
      connectedPayload({ connection: { id: "c-1", status: "error" } }),
    );
    expect(isConnected(payload)).toBe(false);
  });

  it.each([
    "not_connected",
    "authenticating",
    "2fa_required",
    "mobile_approval_required",
    "verifying",
    "auth_failed",
    "2fa_failed",
    "2fa_expired",
    "connection_failed",
  ])("is false for state %s even with a connection attached", (state) => {
    const payload = normalizeAuthPayload(connectedPayload({ state }));
    expect(isConnected(payload)).toBe(false);
  });
});

describe("screen selection", () => {
  const at = (state: string, extra = {}) =>
    normalizeAuthPayload({ attempt_id: "a-1", state, ...extra });

  it("asks for a code only while a code is wanted", () => {
    expect(needsCode(at("2fa_required"))).toBe(true);
    expect(needsCode(at("2fa_failed", { expires_in: 120 }))).toBe(true);
    expect(needsCode(at("2fa_failed", { expires_in: 0 }))).toBe(false);
    expect(needsCode(at("mobile_approval_required"))).toBe(false);
  });

  it("waits on the phone for an out-of-band challenge", () => {
    expect(isWaitingForApproval(at("mobile_approval_required"))).toBe(true);
    expect(isWaitingForApproval(at("2fa_required"))).toBe(false);
  });

  it("polls exactly the states that resolve elsewhere", () => {
    expect(shouldPoll(at("mobile_approval_required"))).toBe(true);
    expect(shouldPoll(at("verifying"))).toBe(true);
    expect(shouldPoll(at("2fa_required"))).toBe(false);
    expect(shouldPoll(at("connected"))).toBe(false);
    // Nothing to poll without an attempt to poll for.
    expect(shouldPoll({ ...EMPTY_AUTH, state: LinkedInAuthState.VERIFYING })).toBe(false);
  });

  it("shows the credentials form only when starting or restarting", () => {
    expect(showsCredentialsForm(EMPTY_AUTH)).toBe(true);
    expect(showsCredentialsForm(at("auth_failed"))).toBe(true);
    expect(showsCredentialsForm(at("connection_failed"))).toBe(true);
    expect(showsCredentialsForm(at("2fa_expired"))).toBe(true);
    expect(showsCredentialsForm(at("2fa_required"))).toBe(false);
    expect(showsCredentialsForm(at("mobile_approval_required"))).toBe(false);
  });

  it("requires a restart once the challenge window is gone", () => {
    expect(needsRestart(at("2fa_expired"))).toBe(true);
    expect(needsRestart(at("2fa_failed", { expires_in: 0 }))).toBe(true);
    expect(needsRestart(at("2fa_failed", { expires_in: 90 }))).toBe(false);
  });

  it("reports busy while LinkedIn is being waited on", () => {
    expect(isBusy(at("authenticating"))).toBe(true);
    expect(isBusy(at("verifying"))).toBe(true);
    expect(isBusy(at("2fa_required"))).toBe(false);
  });
});

describe("authPayloadFromError", () => {
  it("keeps the state the backend sent with a 4xx", () => {
    const err: any = new Error("Invalid credentials");
    err.status = 400;
    err.details = { state: "auth_failed", error: "Invalid credentials", can_retry: true };

    const payload = authPayloadFromError(err, "fallback");

    expect(payload.state).toBe(LinkedInAuthState.AUTH_FAILED);
    expect(payload.error).toBe("Invalid credentials");
    expect(isConnected(payload)).toBe(false);
  });

  it("falls back to a recoverable failure when the body says nothing", () => {
    const payload = authPayloadFromError(new Error("Network down"), "fallback");

    expect(payload.state).toBe(LinkedInAuthState.CONNECTION_FAILED);
    expect(payload.error).toBe("Network down");
    expect(payload.canRetry).toBe(true);
  });
});

describe("presentation", () => {
  it("labels each state for the user", () => {
    expect(statusLabel(normalizeAuthPayload(connectedPayload()))).toBe("Connected");
    expect(statusLabel(normalizeAuthPayload({ state: "2fa_required" }))).toBe(
      "Verification required",
    );
    expect(statusLabel(normalizeAuthPayload({ state: "mobile_approval_required" }))).toBe(
      "Waiting for approval",
    );
    expect(statusLabel(normalizeAuthPayload({ state: "verifying" }))).toBe("Verifying…");
  });

  it("prefers the backend's own wording", () => {
    const payload = normalizeAuthPayload({
      state: "2fa_required",
      message: "LinkedIn sent a code to m•••@example.com",
    });
    expect(explanation(payload)).toContain("LinkedIn sent a code");
  });

  it("explains a mobile approval even when the backend sends no message", () => {
    expect(explanation(normalizeAuthPayload({ state: "mobile_approval_required" }))).toBe(
      "Approve the LinkedIn login request on your mobile device.",
    );
  });

  it("surfaces the error text on failures", () => {
    const payload = normalizeAuthPayload({ state: "2fa_failed", error: "Wrong code" });
    expect(explanation(payload)).toBe("Wrong code");
  });

  it("formats the countdown", () => {
    expect(formatCountdown(300)).toBe("5:00");
    expect(formatCountdown(65)).toBe("1:05");
    expect(formatCountdown(0)).toBe("0:00");
    expect(formatCountdown(-5)).toBe("0:00");
  });
});
