import { useState, useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/router";
import { signIn, signOut, useSession } from "next-auth/react";
import toast from "react-hot-toast";
import { Input } from "@/components/ui/input";
import { CrossProductNotice } from "@/components/auth/CrossProductNotice";
import {
  AuthDivider,
  AuthError,
  AuthHeader,
  AuthShell,
  AuthTabs,
  AuthLegal,
  GoogleButton,
  PasswordInput,
  authInputClass,
  authPrimaryButtonClass,
} from "@/components/auth/AuthShell";
import apiClient from "../lib/apiClient";
import {
  isSignupPageAllowed,
  showGoogleAuth,
  signupRequestExtrasFromQuery,
  rememberPendingPlanSegment,
  resolvePlanSegmentFromQuery,
} from "../lib/authConfig";
import {
  resolveInviteErrorCopy,
  resolveInviteInlineError,
} from "../lib/inviteMessages";
import {
  captureProductEvent,
  rememberPendingLoginMethod,
} from "@/lib/posthog-client";
import { isExcludedAnalyticsEmail } from "@/lib/posthogEnabled";

export default function Signup() {
  const router = useRouter();
  const { data: session, status: sessionStatus } = useSession();
  const tokenRaw = router.query.token;
  const token = Array.isArray(tokenRaw) ? tokenRaw[0] : tokenRaw;
  const [formData, setFormData] = useState({
    name: "",
    email: "",
    company_name: "",
    password: "",
    confirm_password: "",
  });
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [inviteDetails, setInviteDetails] = useState(null);
  const [inviteError, setInviteError] = useState(null);
  const [loadingInvite, setLoadingInvite] = useState(false);
  const [domainBlockedInfo, setDomainBlockedInfo] = useState(null);
  const [accountConflict, setAccountConflict] = useState(null);
  const [accessRequestSent, setAccessRequestSent] = useState(false);
  const [requestAccessLoading, setRequestAccessLoading] = useState(false);

  useEffect(() => {
    if (!router.isReady) return;
    if (isSignupPageAllowed(router.query)) {
      rememberPendingPlanSegment(router.query);
      return;
    }
    router.replace("/login");
  }, [router.isReady, router.query, router]);

  useEffect(() => {
    if (token) {
      loadInviteDetails(token);
    }
  }, [token]);

  useEffect(() => {
    const err = session?.backendAuthError;
    if (!err) return;
    if (err.code === "ACCOUNT_ON_OLAI" || err.code === "REQUEST_ACCESS") {
      setAccountConflict({
        code: err.code,
        name: err.name || "",
        workspaceName: err.workspace_name || "",
      });
      signOut({ redirect: false });
      return;
    }
    if (err.code !== "DOMAIN_CLAIMED") return;
    setDomainBlockedInfo({
      workspaceName: err.workspace_name,
      fromGoogle: true,
    });
    toast.error(
      err.message ||
      "Your team is already on this platform. Request access to join them.",
    );
    signOut({ redirect: false });
  }, [session]);

  useEffect(() => {
    if (sessionStatus !== "authenticated") return;
    if (inviteDetails || token) return;
    if (session?.error) return;
    if (session?.accessToken && session?.user?.email) {
      router.replace("/onboarding/");
    }
  }, [sessionStatus, session, inviteDetails, token, router]);

  const handleRequestAccess = async () => {
    if (!formData.email?.trim() || !formData.name?.trim()) {
      toast.error("Please enter your name and work email first.");
      return;
    }
    setRequestAccessLoading(true);
    try {
      await apiClient.requestDomainAccess({
        email: formData.email.trim(),
        name: formData.name.trim(),
      });
      setAccessRequestSent(true);
      toast.success(
        "Request sent. You'll hear back once your admin approves.",
      );
    } catch (e) {
      toast.error(e.message || "Could not send request.");
    } finally {
      setRequestAccessLoading(false);
    }
  };

  const loadInviteDetails = async (inviteToken) => {
    setLoadingInvite(true);
    setInviteError(null);
    try {
      const details = await apiClient.getInviteDetails(inviteToken);
      setInviteDetails(details);
      if (details.invited_email) {
        setFormData((prev) => ({
          ...prev,
          email: details.invited_email,
          company_name: details.workspace_name || prev.company_name,
        }));
      } else if (details.workspace_name) {
        setFormData((prev) => ({
          ...prev,
          company_name: details.workspace_name,
        }));
      }
    } catch (err) {
      setInviteDetails(null);
      setInviteError({
        code: err?.code || "",
        message: err?.message || "",
      });
      toast.error(resolveInviteInlineError(err));
    } finally {
      setLoadingInvite(false);
    }
  };

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData({ ...formData, [name]: value });
    setError("");
    setDomainBlockedInfo(null);
    setAccountConflict(null);
    setAccessRequestSent(false);
  };

  const handleEmailBlur = async () => {
    const email = formData.email?.trim();
    if (!email || inviteDetails) return;
    try {
      const eligibility = await apiClient.signupEligibility({
        email,
        ...signupRequestExtrasFromQuery(router.query),
      });
      if (eligibility && !eligibility.allowed) {
        if (
          eligibility.code === "ACCOUNT_ON_OLAI" ||
          eligibility.code === "REQUEST_ACCESS"
        ) {
          setError("");
          setDomainBlockedInfo(null);
          setAccountConflict({
            code: eligibility.code,
            name: eligibility.name || formData.name,
            workspaceName: eligibility.workspace_name || "",
          });
          return;
        }
        if (eligibility.code === "EMAIL_ALREADY_EXISTS") {
          setDomainBlockedInfo(null);
          setAccountConflict(null);
          setError(eligibility.error || "A user with this email already exists.");
          return;
        }
        if (eligibility.code === "DOMAIN_CLAIMED") {
          setError("");
          setAccountConflict(null);
          setDomainBlockedInfo({
            workspaceName: eligibility.workspace_name,
            fromGoogle: false,
          });
          setAccessRequestSent(false);
        }
      }
    } catch {
      // Non-blocking — signup submit still validates domain claim
    }
    try {
      const res = await apiClient.suggestCompany(email);
      if (res?.suggestion) {
        setFormData((prev) => ({
          ...prev,
          company_name: prev.company_name?.trim() ? prev.company_name : res.suggestion,
        }));
      }
    } catch {
      // Non-blocking — user can enter company manually
    }
  };

  const handleGoogleSignIn = async () => {
    try {
      rememberPendingPlanSegment(router.query);
      const extras = new URLSearchParams();
      const planSegment = resolvePlanSegmentFromQuery(router.query);
      if (planSegment === "team") {
        extras.set("plan", "team");
      }
      if (router.query.allow === "1" || router.query.allow === "true") {
        extras.set("allow", "1");
      }
      const qs = extras.toString();
      const callbackUrl = token
        ? `/invite/accept?token=${encodeURIComponent(token)}`
        : qs
          ? `/signup?${qs}`
          : "/signup";
      rememberPendingLoginMethod("google");
      await signIn("google", { callbackUrl });
    } catch (error) {
      toast.error("Google sign in failed");
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setLoading(true);

    if (formData.password !== formData.confirm_password) {
      setError("Passwords do not match");
      setLoading(false);
      return;
    }

    if (formData.password.length < 8) {
      setError("Password must be at least 8 characters");
      setLoading(false);
      return;
    }

    if (!inviteDetails && !formData.company_name.trim()) {
      setError("Company name is required");
      setLoading(false);
      return;
    }

    try {
      let response;
      let redirectPath = "/onboarding/";

      if (token && inviteDetails) {
        await apiClient.signupWithInvite(
          token,
          formData.name,
          formData.password,
          inviteDetails.workspace_name || formData.company_name,
        );
        const loginEmail =
          inviteDetails.invited_email || formData.email;
        if (!isExcludedAnalyticsEmail(loginEmail)) {
          captureProductEvent("user_signed_up", {
            method: "invite",
            has_invite: true,
          });
        }
        const signInResult = await signIn("credentials", {
          email: loginEmail,
          password: formData.password,
          redirect: false,
          callbackUrl: "/dashboard",
        });
        if (signInResult?.error) {
          toast.success(
            "Account created. Please sign in with your email and password.",
          );
          const returnTo = `/invite/accept?token=${encodeURIComponent(token)}`;
          router.push(`/login?callbackUrl=${encodeURIComponent(returnTo)}`);
          return;
        }
        toast.success(
          `Account created and joined ${inviteDetails.workspace_name}!`,
        );
        router.push("/");
        return;
      }

      response = await apiClient.signup({
        name: formData.name,
        email: formData.email,
        password: formData.password,
        company_name: formData.company_name.trim(),
        ...signupRequestExtrasFromQuery(router.query),
      });

      if (!isExcludedAnalyticsEmail(formData.email)) {
        captureProductEvent("user_signed_up", {
          method: "credentials",
          has_invite: false,
        });
      }

      const result = await signIn("credentials", {
        email: formData.email,
        password: formData.password,
        redirect: false,
        callbackUrl: "/onboarding/",
      });

      if (result?.error) {
        toast.success("Account created successfully! Please login.");
        router.push("/login?message=AccountCreated");
        return;
      }

      toast.success("Account created successfully!");
      setTimeout(() => {
        router.push(redirectPath);
      }, 100);
    } catch (err) {
      const details = err.details || {};
      const code = details.code;
      if (code === "ACCOUNT_ON_OLAI" || code === "REQUEST_ACCESS") {
        setError("");
        setDomainBlockedInfo(null);
        setAccountConflict({
          code,
          name: details.name || formData.name,
          workspaceName: details.workspace_name || "",
        });
        return;
      }
      if (code === "DOMAIN_CLAIMED") {
        const msg =
          details.detail ||
          details.error ||
          "Your team is already on this platform. Request access to join them.";
        setError("");
        setAccountConflict(null);
        setDomainBlockedInfo({
          workspaceName: details.workspace_name,
          fromGoogle: false,
        });
        toast.error(msg);
        return;
      }
      setDomainBlockedInfo(null);
      setAccountConflict(null);
      const errorMessage =
        resolveInviteInlineError(err) ||
        err.message ||
        "Signup failed. Please try again.";
      setError(errorMessage);
      toast.error(errorMessage);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    document.documentElement.classList.add("auth-scrollable");

    return () => {
      document.documentElement.classList.remove("auth-scrollable");
    };
  }, []);

  const googleAuthEnabled = showGoogleAuth();

  const signinHref = token
    ? `/login?callbackUrl=${encodeURIComponent(`/invite/accept?token=${encodeURIComponent(token)}`)}`
    : "/login";

  return (
    <AuthShell side="signup">
      <AuthTabs active="signup" signinHref={signinHref} />

      {token && loadingInvite && !inviteDetails && !inviteError ? (
        <div
          className="mb-6 flex w-full items-center justify-center gap-2 py-4 text-sm text-[#6f6f6f]"
          role="status"
          aria-live="polite"
        >
          <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-primary border-t-transparent" />
          Loading invite details…
        </div>
      ) : null}

      {token && inviteError ? (
        <div className="mb-6 space-y-3 rounded-xl border border-red-100 bg-red-50 p-4 text-left">
          <p className="text-sm font-semibold text-red-900">
            {resolveInviteErrorCopy(inviteError).title}
          </p>
          <p className="text-sm text-red-800">
            {resolveInviteErrorCopy(inviteError).description}
          </p>
          <Link
            href={signinHref}
            className="inline-flex text-sm font-medium text-red-900 underline"
          >
            Sign in
          </Link>
        </div>
      ) : null}

      {/* Invite Banner */}
      {inviteDetails && (
        <div className="mb-6 space-y-2 rounded-xl border border-orange-100 bg-orange-50/70 p-4">
          <p className="text-sm text-orange-900">
            <span className="font-medium">
              {inviteDetails.invited_by_name || "Someone"}
            </span>{" "}
            invited you to join{" "}
            <span className="font-semibold">
              {inviteDetails.workspace_name}
            </span>{" "}
            as{" "}
            <span className="font-medium">
              {inviteDetails.role?.replace("_", " ")}
            </span>
          </p>
          {inviteDetails.user_exists ? (
            <p className="text-sm text-orange-900">
              An account already exists for this email.{" "}
              <Link
                href={signinHref}
                className="font-medium text-orange-950 underline"
              >
                Sign in
              </Link>{" "}
              to accept the invite.
            </p>
          ) : null}
        </div>
      )}

      <AuthHeader
        title={
          inviteDetails
            ? inviteDetails.user_exists
              ? "Sign in instead, or create only if this isn’t your account."
              : "Create your account to join."
            : "Put your outbound on autopilot."
        }
        subtitle={
          inviteDetails
            ? `Sign up to join ${inviteDetails.workspace_name} and start collaborating.`
            : "Enter your website and the agent finds, emails and follows up with your buyers."
        }
      />

      {googleAuthEnabled ? (
        <>
          <GoogleButton
            onClick={handleGoogleSignIn}
            disabled={!!domainBlockedInfo && !inviteDetails}
          >
            Continue with Google
          </GoogleButton>
          <AuthDivider />
        </>
      ) : null}

      <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-3">
        {!inviteDetails && accountConflict ? (
          <CrossProductNotice
            code={accountConflict.code}
            name={accountConflict.name}
            workspaceName={accountConflict.workspaceName}
            onUseDifferentEmail={() => {
              setAccountConflict(null);
              setFormData((prev) => ({ ...prev, email: "" }));
            }}
            onRequestAccess={handleRequestAccess}
            requestAccessLoading={requestAccessLoading}
            accessRequestSent={accessRequestSent}
          />
        ) : null}

        {!inviteDetails && !accountConflict && domainBlockedInfo ? (
          <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950">
            <p className="font-medium">
              Your team is already on{" "}
              {domainBlockedInfo.workspaceName
                ? `${domainBlockedInfo.workspaceName} — `
                : ""}
              this platform.
            </p>
            <p className="text-amber-900">
              Request access and your workspace admin will get an email to
              approve you. Once approved, you&apos;ll receive a normal invite
              link to join.
            </p>
            {accessRequestSent ? (
              <p className="font-medium text-amber-900">
                Request sent. You&apos;ll hear back once your admin approves.
              </p>
            ) : (
              <button
                type="button"
                onClick={handleRequestAccess}
                disabled={requestAccessLoading}
                className="w-full rounded-xl bg-[#111] px-4 py-3 text-sm font-medium text-white hover:bg-[#262626] disabled:opacity-50"
              >
                {requestAccessLoading ? "Sending…" : "Request access"}
              </button>
            )}
          </div>
        ) : null}

        <Input
          id="name"
          name="name"
          autoComplete="name"
          aria-label="Full name"
          placeholder="Enter your full name"
          required
          value={formData.name}
          onChange={handleChange}
          className={authInputClass}
        />

        <Input
          id="email"
          name="email"
          type="email"
          autoComplete="email"
          aria-label="Work email"
          placeholder="Work Email"
          required
          value={formData.email}
          onChange={handleChange}
          onBlur={handleEmailBlur}
          readOnly={!!inviteDetails}
          className={`${authInputClass} ${inviteDetails ? "cursor-not-allowed bg-[#f7f7f5] text-[#6b6b67]" : ""}`}
        />

        {!inviteDetails ? (
          <Input
            id="company_name"
            name="company_name"
            autoComplete="organization"
            aria-label="Company name"
            placeholder="Company name"
            required
            value={formData.company_name}
            onChange={handleChange}
            className={authInputClass}
          />
        ) : null}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <PasswordInput
            id="password"
            name="password"
            autoComplete="new-password"
            minLength={8}
            aria-label="Password"
            placeholder="Password"
            required
            value={formData.password}
            onChange={handleChange}
          />
          <PasswordInput
            id="confirm_password"
            name="confirm_password"
            autoComplete="new-password"
            minLength={8}
            aria-label="Confirm password"
            placeholder="Confirm Password"
            required
            value={formData.confirm_password}
            onChange={handleChange}
          />
        </div>
        <p className="-mt-1 text-xs text-[#9a9a96]">At least 8 characters.</p>

        <AuthError>{error}</AuthError>

        <button
          type="submit"
          className={authPrimaryButtonClass}
          disabled={
            loading ||
            !!inviteError ||
            (!!domainBlockedInfo && !inviteDetails && !accessRequestSent) ||
            (!!accountConflict && accountConflict.code !== "REQUEST_ACCESS")
          }
        >
          {loading ? "Creating account..." : "Create Account"}
        </button>
      </form>

      <p className="mt-6 text-center text-sm text-[#77776f]">
        Already have an account?{" "}
        <Link
          href={signinHref}
          className="font-medium text-[#111] underline decoration-[#d6d6d3] underline-offset-4 hover:decoration-[#111]"
        >
          Sign in
        </Link>
      </p>

      <AuthLegal
        termsHref="https://www.pana.space/terms-and-conditions"
        privacyHref="https://www.pana.space/privacy-policy"
        termsLabel="Terms of Use"
      />
    </AuthShell>
  );
}
