import { useState, useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/router";
import { signIn, signOut, useSession } from "next-auth/react";
import toast from "react-hot-toast";
import { Eye, EyeOff } from "lucide-react";
import { Input } from "@/components/ui/input";
import { CrossProductNotice } from "@/components/auth/CrossProductNotice";
import apiClient from "../lib/apiClient";
import {
  authWordmark,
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
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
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
    if (err.code === "ACCOUNT_ON_EVENTS") {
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
        if (eligibility.code === "ACCOUNT_ON_EVENTS") {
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
          return;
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

    if (!inviteDetails && !isOlaiSignup && !formData.company_name.trim()) {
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
      if (code === "ACCOUNT_ON_EVENTS") {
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
  const wordmark = authWordmark(router.query);
  const isOlaiSignup = wordmark.alt === "Pana Olai";

  return (
    <div className="bg-white flex gap-10 items-center justify-center px-10 min-h-screen">

      {/* Right Side - Signup Form */}
      <div className="flex flex-col gap-8 items-center min-w-[390px] px-24 py-16 rounded-2xl">
        {/* Logo */}
        <div className="flex gap-1 items-center justify-center px-2 py-1 rounded-lg w-full">
          <div className="relative w-[186px] h-auto flex items-center justify-center">
            <img
              src={wordmark.src}
              alt={wordmark.alt}
              className="h-10 w-auto object-contain"
            />
          </div>
        </div>

        {token && loadingInvite && !inviteDetails && !inviteError ? (
          <div
            className="w-full flex items-center justify-center gap-2 py-4 text-sm text-[#6f6f6f]"
            role="status"
            aria-live="polite"
          >
            <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-[#E56339] border-t-transparent" />
            Loading invite details…
          </div>
        ) : null}

        {token && inviteError ? (
          <div className="w-full p-4 bg-red-50 border border-red-200 rounded-lg space-y-3 text-left">
            <p className="text-sm font-semibold text-red-900">
              {resolveInviteErrorCopy(inviteError).title}
            </p>
            <p className="text-sm text-red-800">
              {resolveInviteErrorCopy(inviteError).description}
            </p>
            <Link
              href={`/login?callbackUrl=${encodeURIComponent(`/invite/accept?token=${encodeURIComponent(token)}`)}`}
              className="inline-flex text-sm font-medium text-red-900 underline"
            >
              Sign in
            </Link>
          </div>
        ) : null}

        {/* Invite Banner */}
        {inviteDetails && (
          <div className="w-full p-4 bg-orange-50 border border-orange-200 rounded-lg space-y-2">
            <p className="text-sm text-orange-800">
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
                  href={`/login?callbackUrl=${encodeURIComponent(`/invite/accept?token=${encodeURIComponent(token)}`)}`}
                  className="font-medium underline text-orange-950"
                >
                  Sign in
                </Link>{" "}
                to accept the invite.
              </p>
            ) : null}
          </div>
        )}

        {/* Form Header */}
        <div className="flex flex-col gap-3 items-center justify-center w-full">
          <div className="flex flex-col font-medium items-center justify-center text-[#1a1a1a] text-2xl w-full">
            <p className="leading-[1.25] whitespace-pre-wrap">
              {inviteDetails
                ? inviteDetails.user_exists
                  ? "Sign in instead, or create only if this isn’t your account."
                  : "Create your account to join."
                : isOlaiSignup
                  ? "Create your Pana Olai account."
                  : "Create your event workspace."}
            </p>
          </div>
          <div className="flex flex-col font-normal items-center justify-center text-[#4a4a4a] text-sm w-full">
            <p className="leading-[1.25] whitespace-pre-wrap">
              {inviteDetails
                ? `Sign up to join ${inviteDetails.workspace_name} and start collaborating.`
                : isOlaiSignup
                  ? "Share your card, capture the people you meet and follow up, all from one app."
                  : "Plan events, track results, and grow your pipeline."}
            </p>
          </div>
        </div>

        {/* Form Fields */}
        <div className="flex flex-col gap-6 items-start justify-center w-full">
          {googleAuthEnabled ? (
            <>
              <button
                type="button"
                onClick={handleGoogleSignIn}
                disabled={!!domainBlockedInfo && !inviteDetails}
                className="border border-[#e5e7eb] border-solid flex gap-4 h-[52px] items-center justify-center px-4 py-3 rounded-lg w-full hover:bg-gray-50 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <svg className="w-6 h-6" viewBox="0 0 24 24">
                  <path
                    fill="#4285F4"
                    d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                  />
                </svg>
                <div className="flex flex-col font-medium justify-center leading-[0] text-[#1a1a1a] text-sm whitespace-nowrap">
                  <p className="leading-[1.25]">Sign up with Google</p>
                </div>
              </button>

              <div className="flex gap-3 items-center relative w-full">
                <div className="flex-1 h-0 relative">
                  <div className="absolute inset-[-1px_0_0_0] border-t border-[#e5e7eb]"></div>
                </div>
                <p className="font-medium leading-[1.45] text-[#6f6f6f] text-sm text-center">
                  Or continue with email
                </p>
                <div className="flex-1 h-0 relative">
                  <div className="absolute inset-[-1px_0_0_0] border-t border-[#e5e7eb]"></div>
                </div>
              </div>
            </>
          ) : null}

          {/* Form Inputs */}
          <div className="flex flex-col gap-4 w-full">
            {!inviteDetails && accountConflict?.code === "ACCOUNT_ON_EVENTS" ? (
              <CrossProductNotice
                name={accountConflict.name}
                onUseDifferentEmail={() => {
                  setAccountConflict(null);
                  setFormData((prev) => ({ ...prev, email: "" }));
                }}
              />
            ) : null}

            {!inviteDetails && !accountConflict && domainBlockedInfo ? (
              <div className="w-full rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950 space-y-3">
                <p className="font-medium">
                  Your team is already on{" "}
                  {domainBlockedInfo.workspaceName
                    ? `${domainBlockedInfo.workspaceName} — `
                    : ""}
                  this platform.
                </p>
                <p className="text-amber-900 max-w-[300px]">
                  Request access and your workspace admin will get an email to
                  approve you. Once approved, you&apos;ll receive a normal invite
                  link to join.
                </p>
                {accessRequestSent ? (
                  <p className="text-amber-900 font-medium">
                    Request sent. You&apos;ll hear back once your admin approves.
                  </p>
                ) : (
                  <button
                    type="button"
                    onClick={handleRequestAccess}
                    disabled={requestAccessLoading}
                    className="w-full rounded-lg bg-[#E56339] px-4 py-3 text-sm font-medium text-white hover:bg-[#ca5732] disabled:opacity-50"
                  >
                    {requestAccessLoading ? "Sending…" : "Request access"}
                  </button>
                )}
                <p className="text-amber-900">
                  Want your own Olai account?{" "}
                  <button
                    type="button"
                    onClick={() => {
                      setDomainBlockedInfo(null);
                      setAccessRequestSent(false);
                      setFormData((prev) => ({ ...prev, email: "" }));
                    }}
                    className="font-medium underline"
                  >
                    Sign up with a different email address
                  </button>
                  .
                </p>
              </div>
            ) : null}

            {/* Name */}
            <Input
              id="name"
              name="name"
              placeholder={isOlaiSignup ? "Full name" : "Enter your full name"}
              required
              value={formData.name}
              onChange={handleChange}
              className="border border-[#e5e7eb] border-solid p-4 rounded-lg w-full placeholder:text-[#6f6f6f] focus:ring-0 focus-visible:ring-0"
            />

            {/* Email */}
            <Input
              id="email"
              name="email"
              type="email"
              autoComplete="email"
              placeholder={isOlaiSignup ? "Email" : "Work Email"}
              required
              value={formData.email}
              onChange={handleChange}
              onBlur={handleEmailBlur}
              readOnly={!!inviteDetails}
              className={`border border-[#e5e7eb] border-solid p-4 rounded-lg w-full placeholder:text-[#6f6f6f] focus:ring-0 focus-visible:ring-0 ${inviteDetails ? "bg-gray-50 cursor-not-allowed" : ""
                }`}
            />

            {!inviteDetails ? (
              <Input
                id="company_name"
                name="company_name"
                placeholder={isOlaiSignup ? "Company (optional)" : "Company name"}
                required={!isOlaiSignup}
                value={formData.company_name}
                onChange={handleChange}
                className="border border-[#e5e7eb] border-solid p-4 rounded-lg w-full placeholder:text-[#6f6f6f] focus:ring-0 focus-visible:ring-0"
              />
            ) : null}

            {/* Password */}
            <div className="relative w-full">
              <Input
                id="password"
                name="password"
                type={showPassword ? "text" : "password"}
                autoComplete="new-password"
                minLength={8}
                placeholder="Password"
                required
                value={formData.password}
                onChange={handleChange}
                className="border border-[#e5e7eb] border-solid p-4 pr-10 rounded-lg w-full placeholder:text-[#6f6f6f] focus:ring-0 focus-visible:ring-0"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                className="absolute right-3 top-1/2 -translate-y-1/2 flex items-center justify-center"
              >
                {showPassword ? (
                  <Eye className="w-4 h-4 text-[#6f6f6f]" />
                ) : (
                  <EyeOff className="w-4 h-4 text-[#6f6f6f]" />
                )}
              </button>
            </div>

            {/* Confirm Password */}
            <div className="relative w-full">
              <Input
                id="confirm_password"
                name="confirm_password"
                type={showConfirmPassword ? "text" : "password"}
                autoComplete="new-password"
                minLength={8}
                placeholder={isOlaiSignup ? "Confirm password" : "Confirm Password"}
                required
                value={formData.confirm_password}
                onChange={handleChange}
                className="border border-[#e5e7eb] border-solid p-4 pr-10 rounded-lg w-full placeholder:text-[#6f6f6f] focus:ring-0 focus-visible:ring-0"
              />
              <button
                type="button"
                onClick={() => setShowConfirmPassword((prev) => !prev)}
                className="absolute right-3 top-1/2 -translate-y-1/2 flex items-center justify-center"
              >
                {showConfirmPassword ? (
                  <Eye className="w-4 h-4 text-[#6f6f6f]" />
                ) : (
                  <EyeOff className="w-4 h-4 text-[#6f6f6f]" />
                )}
              </button>
            </div>
          </div>

          {error && (
            <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive w-full">
              {error}
            </div>
          )}

          {/* Create Account Button */}
          <button
            onClick={handleSubmit}
            className="bg-[#E56339] cursor-pointer flex items-center justify-center p-3 rounded-lg w-full hover:bg-[#ca5732] disabled:opacity-50 disabled:cursor-not-allowed transition-all"
            disabled={
              loading ||
              !!inviteError ||
              (!!domainBlockedInfo && !inviteDetails && !accessRequestSent) ||
              !!accountConflict
            }
          >
            <div className="flex flex-col font-medium justify-center leading-[0] text-white text-sm text-left whitespace-nowrap">
              <p className="leading-[1.25]">
                {loading
                  ? "Creating account..."
                  : isOlaiSignup
                    ? "Create my account"
                    : "Create Account"}
              </p>
            </div>
          </button>

          {/* Already have account link */}
          <p className="font-medium leading-[1.45] text-[#6f6f6f] text-sm text-center w-full">
            <span className="font-normal">Already have an account? </span>
            <Link
              href="/login"
              className="[text-underline-position:from-font] decoration-solid text-[#3f96ff] underline"
            >
              Sign in
            </Link>
          </p>

          {/* Terms and Privacy */}
          <div className="font-normal leading-[0] text-[#666] text-sm text-center w-full whitespace-pre-wrap">
            <p className="leading-6 mb-0">
              <span className="font-normal">
                By signing up, you agree to {wordmark.alt === "Pana Olai" ? "Pana Olai's" : "Pana Outbound"}{" "}
              </span>
              <Link
                href="https://www.pana.space/terms-and-conditions"
                className="[text-decoration-skip-ink:none] [text-underline-position:from-font] decoration-solid font-medium text-[#3f96ff] underline"
              >
                Terms of Use
              </Link>
              <span className="font-normal"> and</span>
            </p>
            <p className="leading-6">
              <Link
                href="https://www.pana.space/privacy-policy"
                className="[text-decoration-skip-ink:none] [text-underline-position:from-font] decoration-solid font-medium text-[#3f96ff] underline"
              >
                Privacy Policy
              </Link>
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
