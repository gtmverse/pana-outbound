/**
 * Signup access gates and login error helpers.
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

  // Plain `/signup` is open self-serve.
  if (!plan) return true;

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

/** Body fields sent with signup / eligibility checks. Every workspace is a team workspace. */
export function signupRequestExtrasFromQuery(query) {
  const extras = { plan_segment: "team", plan: "team" };
  const accessKey = signupAccessKeyFromQuery(query);
  if (accessKey) {
    extras.access_key = accessKey;
  }
  if (isSalesOnboardingSignup(query)) {
    extras.sales_allow = true;
  }
  return extras;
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
    return "No account found with this email. Check the address, or sign up for a new account.";
  }
  return String(error);
}
