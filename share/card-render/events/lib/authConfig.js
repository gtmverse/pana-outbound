// Vendored from frontend/lib/authConfig.js by scripts/sync-card-render.sh — do not edit here.
/**
 * Signup access gates and plan-segment / onboarding flow helpers.
 */
function firstQueryValue(value) {
  if (value == null) return undefined;
  return Array.isArray(value) ? value[0] : value;
}

export function isPublicSignupEnabled() {
  return process.env.NEXT_PUBLIC_PUBLIC_SIGNUP_ENABLED === "true";
}

export function showGoogleAuth() {
  return process.env.NEXT_PUBLIC_SHOW_GOOGLE_AUTH === "true";
}

export function isSignupPageAllowed(query) {
  // Invite links always work
  const token = firstQueryValue(query?.token);
  if (token) return true;

  const allow = firstQueryValue(query?.allow);
  if (allow === "1" || allow === "true") return true;

  const plan = String(firstQueryValue(query?.plan) || "").trim().toLowerCase();
  if (plan === "team") return true;

  const expectedKey = (process.env.NEXT_PUBLIC_SIGNUP_ACCESS_KEY || "").trim();
  const providedKey = (firstQueryValue(query?.access) || "").trim();
  if (expectedKey && providedKey && providedKey === expectedKey) return true;

  // Public / env-gated open signup
  if (isPublicSignupEnabled()) return true;

  // Individual self-serve entry is `/signup` (no plan / plan=individual)
  if (!plan || plan === "individual") return true;

  return false;
}

export function signupAccessKeyFromQuery(query) {
  const expectedKey = (process.env.NEXT_PUBLIC_SIGNUP_ACCESS_KEY || "").trim();
  const providedKey = (firstQueryValue(query?.access) || "").trim();
  if (expectedKey && providedKey && providedKey === expectedKey) {
    return providedKey;
  }
  return undefined;
}

export function isSalesOnboardingSignup(query) {
  const allow = firstQueryValue(query?.allow);
  return allow === "1" || allow === "true";
}

/**
 * individual | team — from signup URL rules. Events is the team product, so
 * signups default to team; individual self-serve (Olai) lives in olai-frontend.
 */
export function resolvePlanSegmentFromQuery(query) {
  if (isSalesOnboardingSignup(query)) return "team";
  const plan = String(firstQueryValue(query?.plan) || "").trim().toLowerCase();
  const planSegment = String(firstQueryValue(query?.plan_segment) || "")
    .trim()
    .toLowerCase();
  if (plan === "individual" || planSegment === "individual") {
    return "individual";
  }
  return "team";
}

export function signupRequestExtrasFromQuery(query) {
  const extras = {};
  const accessKey = signupAccessKeyFromQuery(query);
  if (accessKey) {
    extras.access_key = accessKey;
  }
  if (isSalesOnboardingSignup(query)) {
    extras.sales_allow = true;
  }
  const planSegment = resolvePlanSegmentFromQuery(query);
  extras.plan_segment = planSegment;
  extras.product = "events";
  if (planSegment === "team") {
    extras.plan = "team";
  }
  return extras;
}

const PENDING_PLAN_SEGMENT_KEY = "pana_pending_plan_segment";

export function rememberPendingPlanSegment(query) {
  if (typeof window === "undefined") return;
  try {
    sessionStorage.setItem(
      PENDING_PLAN_SEGMENT_KEY,
      resolvePlanSegmentFromQuery(query),
    );
  } catch {
    // ignore
  }
}

export function consumePendingPlanSegment() {
  if (typeof window === "undefined") return null;
  try {
    const value = sessionStorage.getItem(PENDING_PLAN_SEGMENT_KEY);
    sessionStorage.removeItem(PENDING_PLAN_SEGMENT_KEY);
    if (value === "team" || value === "individual") return value;
  } catch {
    // ignore
  }
  return null;
}

export function peekPendingPlanSegment() {
  if (typeof window === "undefined") return null;
  try {
    const value = sessionStorage.getItem(PENDING_PLAN_SEGMENT_KEY);
    if (value === "team" || value === "individual") return value;
  } catch {
    // ignore
  }
  return null;
}

/**
 * Read plan_segment from getMe().
 * Explicit signup metadata wins. Unset / legacy → team (ignore schema-default
 * workspace.plan_segment=individual when metadata was never set).
 */
