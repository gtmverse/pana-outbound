"use client";

import { use, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ErrorNote,
  ExhibitorAuthLayout,
  authButtonClass,
  authInputClass,
} from "@/components/events/ExhibitorShell";
import { exhibitorFetch, setExhibitorToken, type AccountPayload } from "@/lib/exhibitorApi";

export default function ExhibitorResetPasswordPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password !== confirm) {
      setError("The passwords don't match.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await exhibitorFetch<AccountPayload>("/auth/reset-password/", {
        method: "POST",
        json: { token, password },
        auth: false,
      });
      if (res.token) setExhibitorToken(res.token);
      router.replace("/exhibitor/booths");
    } catch (err: unknown) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <ExhibitorAuthLayout title="Choose a new password" subtitle="You'll be signed out on your other devices.">
      <form onSubmit={submit} className="flex w-full flex-col gap-4">
        <input
          type="password"
          autoComplete="new-password"
          placeholder="New password (8+ characters)"
          aria-label="New password"
          required
          minLength={8}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className={authInputClass}
        />
        <input
          type="password"
          autoComplete="new-password"
          placeholder="Confirm password"
          aria-label="Confirm password"
          required
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          className={authInputClass}
        />
        <ErrorNote message={error} />
        <button type="submit" disabled={busy} className={authButtonClass}>
          {busy ? "Saving..." : "Save password and sign in"}
        </button>
      </form>
    </ExhibitorAuthLayout>
  );
}
