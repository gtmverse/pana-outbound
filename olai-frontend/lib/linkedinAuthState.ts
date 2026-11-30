/**
 * The LinkedIn connection state, as reported by the backend.
 *
 * The one rule this module exists to enforce: the UI never decides that a
 * LinkedIn account is connected. Not from a 2xx, not from a challenge being
 * raised, not from the verification dialog opening, not from an attempt id
 * coming back. `state` comes from the backend and nothing here invents it — an
 * unrecognised response reads as NOT connected, deliberately.
 */

export const LinkedInAuthState = {
  NOT_CONNECTED: "not_connected",
  AUTHENTICATING: "authenticating",
  TWO_FA_REQUIRED: "2fa_required",
  MOBILE_APPROVAL_REQUIRED: "mobile_approval_required",
  VERIFYING: "verifying",
  CONNECTED: "connected",
  AUTH_FAILED: "auth_failed",
  TWO_FA_FAILED: "2fa_failed",
  TWO_FA_EXPIRED: "2fa_expired",
  CONNECTION_FAILED: "connection_failed",
} as const;

export type LinkedInAuthStateValue =
  (typeof LinkedInAuthState)[keyof typeof LinkedInAuthState];

const KNOWN_STATES: string[] = Object.values(LinkedInAuthState);

export type LinkedInAuthPayload = {
  attemptId: string;
  state: LinkedInAuthStateValue;
  accountId: string;
  checkpointType: string;
  requiresCode: boolean;
  message: string;
  error: string;
  canRetry: boolean;
  attemptsRemaining: number;
  expiresIn: number;
  account: string;
  connection: any | null;
};

export const EMPTY_AUTH: LinkedInAuthPayload = {
  attemptId: "",
  state: LinkedInAuthState.NOT_CONNECTED,
  accountId: "",
  checkpointType: "",
  requiresCode: false,
  message: "",
  error: "",
  canRetry: true,
  attemptsRemaining: 0,
  expiresIn: 0,
  account: "",
  connection: null,
};

const toInt = (value: any, fallback = 0): number => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.max(0, Math.trunc(parsed)) : fallback;
};

/**
 * Read a backend response into the shape the UI renders.
 *
 * A response without a recognised `state` is reported as NOT_CONNECTED. That is
 * the safe direction: an unexpected payload must never be able to light up
 * "Connected".
 */
export function normalizeAuthPayload(raw: any): LinkedInAuthPayload {
  if (!raw || typeof raw !== "object") return { ...EMPTY_AUTH };

  const reported = String(raw.state || "");
  let state: LinkedInAuthStateValue = KNOWN_STATES.includes(reported)
    ? (reported as LinkedInAuthStateValue)
    : LinkedInAuthState.NOT_CONNECTED;

  // A backend from before the state machine only said "a checkpoint is
  // outstanding". That is still unambiguously *not* connected.
  if (!KNOWN_STATES.includes(reported) && raw.checkpoint_required) {
    state =
      raw.requires_code === false
        ? LinkedInAuthState.MOBILE_APPROVAL_REQUIRED
        : LinkedInAuthState.TWO_FA_REQUIRED;
  }

  const connection = raw.connection && typeof raw.connection === "object" ? raw.connection : null;

  return {
    attemptId: String(raw.attempt_id || ""),
    state,
    accountId: String(raw.account_id || ""),
    checkpointType: String(raw.checkpoint_type || raw.type || "").toUpperCase(),
    requiresCode: raw.requires_code !== false && state === LinkedInAuthState.TWO_FA_REQUIRED,
    message: String(raw.message || ""),
    error: String(raw.error || raw.error_message || ""),
    canRetry: raw.can_retry !== false,
    attemptsRemaining: toInt(raw.attempts_remaining),
    expiresIn: toInt(raw.expires_in),
    account: String(raw.account || ""),
    connection,
  };
}

/**
 * Read the state out of a rejected request. The backend answers a failed login
 * with 4xx *and* a state, so a thrown error still carries the real outcome.
 */
export function authPayloadFromError(err: any, fallbackMessage: string): LinkedInAuthPayload {
  const details = err?.details && typeof err.details === "object" ? err.details : null;
  if (details && (details.state || details.error)) {
    const payload = normalizeAuthPayload(details);
    if (!payload.error) payload.error = String(err?.message || fallbackMessage);
    return payload;
  }
  return {
    ...EMPTY_AUTH,
    state: LinkedInAuthState.CONNECTION_FAILED,
    error: String(err?.message || fallbackMessage),
    canRetry: true,
  };
}

/**
 * The account is connected. Both halves are required: the backend's own verdict
 * *and* the connection record it verified — so a stray `state` string on its own
 * can never flip the UI to connected.
 */
export function isConnected(payload: LinkedInAuthPayload): boolean {
  return (
    payload.state === LinkedInAuthState.CONNECTED &&
    Boolean(payload.connection) &&
    String(payload.connection?.status || "") === "connected"
  );
}

