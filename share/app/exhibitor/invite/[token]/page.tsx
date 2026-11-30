"use client";

import { use, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ErrorNote,
  ExhibitorAuthLayout,
  authButtonClass,
  authInputClass,
} from "@/components/events/ExhibitorShell";
import { exhibitorFetch, setExhibitorToken, type AccountPayload } from "@/lib/exhibitorApi";

type InviteInfo = {
  email: string;
  name: string;
  has_account: boolean;
  role: "admin" | "staff";
  company_name: string;
  event_name: string;
  organizer_name: string;
};

export default function ExhibitorInvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const router = useRouter();
  const [info, setInfo] = useState<InviteInfo | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    exhibitorFetch<InviteInfo>(`/invites/${encodeURIComponent(token)}/`, { auth: false })
      .then((data) => {
        setInfo(data);
        setName(data.name || "");
      })
      .catch((err: unknown) => setLoadError((err as Error).message));
  }, [token]);

  const accept = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!info) return;
    if (!info.has_account && password !== confirm) {
      setError("The passwords don't match.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await exhibitorFetch<AccountPayload>(`/invites/${encodeURIComponent(token)}/`, {
        method: "POST",
        json: { name: name.trim(), password },
        auth: false,
      });
      if (res.token) setExhibitorToken(res.token);
      const joined = res.booths.find((b) => b.company_name === info.company_name);
      router.replace(joined ? `/exhibitor/b/${joined.booth_code}` : "/exhibitor/booths");
    } catch (err: unknown) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (loadError) {
    return <ExhibitorAuthLayout title="Invitation unavailable" subtitle={loadError}>{null}</ExhibitorAuthLayout>;
  }
  if (!info) {
    return <ExhibitorAuthLayout title="Loading invitation…">{null}</ExhibitorAuthLayout>;
  }

  return (
    <ExhibitorAuthLayout
      title={`Join the ${info.company_name} booth`}
      subtitle={
        <>
          {info.organizer_name || "The organiser"} invited <strong className="text-[#1a1a1a]">{info.email}</strong> as{" "}
          {info.role === "admin" ? "a booth admin" : "booth staff"} for {info.event_name}.
        </>
      }
    >
      <form onSubmit={accept} className="flex w-full flex-col gap-4">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          autoComplete="name"
          placeholder="Your name"
          aria-label="Your name"
          className={authInputClass}
        />
        {info.has_account ? (
          <>
            <input
              type="password"
              autoComplete="current-password"
              placeholder="Your exhibitor password"
              aria-label="Password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className={authInputClass}
            />
            <p className="-mt-2 text-xs text-[#6f6f6f]">
              You already have an exhibitor account. Enter its password to join this booth.
            </p>
          </>
        ) : (
          <>
            <input
              type="password"
              autoComplete="new-password"
              placeholder="Choose a password (8+ characters)"
              aria-label="Choose a password"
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
          </>
        )}
        <ErrorNote message={error} />
        <button type="submit" disabled={busy} className={authButtonClass}>
          {busy ? "Joining..." : "Join booth"}
        </button>
      </form>
    </ExhibitorAuthLayout>
  );
}
