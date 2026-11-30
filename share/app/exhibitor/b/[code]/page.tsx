"use client";

import { use, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Download, Plus, ScanLine, Search, Store, Target, Trash2, UserPlus, Users, X } from "lucide-react";
import BadgeScanner from "@/components/qr/BadgeScanner";
import {
  ErrorNote,
  ExhibitorAppLayout,
  Field,
  MetricTile,
  Pill,
  SuccessNote,
  cardClass,
  inputClass,
  primaryButtonClass,
  secondaryButtonClass,
  selectClass,
} from "@/components/events/ExhibitorShell";
import {
  ExhibitorApiError,
  TIER_LABELS,
  exhibitorDownload,
  exhibitorFetch,
  formatEventDate,
  getExhibitorToken,
  type Booth,
  type BoothLead,
  type BoothMember,
} from "@/lib/exhibitorApi";
import { leadStatusTone, ratingTone, tierTone } from "@/lib/exhibitorUi";
import { cn } from "@/lib/utils";

const RATINGS: { value: "hot" | "warm" | "cold"; label: string }[] = [
  { value: "hot", label: "Hot" },
  { value: "warm", label: "Warm" },
  { value: "cold", label: "Cold" },
];

const STATUSES: { value: BoothLead["status"]; label: string }[] = [
  { value: "new", label: "New" },
  { value: "contacted", label: "Contacted" },
  { value: "qualified", label: "Qualified" },
  { value: "won", label: "Won" },
  { value: "lost", label: "Lost" },
];

type Tab = "leads" | "team" | "profile";

function formatDateTime(value: string): string {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
}

export default function BoothPortalPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = use(params);
  const router = useRouter();
  const [booth, setBooth] = useState<Booth | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("leads");

  const loadBooth = useCallback(async () => {
    try {
      setBooth(await exhibitorFetch<Booth>(`/booths/${encodeURIComponent(code)}/`));
    } catch (err: unknown) {
      if (err instanceof ExhibitorApiError && err.status === 401) router.replace("/exhibitor");
      else setLoadError((err as Error).message);
    }
  }, [code, router]);

  useEffect(() => {
    if (!getExhibitorToken()) {
      router.replace("/exhibitor");
      return;
    }
    void loadBooth();
  }, [loadBooth, router]);

  if (loadError) {
    return (
      <ExhibitorAppLayout>
        <div className={cn(cardClass, "px-6 py-12 text-center")}>
          <p className="text-sm font-medium text-gray-900">Booth not found</p>
          <p className="mt-1 text-xs text-gray-500">You may no longer be on this booth team.</p>
          <Link href="/exhibitor/booths" className={cn(secondaryButtonClass, "mt-4")}>
            See your booths
          </Link>
        </div>
      </ExhibitorAppLayout>
    );
  }
  if (!booth) {
    return (
      <ExhibitorAppLayout>
        <p className="text-sm text-gray-500">Loading…</p>
      </ExhibitorAppLayout>
    );
  }

  const isAdmin = booth.role === "admin";
  const tabs: { id: Tab; label: string; icon: typeof Target; badge?: number }[] = [
    { id: "leads", label: "Leads", icon: Target, badge: booth.stats.leads },
    { id: "team", label: "Team", icon: Users, badge: booth.stats.team },
    ...(isAdmin ? [{ id: "profile" as Tab, label: "Booth profile", icon: Store }] : []),
  ];
  const subtitle = [booth.event.name, formatEventDate(booth.event.start_date), booth.booth_number ? `Booth ${booth.booth_number}` : ""]
    .filter(Boolean)
    .join(" · ");

  return (
    <ExhibitorAppLayout
      title={booth.company_name}
      section={tabs.find((t) => t.id === tab)?.label}
      subtitle={subtitle}
      activeBooth={booth.booth_code}
      nav={tabs.map((t) => ({ ...t, active: tab === t.id, onSelect: () => setTab(t.id) }))}
      actions={<Pill tone={tierTone(booth.tier)}>{TIER_LABELS[booth.tier] ?? booth.tier}</Pill>}
    >
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <MetricTile label="Leads captured" value={booth.stats.leads} sublabel="All time at this event" />
        <MetricTile label="Hot" value={booth.stats.hot} sublabel="Ready for follow-up" />
        <MetricTile label="Warm" value={booth.stats.warm} />
        <MetricTile label="Booth team" value={booth.stats.team} sublabel={isAdmin ? "You're an admin" : "You're staff"} />
      </div>

      {tab === "leads" ? <LeadsTab booth={booth} onChanged={loadBooth} /> : null}
      {tab === "team" ? <TeamTab booth={booth} onChanged={loadBooth} /> : null}
      {tab === "profile" && isAdmin ? <ProfileTab booth={booth} onSaved={setBooth} /> : null}
    </ExhibitorAppLayout>
  );
}

