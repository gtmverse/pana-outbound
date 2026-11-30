"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Eye, EyeOff } from "lucide-react";
import {
  ErrorNote,
  ExhibitorAuthLayout,
  SuccessNote,
  authButtonClass,
  authInputClass,
  linkClass,
} from "@/components/events/ExhibitorShell";
import {
  exhibitorFetch,
  getExhibitorToken,
  setExhibitorToken,
  type AccountPayload,
} from "@/lib/exhibitorApi";

export default function ExhibitorSignInPage() {
  const router = useRouter();
  const [mode, setMode] = useState<"signin" | "forgot">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  useEffect(() => {
    if (getExhibitorToken()) router.replace("/exhibitor/booths");
  }, [router]);

  const signIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await exhibitorFetch<AccountPayload>("/auth/login/", {
        method: "POST",
        json: { email: email.trim(), password },
        auth: false,
      });
      if (res.token) setExhibitorToken(res.token);
      router.replace(res.booths.length === 1 ? `/exhibitor/b/${res.booths[0].booth_code}` : "/exhibitor/booths");
    } catch (err: unknown) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const sendReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await exhibitorFetch("/auth/forgot-password/", { method: "POST", json: { email: email.trim() }, auth: false });
      setSent(true);
    } catch (err: unknown) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (mode === "forgot") {
    return (
      <ExhibitorAuthLayout title="Reset your password" subtitle="We'll email you a link to choose a new password.">
        <form onSubmit={sendReset} className="flex w-full flex-col gap-4">
          {sent ? (
            <SuccessNote message="If that email has an exhibitor account, a reset link is on its way. It expires in 1 hour." />
          ) : (
            <>
              <input
                type="email"
                autoComplete="email"
                placeholder="Email Address"
                aria-label="Email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className={authInputClass}
              />
              <ErrorNote message={error} />
              <button type="submit" disabled={busy} className={authButtonClass}>
                {busy ? "Sending..." : "Send reset link"}
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => {
              setMode("signin");
              setError(null);
            }}
            className={`${linkClass} w-full text-center`}
          >
            Back to sign in
          </button>
        </form>
      </ExhibitorAuthLayout>
    );
  }

  return (
    <ExhibitorAuthLayout
      title="Welcome back"
      subtitle="Sign in to manage your booth and leads. New here? Open the invitation link from your email first."
    >
      <form onSubmit={signIn} className="flex w-full flex-col gap-4">
        <input
          type="email"
          autoComplete="email"
          placeholder="Email Address"
          aria-label="Email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className={authInputClass}
        />
        <div className="relative w-full">
          <input
            type={showPassword ? "text" : "password"}
            autoComplete="current-password"
            placeholder="Password"
            aria-label="Password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={`${authInputClass} pr-10`}
          />
          <button
            type="button"
            onClick={() => setShowPassword((v) => !v)}
            className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-[#6f6f6f] hover:text-[#1a1a1a]"
            aria-label={showPassword ? "Hide password" : "Show password"}
          >
            {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        </div>
        <ErrorNote message={error} />
        <button type="submit" disabled={busy} className={authButtonClass}>
          {busy ? "Signing in..." : "Sign In"}
        </button>
        <button
          type="button"
          onClick={() => {
            setMode("forgot");
            setError(null);
            setSent(false);
          }}
          className={`${linkClass} w-full text-center`}
        >
          Forgot password?
        </button>
      </form>
    </ExhibitorAuthLayout>
  );
}
