import { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/router";
import { signIn, signOut, useSession } from "next-auth/react";
import toast from "react-hot-toast";
import { Input } from "@/components/ui/input";
import { EyeOff, Eye } from "lucide-react";
import apiClient from "@/lib/apiClient";
import { getWorkspaceScheduledDeletionRedirect } from "@/lib/workspaceScheduledDeletion";
import {
  authWordmark,
  APPLICATION_LOGIN_FAILURE_MESSAGE,
  isApplicationLoginFailure,
  parseCrossProductLoginError,
  resolveLoginErrorMessage,
  showGoogleAuth,
} from "@/lib/authConfig";
import { CrossProductNotice } from "@/components/auth/CrossProductNotice";
import {
  captureProductEvent,
  rememberPendingLoginMethod,
} from "@/lib/posthog-client";
import { isExcludedAnalyticsEmail } from "@/lib/posthogEnabled";

function firstQueryValue(value) {
  if (value == null) return undefined;
  return Array.isArray(value) ? value[0] : value;
}

function safeInternalRedirect(raw) {
  if (typeof raw !== "string" || !raw.startsWith("/") || raw.startsWith("//")) {
    return null;
  }
  return raw;
}

export default function Login() {
  const router = useRouter();
  const { data: session, status } = useSession();
  const clearedStaleSession = useRef(false);
  const { error: queryError, callbackUrl, next, deleted } = router.query;
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState(queryError || "");
  const [loading, setLoading] = useState(false);
  const [accountConflict, setAccountConflict] = useState(null);

  useEffect(() => {
    if (
      status === "authenticated" &&
      router.query.error === "SessionExpired"
    ) {
      signOut({
        redirect: false,
      });
    }
  }, [status, router.query.error]);

  // Already signed in and sent here by a resume link: continue to it.
  useEffect(() => {
    if (status !== "authenticated" || session?.error) return;
    const target = safeInternalRedirect(firstQueryValue(next));
    if (target) router.replace(target);
  }, [status, session, next, router]);

  useEffect(() => {
    if (clearedStaleSession.current || status === "loading") return;
    if (session?.error === "RefreshAccessTokenError") {
      clearedStaleSession.current = true;
      signOut({ redirect: false });
    }
  }, [session, status]);

  useEffect(() => {
    const err = session?.backendAuthError;
    if (!err || err.code !== "ACCOUNT_ON_EVENTS") return;
    setAccountConflict({
      code: err.code,
      name: err.name || "",
      workspaceName: err.workspace_name || "",
    });
    signOut({ redirect: false });
  }, [session]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setAccountConflict(null);
    setLoading(true);

    try {
      const result = await signIn("credentials", {
        email,
        password,
        redirect: false,
      });

      if (result?.error) {
        const conflict = parseCrossProductLoginError(result.error);
        if (conflict) {
          setAccountConflict(conflict);
          return;
        }
        if (isApplicationLoginFailure(result.error)) {
          toast.error(APPLICATION_LOGIN_FAILURE_MESSAGE);
          return;
        }
        const errorMessage = resolveLoginErrorMessage(result.error);
        throw new Error(errorMessage);
      }

      if (result?.ok) {
        toast.success("Logged in successfully!");
        if (!isExcludedAnalyticsEmail(email)) {
          captureProductEvent("user_logged_in", {
            method: "credentials",
          });
        }
        const queryRedirect =
          safeInternalRedirect(firstQueryValue(callbackUrl)) ||
          safeInternalRedirect(firstQueryValue(next));

        try {
          const me = await apiClient.getMe();
          const scheduledRedirect = getWorkspaceScheduledDeletionRedirect(me);
          if (scheduledRedirect) {
            window.location.replace(scheduledRedirect);
            return;
          }
        } catch {
          // fall through to default post-login redirect
        }

        // Full page navigation so the session cookie is always sent on the next
        // request (client router.push + getSession() often left users stuck on /login).
        window.location.replace(queryRedirect || "/");
        return;
      }
    } catch (err) {
      if (isApplicationLoginFailure(err?.message)) {
        toast.error(APPLICATION_LOGIN_FAILURE_MESSAGE);
        return;
      }
      const errorMessage = err.message || "Invalid email or password";
      setError(errorMessage);
      toast.error(errorMessage);
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    try {
      rememberPendingLoginMethod("google");
      await signIn("google", { callbackUrl: "/" });
    } catch (error) {
      toast.error("Google sign in failed");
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

  return (
    <div className="flex min-h-screen items-center justify-center bg-white px-6 py-10 sm:px-10">
      <div className="flex w-full max-w-[390px] flex-col items-center gap-8">
        {/* Logo */}
        <div className="flex gap-1 items-center justify-center px-2 py-1 rounded-lg w-full">
          <div className="h-auto flex items-center justify-center">
            <img
              src={wordmark.src}
              alt={wordmark.alt}
              className="h-10 w-auto object-contain"
            />
          </div>
        </div>

        {/* Form Header */}
        <div className="flex flex-col gap-3 items-center justify-center w-full">
          {accountConflict?.code === "ACCOUNT_ON_EVENTS" ? (
            <CrossProductNotice
              name={accountConflict.name}
              onUseDifferentEmail={() => router.push("/signup")}
            />
          ) : null}
          {deleted === "1" && (
            <div className="w-full rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
              Your account has been scheduled for deletion. Check your email for
              a cancellation link — valid for 7 days.
            </div>
          )}
          <div className="flex flex-col font-medium items-center justify-center text-[#1a1a1a] text-2xl w-full">
            <p className="leading-[1.25] whitespace-pre-wrap">Welcome back</p>
          </div>
          <div className="flex flex-col font-normal items-center justify-center text-[#4a4a4a] text-sm w-full">
            <p className="leading-[1.25] whitespace-pre-wrap">
              Sign in to your account to continue.
            </p>
          </div>
        </div>

        {/* Form Fields */}
        <div className="flex flex-col gap-6 items-center justify-center w-full">
          {googleAuthEnabled ? (
            <>
              <button
                type="button"
                onClick={handleGoogleSignIn}
                className="border border-[#e5e7eb] border-solid flex gap-4 h-[52px] items-center justify-center px-4 py-3 rounded-lg w-full hover:bg-gray-50 transition-all"
              >
                <div className="relative w-6 h-6">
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
                </div>
                <div className="flex flex-col font-medium justify-center leading-[0] text-[#1a1a1a] text-sm whitespace-nowrap">
                  <p className="leading-[1.25]">Sign in with Google</p>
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
          <form onSubmit={handleSubmit} className="flex flex-col gap-4 w-full">
            <Input
              id="email"
              name="email"
              type="email"
              autoComplete="email"
              placeholder="Email Address"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="flex w-full items-center rounded-lg border border-solid border-[#e5e7eb] p-4 placeholder:text-[#6f6f6f] focus-visible:border-[#E56339] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#E56339] focus-visible:ring-offset-0"
            />

            <div className="relative w-full">
              <Input
                id="password"
                name="password"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                placeholder="Password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="flex w-full items-center rounded-lg border border-solid border-[#e5e7eb] p-4 pr-10 placeholder:text-[#6f6f6f] focus-visible:border-[#E56339] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#E56339] focus-visible:ring-offset-0"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-[#6f6f6f] hover:text-[#1a1a1a]"
                aria-label={showPassword ? "Hide password" : "Show password"}
              >
                {showPassword ? (
                  <EyeOff className="w-4 h-4" />
                ) : (
                  <Eye className="w-4 h-4" />
                )}
              </button>
            </div>

            {error && (
              <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive w-full">
                <p className="font-medium">{error}</p>
              </div>
            )}

            {/* Sign In Button */}
            <button
              type="submit"
              className="bg-[#E56339] cursor-pointer flex items-center justify-center p-3 rounded-lg w-full hover:bg-[#ca5732] disabled:opacity-50 disabled:cursor-not-allowed transition-all"
              disabled={loading}
            >
              <div className="flex flex-col font-medium justify-center leading-[0] text-white text-sm text-left whitespace-nowrap">
                <p className="leading-[1.25]">
                  {loading ? "Signing in..." : "Sign In"}
                </p>
              </div>
            </button>

            {/* Forgot password link */}
            <Link
              href="/forgot-password"
              className="[text-underline-position:from-font] decoration-solid font-medium leading-[1.45] text-[#3f96ff] text-sm text-center underline w-full"
            >
              Forgot password?
            </Link>

            <p className="font-normal leading-[1.45] text-[#6f6f6f] text-sm text-center w-full">
              <span>New to Pana Olai, </span>
              <Link
                href="/signup"
                className="[text-underline-position:from-font] decoration-solid font-medium text-[#3f96ff] underline"
              >
                Sign up
              </Link>
            </p>
          </form>
          {/* Terms and Privacy */}
          <div className="font-normal leading-[0] text-[#666] text-sm text-center w-full whitespace-pre-wrap">
            <p className="leading-6 mb-0">
              <span className="font-normal">
                By signing up, you agree to {wordmark.alt === "Pana Olai" ? "Pana Olai" : "Pana Outbound"}{" "}
              </span>
              <Link
                href="https://www.pana.space/events/terms-and-conditions"
                className="[text-decoration-skip-ink:none] [text-underline-position:from-font] decoration-solid font-medium text-[#3f96ff] underline"
              >
                Terms of Service
              </Link>
              <span className="font-normal"> and</span>
            </p>
            <p className="leading-6">
              <span className="font-normal"> </span>
              <Link
                href="https://www.pana.space/events/privacy-policy"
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