// ── Leads ───────────────────────────────────────────────────────────────────

function LeadsTab({ booth, onChanged }: { booth: Booth; onChanged: () => Promise<void> }) {
  const base = `/booths/${encodeURIComponent(booth.booth_code)}/leads/`;
  const [leads, setLeads] = useState<BoothLead[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [rating, setRating] = useState("");
  const [adding, setAdding] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);

  const load = useCallback(async () => {
    const params = new URLSearchParams();
    if (query.trim()) params.set("q", query.trim());
    if (rating) params.set("rating", rating);
    const res = await exhibitorFetch<{ results: BoothLead[] }>(`${base}?${params.toString()}`);
    setLeads(res.results);
    setLoading(false);
  }, [base, query, rating]);

  useEffect(() => {
    const t = setTimeout(() => void load(), 250);
    return () => clearTimeout(t);
  }, [load]);

  const update = async (lead: BoothLead, patch: Partial<Pick<BoothLead, "rating" | "status" | "notes">>) => {
    const updated = await exhibitorFetch<BoothLead>(`${base}${lead.id}/`, { method: "PATCH", json: patch });
    setLeads((rows) => rows.map((r) => (r.id === lead.id ? updated : r)));
    if ("rating" in patch) void onChanged();
  };

  const remove = async (lead: BoothLead) => {
    await exhibitorFetch(`${base}${lead.id}/`, { method: "DELETE" });
    setLeads((rows) => rows.filter((r) => r.id !== lead.id));
    setOpenId(null);
    void onChanged();
  };

  if (!booth.lead_capture_enabled) {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
        The organiser has turned off lead capture for this booth.
      </div>
    );
  }

  const open = leads.find((l) => l.id === openId) ?? null;

  return (
    <div className="space-y-4">
      <p className="text-xs text-gray-500">
        Scan an attendee&apos;s badge to capture them as a lead, or add a lead by hand.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[220px] max-w-md flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search name, email or company…"
            aria-label="Search leads"
            className={cn(inputClass, "pl-9 text-xs")}
          />
        </div>
        <select value={rating} onChange={(e) => setRating(e.target.value)} aria-label="Filter by rating" className={selectClass}>
          <option value="">All ratings</option>
          {RATINGS.map((r) => (
            <option key={r.value} value={r.value}>
              {r.label}
            </option>
          ))}
        </select>
        <div className="flex-1" />
        <button
          type="button"
          onClick={() => void exhibitorDownload(`${base}export/`, `leads-${booth.booth_code}.csv`)}
          className={secondaryButtonClass}
          disabled={!leads.length}
        >
          <Download className="h-3.5 w-3.5" aria-hidden /> Export CSV
        </button>
        <button type="button" onClick={() => setAdding((v) => !v)} className={secondaryButtonClass}>
          <Plus className="h-3.5 w-3.5" aria-hidden /> Add lead
        </button>
        <button
          type="button"
          onClick={() => {
            setScanning((v) => !v);
            setAdding(false);
          }}
          className={primaryButtonClass}
        >
          <ScanLine className="h-3.5 w-3.5" aria-hidden /> {scanning ? "Close scanner" : "Scan badge"}
        </button>
      </div>

      {scanning ? (
        <LeadScanner
          base={base}
          onCaptured={async (lead, created) => {
            setNotice(created ? `Captured ${lead.display_name}.` : `${lead.display_name} is already one of your leads.`);
            await Promise.all([load(), onChanged()]);
          }}
          onOpen={(lead) => {
            setScanning(false);
            setOpenId(lead.id);
          }}
        />
      ) : null}

      <SuccessNote message={notice} />

      {adding ? (
        <ManualLeadForm
          base={base}
          onCancel={() => setAdding(false)}
          onDone={async (lead) => {
            setAdding(false);
            setNotice(`Added ${lead.display_name}.`);
            await Promise.all([load(), onChanged()]);
            setOpenId(lead.id);
          }}
        />
      ) : null}

      {loading ? (
        <p className="text-sm text-gray-500">Loading…</p>
      ) : leads.length === 0 ? (
        <div className={cn(cardClass, "px-6 py-12 text-center")}>
          <p className="text-sm font-medium text-gray-900">{query || rating ? "No leads match" : "No leads yet"}</p>
          <p className="mt-1 text-xs text-gray-500">
            {query || rating
              ? "Try a different search or clear the filter."
              : "Badges you scan and leads you add by hand appear here."}
          </p>
        </div>
      ) : (
        <div className={cn(cardClass, "overflow-hidden")}>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-gray-200 bg-gray-50/80 text-xs font-semibold text-gray-500">
                <tr>
                  <th className="px-3 py-3">Name</th>
                  <th className="px-3 py-3">Email</th>
                  <th className="px-3 py-3">Rating</th>
                  <th className="px-3 py-3">Status</th>
                  <th className="px-3 py-3">Captured</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {leads.map((lead) => (
                  <tr
                    key={lead.id}
                    onClick={() => setOpenId(lead.id)}
                    className="cursor-pointer transition-colors hover:bg-gray-50/80"
                  >
                    <td className="px-3 py-3">
                      <span className="block font-medium text-gray-900">{lead.display_name}</span>
                      <span className="block max-w-[240px] truncate text-xs text-gray-500">
                        {[lead.job_title, lead.company].filter(Boolean).join(" · ") || "—"}
                      </span>
                    </td>
                    <td className="px-3 py-3 text-xs text-gray-700">{lead.email || "—"}</td>
                    <td className="px-3 py-3">
                      {lead.rating ? (
                        <Pill tone={ratingTone(lead.rating)}>{RATINGS.find((r) => r.value === lead.rating)?.label}</Pill>
                      ) : (
                        <span className="text-xs text-gray-400">—</span>
                      )}
                    </td>
                    <td className="px-3 py-3">
                      <Pill tone={leadStatusTone(lead.status)}>{STATUSES.find((s) => s.value === lead.status)?.label}</Pill>
                    </td>
                    <td className="px-3 py-3 text-xs text-gray-500">
                      {formatDateTime(lead.created_at)}
                      {lead.captured_by_name ? <span className="block text-gray-400">by {lead.captured_by_name}</span> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <LeadPanel lead={open} onClose={() => setOpenId(null)} onUpdate={update} onRemove={remove} />
    </div>
  );
}

function LeadPanel({
  lead,
  onClose,
  onUpdate,
  onRemove,
}: {
  lead: BoothLead | null;
  onClose: () => void;
  onUpdate: (lead: BoothLead, patch: Partial<Pick<BoothLead, "rating" | "status" | "notes">>) => Promise<void>;
  onRemove: (lead: BoothLead) => Promise<void>;
}) {
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setNotes(lead?.notes ?? "");
    setError(null);
  }, [lead?.id, lead?.notes]);

  useEffect(() => {
    if (!lead) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [lead, onClose]);

  if (!lead) return null;

  const run = async (fn: () => Promise<void>) => {
    setError(null);
    setSaving(true);
    try {
      await fn();
    } catch (err: unknown) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-40" role="dialog" aria-modal="true" aria-label={lead.display_name}>
      <button type="button" aria-label="Close" onClick={onClose} className="absolute inset-0 bg-black/30" />
      <aside className="absolute inset-y-0 right-0 flex w-full max-w-md flex-col overflow-y-auto bg-white shadow-xl">
        <div className="flex items-start justify-between gap-3 border-b border-gray-200 px-5 py-4">
          <div className="min-w-0">
            <h2 className="truncate text-lg font-semibold text-gray-900">{lead.display_name}</h2>
            <p className="truncate text-sm text-gray-500">
              {[lead.job_title, lead.company].filter(Boolean).join(" · ") || lead.email || "—"}
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-md p-1.5 text-gray-500 hover:bg-gray-100">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="space-y-6 px-5 py-5">
          <ErrorNote message={error} />
          <dl className="grid grid-cols-3 gap-x-3 gap-y-2 text-sm">
            <dt className="text-gray-500">Email</dt>
            <dd className="col-span-2 break-all text-gray-900">{lead.email || "—"}</dd>
            <dt className="text-gray-500">Phone</dt>
            <dd className="col-span-2 text-gray-900">{lead.phone || "—"}</dd>
            <dt className="text-gray-500">Source</dt>
            <dd className="col-span-2 text-gray-900">{lead.source === "scan" ? "Badge scan" : "Added by hand"}</dd>
            <dt className="text-gray-500">Captured</dt>
            <dd className="col-span-2 text-gray-900">
              {formatDateTime(lead.created_at)}
              {lead.captured_by_name ? ` by ${lead.captured_by_name}` : ""}
            </dd>
          </dl>

          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">Rating</p>
            <div className="flex gap-2">
              {RATINGS.map((r) => (
                <button
                  key={r.value}
                  type="button"
                  disabled={saving}
                  onClick={() => run(() => onUpdate(lead, { rating: lead.rating === r.value ? "" : r.value }))}
                  className={cn(
                    "rounded-full px-3 py-1 text-xs font-medium ring-1 ring-inset transition-colors",
                    lead.rating === r.value ? ratingTone(r.value) : "bg-white text-gray-600 ring-gray-200 hover:bg-gray-50",
                  )}
                >
                  {r.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">Status</p>
            <select
              value={lead.status}
              disabled={saving}
              onChange={(e) => run(() => onUpdate(lead, { status: e.target.value as BoothLead["status"] }))}
              className={cn(selectClass, "w-48 text-sm")}
              aria-label="Lead status"
            >
              {STATUSES.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">Notes</p>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={4}
              placeholder="Notes from the conversation"
              aria-label="Notes"
              className="w-full rounded-md border border-gray-200 bg-white p-3 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
            />
            <button
              type="button"
              disabled={saving || notes === lead.notes}
              onClick={() => run(() => onUpdate(lead, { notes }))}
              className={primaryButtonClass}
            >
              Save notes
            </button>
          </div>

          <div className="border-t border-gray-100 pt-4">
            <button
              type="button"
              disabled={saving}
              onClick={() => run(() => onRemove(lead))}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-red-600 hover:text-red-700"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden /> Delete lead
            </button>
          </div>
        </div>
      </aside>
    </div>
  );
}

// The same badge usually stays in front of the camera for a moment.
const SAME_BADGE_COOLDOWN_MS = 4000;

function LeadScanner({
  base,
  onCaptured,
  onOpen,
}: {
  base: string;
  onCaptured: (lead: BoothLead, created: boolean) => Promise<void>;
  onOpen: (lead: BoothLead) => void;
}) {
  const [last, setLast] = useState<{ lead: BoothLead; created: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [manual, setManual] = useState("");
  const busy = useRef(false);
  const lastCode = useRef<{ code: string; at: number }>({ code: "", at: 0 });

  const capture = useCallback(
    async (raw: string, force = false) => {
      const code = raw.trim();
      const now = Date.now();
      if (!code || busy.current) return;
      if (!force && code === lastCode.current.code && now - lastCode.current.at < SAME_BADGE_COOLDOWN_MS) return;
      lastCode.current = { code, at: now };
      busy.current = true;
      setError(null);
      try {
        const res = await exhibitorFetch<{ created: boolean; lead: BoothLead }>(`${base}scan/`, {
          method: "POST",
          json: { code },
        });
        setLast(res);
        try {
          navigator.vibrate?.(res.created ? [80] : [80, 60, 80]);
        } catch {
          // not supported
        }
        await onCaptured(res.lead, res.created);
        setManual("");
      } catch (err: unknown) {
        setLast(null);
        setError((err as Error).message);
      } finally {
        busy.current = false;
      }
    },
    [base, onCaptured],
  );

  return (
    <div className={cn(cardClass, "grid gap-4 p-4 sm:grid-cols-[minmax(0,280px)_1fr]")}>
      <BadgeScanner onScan={(text) => void capture(text)} />
      <div className="space-y-3">
        <p className="text-sm font-semibold text-gray-900">Scan a badge</p>
        <p className="text-xs text-gray-500">
          Point the camera at the QR code on the attendee&apos;s badge or pass. Each person is captured once.
        </p>
        <ErrorNote message={error} />
        {last ? (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
            <p className="font-semibold">{last.created ? "Lead captured" : "Already captured"}</p>
            <p className="truncate">
              {last.lead.display_name}
              {last.lead.company ? ` · ${last.lead.company}` : ""}
            </p>
            <button
              type="button"
              onClick={() => onOpen(last.lead)}
              className="mt-1 text-xs font-semibold underline underline-offset-2"
            >
              Add a rating or notes
            </button>
          </div>
        ) : null}
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void capture(manual, true);
          }}
        >
          <input
            value={manual}
            onChange={(e) => setManual(e.target.value)}
            placeholder="Or type the pass code"
            aria-label="Pass code"
            autoCapitalize="characters"
            autoCorrect="off"
            className={cn(inputClass, "text-xs")}
          />
          <button type="submit" disabled={!manual.trim()} className={secondaryButtonClass}>
            Capture
          </button>
        </form>
      </div>
    </div>
  );
}

function ManualLeadForm({
  base,
  onDone,
  onCancel,
}: {
  base: string;
  onDone: (lead: BoothLead) => Promise<void>;
  onCancel: () => void;
}) {
  const [form, setForm] = useState({ first_name: "", last_name: "", email: "", phone: "", company: "", job_title: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const lead = await exhibitorFetch<BoothLead>(base, { method: "POST", json: form });
      await onDone(lead);
    } catch (err: unknown) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className={cn(cardClass, "space-y-4 p-4")}>
      <p className="text-sm font-semibold text-gray-900">Add a lead</p>
      <ErrorNote message={error} />
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="First name">
          <input required value={form.first_name} onChange={set("first_name")} className={inputClass} />
        </Field>
        <Field label="Last name">
          <input value={form.last_name} onChange={set("last_name")} className={inputClass} />
        </Field>
        <Field label="Email">
          <input type="email" value={form.email} onChange={set("email")} className={inputClass} />
        </Field>
        <Field label="Phone">
          <input value={form.phone} onChange={set("phone")} className={inputClass} />
        </Field>
        <Field label="Company">
          <input value={form.company} onChange={set("company")} className={inputClass} />
        </Field>
        <Field label="Job title">
          <input value={form.job_title} onChange={set("job_title")} className={inputClass} />
        </Field>
      </div>
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancel} className={secondaryButtonClass}>
          Cancel
        </button>
        <button type="submit" disabled={busy} className={primaryButtonClass}>
          {busy ? "Adding…" : "Add lead"}
        </button>
      </div>
    </form>
  );
}

// ── Team ────────────────────────────────────────────────────────────────────

function TeamTab({ booth, onChanged }: { booth: Booth; onChanged: () => Promise<void> }) {
  const base = `/booths/${encodeURIComponent(booth.booth_code)}/team/`;
  const isAdmin = booth.role === "admin";
  const [members, setMembers] = useState<BoothMember[]>([]);
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [role, setRole] = useState<"admin" | "staff">("staff");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await exhibitorFetch<{ results: BoothMember[] }>(base);
    setMembers(res.results);
  }, [base]);

  useEffect(() => {
    void load();
  }, [load]);

  const invite = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const member = await exhibitorFetch<BoothMember>(base, {
        method: "POST",
        json: { email: email.trim(), name: name.trim(), role },
      });
      setNotice(`Invitation sent to ${member.email}.`);
      setEmail("");
      setName("");
      await load();
    } catch (err: unknown) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const remove = async (member: BoothMember) => {
    setError(null);
    try {
      await exhibitorFetch(`${base}${member.id}/`, { method: "DELETE" });
      await Promise.all([load(), onChanged()]);
    } catch (err: unknown) {
      setError((err as Error).message);
    }
  };

  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_360px]">
      <div className="space-y-3">
        <ErrorNote message={error} />
        <div className={cn(cardClass, "overflow-hidden")}>
          <table className="w-full text-left text-sm">
            <thead className="border-b border-gray-200 bg-gray-50/80 text-xs font-semibold text-gray-500">
              <tr>
                <th className="px-3 py-3">Name</th>
                <th className="px-3 py-3">Role</th>
                <th className="px-3 py-3">Status</th>
                {isAdmin ? <th className="w-12 px-3 py-3" /> : null}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {members.map((m) => (
                <tr key={m.id}>
                  <td className="px-3 py-3">
                    <span className="block font-medium text-gray-900">{m.name || m.email}</span>
                    {m.name ? <span className="block text-xs text-gray-500">{m.email}</span> : null}
                  </td>
                  <td className="px-3 py-3 text-xs text-gray-700">{m.role === "admin" ? "Admin" : "Staff"}</td>
                  <td className="px-3 py-3">
                    <Pill
                      tone={
                        m.status === "active"
                          ? "bg-emerald-50 text-emerald-700 ring-emerald-200"
                          : "bg-amber-50 text-amber-700 ring-amber-200"
                      }
                    >
                      {m.status === "active" ? "Joined" : "Invited"}
                    </Pill>
                  </td>
                  {isAdmin ? (
                    <td className="px-3 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => remove(m)}
                        aria-label={`Remove ${m.email}`}
                        className="rounded-md p-1.5 text-gray-400 hover:bg-gray-100 hover:text-red-600"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden />
                      </button>
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      {isAdmin ? (
        <form onSubmit={invite} className={cn(cardClass, "h-fit space-y-4 p-4")}>
          <div>
            <p className="flex items-center gap-2 text-sm font-semibold text-gray-900">
              <UserPlus className="h-4 w-4 text-gray-500" aria-hidden /> Invite a teammate
            </p>
            <p className="mt-0.5 text-xs text-gray-500">They&apos;ll get an email to set their password.</p>
          </div>
          <SuccessNote message={notice} />
          <Field label="Email">
            <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className={inputClass} />
          </Field>
          <Field label="Name (optional)">
            <input value={name} onChange={(e) => setName(e.target.value)} className={inputClass} />
          </Field>
          <Field label="Role" hint="Admins can edit the booth profile and invite others.">
            <select value={role} onChange={(e) => setRole(e.target.value as "admin" | "staff")} className={cn(selectClass, "w-full text-sm")}>
              <option value="staff">Staff</option>
              <option value="admin">Admin</option>
            </select>
          </Field>
          <button type="submit" disabled={busy || !email.trim()} className={cn(primaryButtonClass, "w-full")}>
            {busy ? "Sending…" : "Send invitation"}
          </button>
        </form>
      ) : null}
    </div>
  );
}

// ── Profile ─────────────────────────────────────────────────────────────────

function ProfileTab({ booth, onSaved }: { booth: Booth; onSaved: (b: Booth) => void }) {
  const [form, setForm] = useState({
    description: booth.description,
    logo_url: booth.logo_url,
    website: booth.website,
    contact_email: booth.contact_email,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      const updated = await exhibitorFetch<Booth>(`/booths/${encodeURIComponent(booth.booth_code)}/`, {
        method: "PATCH",
        json: form,
      });
      onSaved(updated);
      setSaved(true);
    } catch (err: unknown) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className={cn(cardClass, "max-w-3xl space-y-4 p-5")}>
      <div>
        <p className="text-sm font-semibold text-gray-900">Booth profile</p>
        <p className="mt-0.5 text-xs text-gray-500">
          The organiser sets the company name, tier and booth number. You can update the rest.
        </p>
      </div>
      <ErrorNote message={error} />
      <SuccessNote message={saved ? "Profile saved." : null} />
      <Field label="Description">
        <textarea
          rows={4}
          value={form.description}
          onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
          className="w-full rounded-md border border-gray-200 bg-white p-3 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
        />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Website">
          <input type="url" value={form.website} onChange={(e) => setForm((f) => ({ ...f, website: e.target.value }))} className={inputClass} placeholder="https://" />
        </Field>
        <Field label="Contact email">
          <input type="email" value={form.contact_email} onChange={(e) => setForm((f) => ({ ...f, contact_email: e.target.value }))} className={inputClass} />
        </Field>
      </div>
      <Field label="Logo URL">
        <input type="url" value={form.logo_url} onChange={(e) => setForm((f) => ({ ...f, logo_url: e.target.value }))} className={inputClass} placeholder="https://" />
      </Field>
      <div className="flex justify-end">
        <button type="submit" disabled={busy} className={primaryButtonClass}>
          {busy ? "Saving…" : "Save profile"}
        </button>
      </div>
    </form>
  );
}