/** A code is being asked for right now. */
export function needsCode(payload: LinkedInAuthPayload): boolean {
  return (
    payload.state === LinkedInAuthState.TWO_FA_REQUIRED ||
    (payload.state === LinkedInAuthState.TWO_FA_FAILED && payload.expiresIn > 0)
  );
}

/** The user has to act somewhere else — their phone, or a browser. */
export function isWaitingForApproval(payload: LinkedInAuthPayload): boolean {
  return payload.state === LinkedInAuthState.MOBILE_APPROVAL_REQUIRED;
}

/** A request is in flight at LinkedIn and there is nothing to do but wait. */
export function isBusy(payload: LinkedInAuthPayload): boolean {
  return (
    payload.state === LinkedInAuthState.AUTHENTICATING ||
    payload.state === LinkedInAuthState.VERIFYING
  );
}

/** States that resolve on their own, so the UI has to keep asking the backend. */
export function shouldPoll(payload: LinkedInAuthPayload): boolean {
  return (
    Boolean(payload.attemptId) &&
    (isWaitingForApproval(payload) || payload.state === LinkedInAuthState.VERIFYING)
  );
}

export function isFailure(payload: LinkedInAuthPayload): boolean {
  return (
    payload.state === LinkedInAuthState.AUTH_FAILED ||
    payload.state === LinkedInAuthState.TWO_FA_FAILED ||
    payload.state === LinkedInAuthState.TWO_FA_EXPIRED ||
    payload.state === LinkedInAuthState.CONNECTION_FAILED
  );
}

/** The challenge is gone for good; only starting over will help. */
export function needsRestart(payload: LinkedInAuthPayload): boolean {
  return (
    payload.state === LinkedInAuthState.TWO_FA_EXPIRED ||
    (payload.state === LinkedInAuthState.TWO_FA_FAILED && payload.expiresIn <= 0)
  );
}

/** Whether the credentials form should be on screen. */
export function showsCredentialsForm(payload: LinkedInAuthPayload): boolean {
  return (
    payload.state === LinkedInAuthState.NOT_CONNECTED ||
    payload.state === LinkedInAuthState.AUTH_FAILED ||
    payload.state === LinkedInAuthState.CONNECTION_FAILED ||
    needsRestart(payload)
  );
}

const STATUS_LABELS: Record<string, string> = {
  [LinkedInAuthState.NOT_CONNECTED]: "Not connected",
  [LinkedInAuthState.AUTHENTICATING]: "Connecting…",
  [LinkedInAuthState.TWO_FA_REQUIRED]: "Verification required",
  [LinkedInAuthState.MOBILE_APPROVAL_REQUIRED]: "Waiting for approval",
  [LinkedInAuthState.VERIFYING]: "Verifying…",
  [LinkedInAuthState.CONNECTED]: "Connected",
  [LinkedInAuthState.AUTH_FAILED]: "Authentication failed",
  [LinkedInAuthState.TWO_FA_FAILED]: "Verification failed",
  [LinkedInAuthState.TWO_FA_EXPIRED]: "Verification expired",
  [LinkedInAuthState.CONNECTION_FAILED]: "Connection failed",
};

/** The short label shown to the user for the current state. */
export function statusLabel(payload: LinkedInAuthPayload): string {
  if (payload.state === LinkedInAuthState.CONNECTED && !isConnected(payload)) {
    // The backend said connected but sent no verified connection record. Report
    // the honest thing rather than the optimistic one.
    return STATUS_LABELS[LinkedInAuthState.VERIFYING];
  }
  return STATUS_LABELS[payload.state] || STATUS_LABELS[LinkedInAuthState.NOT_CONNECTED];
}

const DEFAULT_EXPLANATIONS: Record<string, string> = {
  [LinkedInAuthState.TWO_FA_REQUIRED]:
    "LinkedIn needs to verify this login. Enter the code it just sent you.",
  [LinkedInAuthState.MOBILE_APPROVAL_REQUIRED]:
    "Approve the LinkedIn login request on your mobile device.",
  [LinkedInAuthState.VERIFYING]: "Checking with LinkedIn…",
  [LinkedInAuthState.AUTHENTICATING]: "Signing in to LinkedIn…",
};

/**
 * The sentence explaining the current state, preferring the backend's wording.
 * The error text is a last resort here, because failures that still have a live
 * challenge render their error separately — repeating it would say the same
 * thing twice on one screen.
 */
export function explanation(payload: LinkedInAuthPayload): string {
  if (payload.message) return payload.message;
  if (payload.error && isFailure(payload)) return payload.error;
  return DEFAULT_EXPLANATIONS[payload.state] || "";
}

/** mm:ss for the challenge countdown. */
export function formatCountdown(seconds: number): string {
  const safe = Math.max(0, Math.trunc(Number(seconds) || 0));
  return `${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, "0")}`;
}

/** The label for the field, since one challenge asks for a phone number. */
export function codeFieldLabel(payload: LinkedInAuthPayload): string {
  return payload.checkpointType === "PHONE_REGISTER" ? "Phone Number" : "Verification Code";
}