export function getPlanSegmentFromMe(me) {
  const fromUser = me?.user?.metadata?.plan_segment;
  if (fromUser === "team" || fromUser === "individual") return fromUser;
  const fromWsMeta = me?.active_workspace?.metadata?.plan_segment;
  if (fromWsMeta === "team" || fromWsMeta === "individual") return fromWsMeta;
  return "team";
}

export function isTeamPlanSegment(segment) {
  return segment === "team";
}

/** Paths (workspace-relative suffix) restricted to team plan. */
export const TEAM_ONLY_PATH_PREFIXES = [
  "/discover",
  "/events",
  "/calendar",
  "/tasks",
  "/assets",
  "/meetups",
  "/create",
  "/email-campaigns",
  "/linkedin-campaigns",
  "/whatsapp-campaigns",
  "/dashboard",
  "/business-cards",
  "/insights",
];

/** Paths (workspace-relative suffix) restricted to individual plan. */
export const INDIVIDUAL_ONLY_PATH_PREFIXES = [
  "/home",
  "/business-card",
  "/email-signature",
  "/qr-code",
  "/virtual-backgrounds",
  "/meetings",
  "/expense",
  "/inbox",
  "/follow-ups",
  "/insight",
];

const EVENT_DETAIL_RE =
  /^\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(\/|$)/i;

function pathMatchesPrefixes(suffix, prefixes) {
  if (!suffix) return false;
  const path = suffix.startsWith("/") ? suffix : `/${suffix}`;
  const base = path.split("?")[0];
  return prefixes.some(
    (prefix) => base === prefix || base.startsWith(`${prefix}/`),
  );
}

export function isTeamOnlyWorkspacePath(suffix) {
  if (!suffix) return false;
  const path = suffix.startsWith("/") ? suffix : `/${suffix}`;
  const base = path.split("?")[0];
  if (EVENT_DETAIL_RE.test(base)) return true;
  return pathMatchesPrefixes(suffix, TEAM_ONLY_PATH_PREFIXES);
}

// Brand kit pages: team (Events) workspaces open them from the main sidebar too.
const SHARED_PATH_PREFIXES = [
  "/business-card",
  "/email-signature",
  "/virtual-backgrounds",
  "/qr-code",
];

export function isIndividualOnlyWorkspacePath(suffix) {
  if (pathMatchesPrefixes(suffix, SHARED_PATH_PREFIXES)) return false;
  return pathMatchesPrefixes(suffix, INDIVIDUAL_ONLY_PATH_PREFIXES);
}

export const INDIVIDUAL_HOME_SUFFIX = "/home";
export const TEAM_HOME_SUFFIX = "/dashboard";

export function homeSuffixForPlanSegment(segment) {
  return segment === "individual" ? INDIVIDUAL_HOME_SUFFIX : TEAM_HOME_SUFFIX;
}

export function parseCrossProductLoginError(error) {
  if (!error || typeof error !== "string" || !error.startsWith("{")) return null;
  try {
    const data = JSON.parse(error);
    if (
      data?.code === "ACCOUNT_ON_EVENTS" ||
      data?.code === "ACCOUNT_ON_OLAI" ||
      data?.code === "REQUEST_ACCESS"
    ) {
      return {
        code: data.code,
        name: data.name || "",
        workspaceName: data.workspace_name || "",
      };
    }
  } catch {
    return null;
  }
  return null;
}

export const APPLICATION_LOGIN_FAILURE_MESSAGE =
  "Something went wrong. Please try again.";

export function isApplicationLoginFailure(error) {
  const text = String(error || "");
  return (
    /application failed to respond/i.test(text) ||
    /failed to connect to backend/i.test(text) ||
    /invalid response from login endpoint/i.test(text) ||
    /^Login failed \((?:5\d\d|0)\)/.test(text)
  );
}

export function resolveLoginErrorMessage(error) {
  if (!error || error === "CredentialsSignin") {
    return "Invalid email or password. Please check your credentials and try again.";
  }
  if (
    error === "USER_NOT_FOUND" ||
    String(error).includes("No account found with this email")
  ) {
    return "No account found with this email. Contact support to get access.";
  }
  return String(error);
}
