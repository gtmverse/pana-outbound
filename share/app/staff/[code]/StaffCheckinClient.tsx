"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, Check, CheckCircle2, List, Loader2, ScanLine, Search, Undo2, XCircle } from "lucide-react";

import BadgeScanner from "@/components/qr/BadgeScanner";
import { cn } from "@/lib/utils";
import {
  getStaffEvent,
  searchStaffGuests,
  staffCheckIn,
  staffUndo,
  StaffLinkError,
  type StaffCheckInResult,
  type StaffEvent,
  type StaffGuest,
} from "@/lib/staffCheckin";

const STATS_REFRESH_MS = 15000;
// A badge usually stays in front of the camera for a moment; don't scan it twice.
const SAME_CODE_COOLDOWN_MS = 4000;

type Tab = "scan" | "list";

const RESULT_UI: Record<StaffCheckInResult["result"], { title: string; tone: string; icon: typeof CheckCircle2; buzz: number[] }> = {
  checked_in: { title: "Checked in", tone: "bg-emerald-600 text-white", icon: CheckCircle2, buzz: [80] },
  already_checked_in: { title: "Already checked in", tone: "bg-amber-500 text-white", icon: AlertTriangle, buzz: [80, 60, 80] },
  refused: { title: "Don't let in", tone: "bg-red-600 text-white", icon: XCircle, buzz: [250] },
  unknown: { title: "Pass not found", tone: "bg-red-600 text-white", icon: XCircle, buzz: [250] },
};

function buzz(pattern: number[]) {
  try {
    navigator.vibrate?.(pattern);
  } catch {
    // not supported
  }
}

function timeOf(value: string | null): string {
  if (!value) return "";
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

function ResultPanel({
  result,
  onUndo,
  undoing,
}: {
  result: StaffCheckInResult;
  onUndo: (p: StaffGuest) => void;
  undoing: boolean;
}) {
  const ui = RESULT_UI[result.result] ?? RESULT_UI.unknown;
  const Icon = ui.icon;
  const p = result.participant;
  return (
    <div className={cn("rounded-2xl p-4 shadow-lg", ui.tone)} role="status" aria-live="assertive">
      <div className="flex items-start gap-3">
        <Icon className="mt-0.5 h-7 w-7 shrink-0" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="text-lg font-bold leading-tight">{ui.title}</p>
          {p ? (
            <>
              <p className="mt-1 truncate text-base font-semibold">{p.display_name}</p>
              <p className="truncate text-sm opacity-90">
                {[p.ticket_type_name || p.role_label, p.company].filter(Boolean).join(" · ")}
              </p>
            </>
          ) : null}
          {result.detail ? <p className="mt-1 text-sm opacity-90">{result.detail}</p> : null}
          {result.result === "already_checked_in" && p?.checked_in_at ? (
            <p className="mt-1 text-sm opacity-90">Arrived at {timeOf(p.checked_in_at)}.</p>
          ) : null}
        </div>
      </div>
      {result.result === "checked_in" && p ? (
        <button
          type="button"
          onClick={() => onUndo(p)}
          disabled={undoing}
          className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-white/20 px-3 py-1.5 text-sm font-semibold hover:bg-white/30 disabled:opacity-60"
        >
          {undoing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Undo2 className="h-4 w-4" />} Undo
        </button>
      ) : null}
    </div>
  );
}

function GuestRow({
  guest,
  busy,
  onCheckIn,
  onUndo,
}: {
  guest: StaffGuest;
  busy: boolean;
  onCheckIn: (g: StaffGuest) => void;
  onUndo: (g: StaffGuest) => void;
}) {
  const checked = guest.status === "checked_in";
  return (
    <li className="flex items-center gap-3 px-4 py-3">
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold text-gray-900">{guest.display_name}</p>
        <p className="truncate text-xs text-gray-500">
          {[guest.ticket_type_name || guest.role_label, guest.company, guest.email].filter(Boolean).join(" · ")}
        </p>
        {checked && guest.checked_in_at ? (
          <p className="mt-0.5 text-[11px] font-medium text-emerald-700">Checked in {timeOf(guest.checked_in_at)}</p>
        ) : null}
      </div>
      {checked ? (
        <button
          type="button"
          onClick={() => onUndo(guest)}
          disabled={busy}
          className="inline-flex h-9 items-center gap-1 rounded-lg px-3 text-xs font-medium text-gray-500 hover:bg-gray-100 disabled:opacity-50"
        >
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Undo2 className="h-3.5 w-3.5" />} Undo
        </button>
      ) : (
        <button
          type="button"
          onClick={() => onCheckIn(guest)}
          disabled={busy}
          className="inline-flex h-9 items-center gap-1 rounded-lg bg-gray-900 px-3 text-xs font-semibold text-white hover:bg-gray-700 disabled:opacity-50"
        >
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" strokeWidth={3} />} Check in
        </button>
      )}
    </li>
  );
}

