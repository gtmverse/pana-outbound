import { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/router";
import { signIn, signOut, useSession } from "next-auth/react";
import toast from "react-hot-toast";
import { ArrowRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import apiClient from "@/lib/apiClient";
import { getWorkspaceScheduledDeletionRedirect } from "@/lib/workspaceScheduledDeletion";
import {
  APPLICATION_LOGIN_FAILURE_MESSAGE,
  isApplicationLoginFailure,
  parseCrossProductLoginError,
  resolveLoginErrorMessage,
  showGoogleAuth,
} from "@/lib/authConfig";
import { CrossProductNotice } from "@/components/auth/CrossProductNotice";
import {
  AuthDivider,
  AuthError,
  AuthField,
  AuthFooterLinks,
  AuthHeader,
  AuthShell,
  GoogleButton,
  PasswordInput,
  authInputClass,
  authPrimaryButtonClass,
} from "@/components/auth/AuthShell";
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
  const [error, setError] = useState(queryError || "");
  const [loading, setLoading] = useState(false);
  const [accountConflict, setAccountConflict] = useState(null);
  const [accessRequestSent, setAccessRequestSent] = useState(false);
  const [requestAccessLoading, setRequestAccessLoading] = useState(false);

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

  useEffect(() => {
    if (clearedStaleSession.current || status === "loading") return;
    if (session?.error === "RefreshAccessTokenError") {
      clearedStaleSession.current = true;
      signOut({ redirect: false });
    }
  }, [session, status]);

  useEffect(() => {
    const err = session?.backendAuthError;
    if (!err || (err.code !== "ACCOUNT_ON_OLAI" && err.code !== "REQUEST_ACCESS")) {
      return;
    }
    setAccountConflict({
      code: err.code,
      name: err.name || "",
      workspaceName: err.workspace_name || "",
    });
    signOut({ redirect: false });
  }, [session]);

  const handleRequestAccess = async () => {
    if (!email?.trim()) {
      toast.error("Enter your email first.");
      return;
    }
    setRequestAccessLoading(true);
    try {
      await apiClient.requestDomainAccess({
        email: email.trim(),
        name: accountConflict?.name || email.trim(),
      });
      setAccessRequestSent(true);
      toast.success("Request sent. You'll hear back once your admin approves.");
    } catch (e) {
      toast.error(e.message || "Could not send request.");
    } finally {
      setRequestAccessLoading(false);
    }
  };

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

  return (
    <AuthShell side="signin">
      {accountConflict ? (
        <div className="mb-6">
          <CrossProductNotice
            code={accountConflict.code}
            name={accountConflict.name}
            workspaceName={accountConflict.workspaceName}
            onUseDifferentEmail={() => router.push("/signup")}
            onRequestAccess={handleRequestAccess}
            requestAccessLoading={requestAccessLoading}
            accessRequestSent={accessRequestSent}
          />
        </div>
      ) : null}
      {deleted === "1" && (
        <div className="mb-6 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Your account has been scheduled for deletion. Check your email for a
          cancellation link — valid for 7 days.
        </div>
      )}

      <AuthHeader
        title="Welcome back"
        subtitle="Sign in to see what your events returned."
      />

      {googleAuthEnabled ? (
        <>
          <GoogleButton onClick={handleGoogleSignIn}>
            Google
          </GoogleButton>
          <AuthDivider />
        </>
      ) : null}

      <form onSubmit={handleSubmit} className="flex flex-col gap-5">
        <AuthField label="Work email" htmlFor="email">
          <Input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            placeholder="you@company.com"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className={authInputClass}
          />
        </AuthField>

        <AuthField
          label="Password"
          htmlFor="password"
          action={
            <Link
              href="/forgot-password"
              className="text-[14px] font-medium text-[#111] underline decoration-[#bdbdb9] underline-offset-4 transition-colors hover:decoration-[#111]"
            >
              Forgot?
            </Link>
          }
        >
          <PasswordInput
            id="password"
            name="password"
            autoComplete="current-password"
            placeholder="Enter your password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </AuthField>

        <AuthError>{error}</AuthError>

        <button
          type="submit"
          className={cn(authPrimaryButtonClass, "mt-1")}
          disabled={loading}
        >
          {loading ? (
            "Signing in..."
          ) : (
            <>
              Sign in <ArrowRight className="h-4 w-4" strokeWidth={2.25} />
            </>
          )}
        </button>
      </form>

      <AuthFooterLinks
        links={[
          ["Terms and Conditions", "https://www.pana.space/events/terms-and-conditions"],
          ["Privacy Policy", "https://www.pana.space/events/privacy-policy"],
        ]}
      />
    </AuthShell>
  );
}