export default function StaffCheckinClient({ code }: { code: string }) {
  const [info, setInfo] = useState<StaffEvent | null>(null);
  const [linkError, setLinkError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("scan");
  const [result, setResult] = useState<StaffCheckInResult | null>(null);
  const [manual, setManual] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [undoingId, setUndoingId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [guests, setGuests] = useState<StaffGuest[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const busyRef = useRef(false);
  const lastScan = useRef<{ code: string; at: number }>({ code: "", at: 0 });

  const loadStats = useCallback(async () => {
    try {
      setInfo(await getStaffEvent(code));
      setLinkError(null);
    } catch (err: unknown) {
      if (err instanceof StaffLinkError && err.status === 404) setLinkError(err.message);
    }
  }, [code]);

  useEffect(() => {
    void loadStats();
    const t = setInterval(() => void loadStats(), STATS_REFRESH_MS);
    return () => clearInterval(t);
  }, [loadStats]);

  const runSearch = useCallback(
    async (q: string) => {
      setSearching(true);
      try {
        setGuests(await searchStaffGuests(code, q));
      } catch (err: unknown) {
        setNotice((err as Error).message);
      } finally {
        setSearching(false);
      }
    },
    [code],
  );

  useEffect(() => {
    if (tab !== "list") return;
    const t = setTimeout(() => void runSearch(query.trim()), 250);
    return () => clearTimeout(t);
  }, [tab, query, runSearch]);

  const checkIn = useCallback(
    async (target: { code: string } | { participant_id: string }) => {
      if (busyRef.current) return null;
      busyRef.current = true;
      setSubmitting(true);
      setNotice(null);
      try {
        const res = await staffCheckIn(code, target);
        setResult(res);
        buzz((RESULT_UI[res.result] ?? RESULT_UI.unknown).buzz);
        void loadStats();
        return res;
      } catch (err: unknown) {
        if (err instanceof StaffLinkError && err.status === 404) setLinkError(err.message);
        else setNotice((err as Error).message);
        return null;
      } finally {
        busyRef.current = false;
        setSubmitting(false);
      }
    },
    [code, loadStats],
  );

  const onScan = useCallback(
    (text: string) => {
      const value = text.trim();
      const now = Date.now();
      if (!value || (value === lastScan.current.code && now - lastScan.current.at < SAME_CODE_COOLDOWN_MS)) return;
      lastScan.current = { code: value, at: now };
      void checkIn({ code: value });
    },
    [checkIn],
  );

  const undo = async (guest: StaffGuest) => {
    setUndoingId(guest.id);
    try {
      const updated = await staffUndo(code, guest.id);
      setResult(null);
      setNotice(`Check-in undone for ${updated.display_name}.`);
      setGuests((prev) => prev?.map((g) => (g.id === updated.id ? updated : g)) ?? prev);
      void loadStats();
    } catch (err: unknown) {
      setNotice((err as Error).message);
    } finally {
      setUndoingId(null);
    }
  };

  const checkInGuest = async (guest: StaffGuest) => {
    setUndoingId(guest.id);
    const res = await checkIn({ participant_id: guest.id });
    if (res?.participant) {
      const updated = res.participant;
      setGuests((prev) => prev?.map((g) => (g.id === updated.id ? updated : g)) ?? prev);
    }
    if (res) {
      // The result panel lives on the Scan tab; say what happened here too.
      const title = (RESULT_UI[res.result] ?? RESULT_UI.unknown).title;
      setNotice(`${title}: ${guest.display_name}${res.detail ? `. ${res.detail}` : ""}`);
    }
    setUndoingId(null);
  };

  if (linkError) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50 px-4">
        <div className="max-w-sm rounded-2xl border border-gray-200 bg-white p-6 text-center">
          <XCircle className="mx-auto h-8 w-8 text-red-500" aria-hidden />
          <h1 className="mt-2 text-lg font-semibold text-gray-900">Link not valid</h1>
          <p className="mt-1 text-sm text-gray-600">{linkError}</p>
        </div>
      </div>
    );
  }

  const stats = info?.stats;
  const pct = stats && stats.registered ? Math.round((stats.checked_in / stats.registered) * 100) : 0;

  return (
    <div className="min-h-screen bg-gray-50">
      <header className="sticky top-0 z-10 border-b border-gray-200 bg-white/95 px-4 py-3 backdrop-blur">
        <div className="mx-auto max-w-md">
          <p className="text-[11px] font-semibold uppercase tracking-widest text-primary">Door check-in</p>
          <h1 className="truncate text-base font-bold text-gray-900">{info?.event.name ?? "Loading…"}</h1>
          <div className="mt-2 flex items-center gap-3">
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-gray-100">
              <div className="h-full rounded-full bg-emerald-500 transition-[width] duration-700" style={{ width: `${pct}%` }} />
            </div>
            <span className="shrink-0 text-xs font-semibold tabular-nums text-gray-700">
              {stats ? `${stats.checked_in} / ${stats.registered} in` : "—"}
            </span>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-1 rounded-xl bg-gray-100 p-1" role="tablist">
            {(
              [
                { value: "scan", label: "Scan", icon: ScanLine },
                { value: "list", label: "Guest list", icon: List },
              ] as const
            ).map((t) => (
              <button
                key={t.value}
                type="button"
                role="tab"
                aria-selected={tab === t.value}
                onClick={() => setTab(t.value)}
                className={cn(
                  "inline-flex items-center justify-center gap-1.5 rounded-lg py-2 text-sm font-semibold transition",
                  tab === t.value ? "bg-white text-gray-900 shadow-sm" : "text-gray-500",
                )}
              >
                <t.icon className="h-4 w-4" aria-hidden /> {t.label}
              </button>
            ))}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-md space-y-3 px-4 py-4">
        {notice ? (
          <p className="rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm text-gray-700" role="status">
            {notice}
          </p>
        ) : null}

        {tab === "scan" ? (
          <>
            <BadgeScanner active={tab === "scan"} onScan={onScan} />
            {result ? <ResultPanel result={result} onUndo={(p) => void undo(p)} undoing={undoingId !== null} /> : null}
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                const value = manual.trim();
                if (!value) return;
                lastScan.current = { code: value, at: Date.now() };
                void checkIn({ code: value }).then((res) => {
                  if (res) setManual("");
                });
              }}
            >
              <input
                value={manual}
                onChange={(e) => setManual(e.target.value)}
                placeholder="Type a pass or ticket code"
                aria-label="Pass or ticket code"
                autoCapitalize="characters"
                autoCorrect="off"
                className="h-11 min-w-0 flex-1 rounded-xl border border-gray-200 bg-white px-3 text-sm outline-none focus:border-gray-300 focus:ring-4 focus:ring-gray-100"
              />
              <button
                type="submit"
                disabled={submitting || !manual.trim()}
                className="h-11 shrink-0 rounded-xl bg-gray-900 px-4 text-sm font-semibold text-white disabled:opacity-50"
              >
                {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : "Check in"}
              </button>
            </form>
            <p className="text-center text-xs text-gray-400">
              Scan the QR on the attendee&apos;s badge, ticket email or attendee page.
            </p>
          </>
        ) : (
          <div className="overflow-hidden rounded-2xl border border-gray-200 bg-white">
            <div className="relative border-b border-gray-100 p-3">
              <Search className="pointer-events-none absolute left-6 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" aria-hidden />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search name, email, company or code"
                aria-label="Search guests"
                className="h-10 w-full rounded-lg border border-gray-200 bg-gray-50 pl-9 pr-3 text-sm outline-none focus:border-gray-300 focus:bg-white"
              />
            </div>
            {guests === null || (searching && !guests.length) ? (
              <div className="flex items-center justify-center py-10 text-sm text-gray-400">
                <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Loading guests…
              </div>
            ) : guests.length === 0 ? (
              <p className="px-4 py-10 text-center text-sm text-gray-500">
                {query.trim() ? "No registered guest matches that." : "No registered guests yet."}
              </p>
            ) : (
              <ul className="divide-y divide-gray-100">
                {guests.map((g) => (
                  <GuestRow
                    key={g.id}
                    guest={g}
                    busy={undoingId === g.id}
                    onCheckIn={(x) => void checkInGuest(x)}
                    onUndo={(x) => void undo(x)}
                  />
                ))}
              </ul>
            )}
            {guests && guests.length >= 50 ? (
              <p className="border-t border-gray-100 px-4 py-2 text-center text-xs text-gray-400">
                Showing the first 50. Search to narrow it down.
              </p>
            ) : null}
          </div>
        )}
      </main>
    </div>
  );
}
