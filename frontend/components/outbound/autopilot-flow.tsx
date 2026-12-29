"use client";

/**
 * Autopilot as a workspace: a rail of steps on the left (research, segments,
 * companies, decision makers, emails, sending) and the selected step's page
 * on the right. Every step can be opened while the team works, and what it
 * made can be edited there: what you sell, the segments, each person's emails.
 *
 * mode="project" opens the same workspace for a project that already runs:
 * every segment in the workspace, no playback, each step open to change,
 * segments can be paused or resumed and emails not sent yet can be edited.
 */

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import Link from "next/link";
import useSWR from "swr";
import toast from "react-hot-toast";
import {
  ArrowRight,
  Building2,
  CalendarClock,
  MessageSquareReply,
  ShieldCheck,
  Check,
  CircleAlert,
  ExternalLink,
  Globe,
  Hand,
  Lock,
  Loader2,
  Mail,
  Pause,
  Pencil,
  Play,
  Plus,
  Search,
  Send,
  Sparkles,
  Target,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { ListInput } from "@/components/outbound/outbound-ui";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { normalizeUrl } from "@/components/outbound/autostart-hero";
import { SampleSizePicker, sampleLabel } from "@/components/outbound/sample-size";
import { AGENTS, AgentAvatar, type AgentId } from "@/components/outbound/agents";
import { SegmentReview } from "@/components/outbound/segment-review";
import { cn } from "@/lib/utils";
import { workspacePath } from "@/lib/workspacePath";
import { MANUAL_GROUP_KEY, websiteHost } from "@/lib/segmentGroups";
import { RUN_LABEL, groupRun, runState, setSegmentsRunning, type RunState } from "@/lib/segmentRun";
import {
  STAGE_LABEL,
  errorMessage,
  outbound,
  type AutostartJob,
  type AutostartStep,
  type Campaign,
  type CampaignDraft,
  type CampaignLead,
  type CompanyProfile,
  type Mailbox,
  type ReplyMode,
} from "@/lib/outbound";

export type FlowKey = "research" | "segments" | "companies" | "people" | "emails" | "send";
type Status = AutostartStep["status"];

const FLOW: { key: FlowKey; label: string; agent: AgentId; job: AutostartStep["key"] }[] = [
  { key: "research", label: "Research your company", agent: "atlas", job: "learn" },
  { key: "segments", label: "Choose who to reach", agent: "atlas", job: "segments" },
  { key: "companies", label: "Find companies", agent: "scout", job: "prospects" },
  { key: "people", label: "Find decision makers", agent: "scout", job: "prospects" },
  { key: "emails", label: "Write emails", agent: "quill", job: "emails" },
  { key: "send", label: "Send and book meetings", agent: "relay", job: "send" },
];

const card = "rounded-[22px] border border-black/[0.06] bg-white dark:border-white/[0.08] dark:bg-card";

/* -------------------------------------------------------------- Animation */

/** Fade and rise in; `i` staggers items in a list. */
const rise = "animate-in fade-in slide-in-from-bottom-2 duration-500 fill-mode-both motion-reduce:animate-none";
const delay = (i: number, step = 70): CSSProperties => ({ animationDelay: `${Math.min(i, 14) * step}ms` });

function useReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const m = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReduced(m.matches);
    const on = () => setReduced(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return reduced;
}

/** Types `text` out over about `ms`; off shows it all at once. Returns [shown, done]. */
function useTypewriter(text: string, on: boolean, ms = 2200): [string, boolean] {
  const reduced = useReducedMotion();
  const [n, setN] = useState(on && !reduced ? 0 : text.length);
  useEffect(() => {
    if (!on || reduced) {
      setN(text.length);
      return;
    }
    setN(0);
    const per = Math.max(1, Math.ceil(text.length / (ms / 24)));
    const t = setInterval(() => setN((x) => (x + per >= text.length ? (clearInterval(t), text.length) : x + per)), 24);
    return () => clearInterval(t);
  }, [text, on, reduced, ms]);
  if (!on || reduced) return [text, true];
  return [text.slice(0, n), n >= text.length];
}

/** Calls `fn` once, `ms` after `when` turns true. */
function useAfter(when: boolean, ms: number, fn?: () => void) {
  const fired = useRef(false);
  const latest = useRef(fn);
  latest.current = fn;
  const has = !!fn;
  // Polling re-renders the page every few seconds: the timer only restarts
  // when `when` or `ms` change, never because `fn` is a new function.
  useEffect(() => {
    if (!when || !has || fired.current) return;
    const t = setTimeout(() => {
      fired.current = true;
      latest.current?.();
    }, ms);
    return () => clearTimeout(t);
  }, [when, ms, has]);
}

function Caret() {
  return <span className="ml-0.5 inline-block h-[1em] w-[2px] translate-y-[2px] animate-pulse bg-gray-900 align-baseline dark:bg-foreground" />;
}

function host(url?: string | null) {
  return (url || "").replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "");
}

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join("") || "?";
}

function Dot({ status, n }: { status: Status; n: number }) {
  if (status === "done")
    return (
      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-emerald-500 text-white">
        <Check className="h-3 w-3" strokeWidth={3} />
      </span>
    );
  if (status === "running")
    return (
      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-amber-400 text-white">
        <Loader2 className="h-3 w-3 animate-spin" />
      </span>
    );
  if (status === "review")
    return (
      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-amber-100 text-amber-700 ring-1 ring-amber-300">
        <Hand className="h-3 w-3" />
      </span>
    );
  if (status === "blocked" || status === "failed")
    return (
      <span className={cn("flex h-5 w-5 shrink-0 items-center justify-center rounded-md", status === "failed" ? "bg-red-500 text-white" : "bg-amber-100 text-amber-700")}>
        <CircleAlert className="h-3 w-3" />
      </span>
    );
  return <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md border border-gray-200 bg-white text-[10px] font-semibold text-gray-400 dark:border-border dark:bg-card">{n}</span>;
}

function PageHead({ title, hint, agent, action }: { title: string; hint?: ReactNode; agent?: AgentId; action?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h2 className="text-[26px] font-semibold tracking-[-0.02em] text-gray-950 dark:text-foreground">{title}</h2>
        {hint ? (
          <p className="mt-1 flex items-center gap-1.5 text-[13px] text-muted-foreground">
            {agent ? <AgentAvatar id={agent} size="xs" /> : null}
            {hint}
          </p>
        ) : null}
      </div>
      {action}
    </div>
  );
}

function Working({ agent, text }: { agent: AgentId; text: string }) {
  return (
    <div className={cn(card, "flex flex-col items-center px-6 py-16 text-center")}>
      <AgentAvatar id={agent} size="lg" working />
      <p className="mt-4 text-sm font-semibold text-gray-950 dark:text-foreground">{AGENTS[agent].name} is on it</p>
      <p className="mt-1 max-w-sm text-[13px] text-muted-foreground">{text}</p>
    </div>
  );
}

function Empty({ icon, title, text, action }: { icon: ReactNode; title: string; text: string; action?: ReactNode }) {
  return (
    <div className={cn(card, "flex flex-col items-center border-dashed px-6 py-14 text-center")}>
      <span className="flex h-10 w-10 items-center justify-center rounded-full bg-gray-100 text-gray-500 dark:bg-muted">{icon}</span>
      <p className="mt-3 text-sm font-semibold text-gray-950 dark:text-foreground">{title}</p>
      <p className="mt-1 max-w-sm text-[13px] text-muted-foreground">{text}</p>
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

/* ---------------------------------------------------------------- Research */

function Research({ workspaceId, profile, onSaved, status, animate, onPlayed, saveTo, readOnly }: {
  workspaceId: string;
  profile?: CompanyProfile;
  onSaved: (p: CompanyProfile) => void;
  status: Status;
  animate?: boolean;
  onPlayed?: () => void;
  /** Save somewhere else than the workspace profile (one project's own company). */
  saveTo?: (form: Partial<CompanyProfile>) => Promise<unknown>;
  /** Nowhere to save this company (a website with no setup run). */
  readOnly?: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState<Partial<CompanyProfile>>({});
  const [saving, setSaving] = useState(false);
  const ready = status === "done" && !!profile?.summary;
  const [typed, typedDone] = useTypewriter(profile?.summary ?? "", !!animate && ready);
  // The sections drop in one by one after the summary is written; then on to the next step.
  const sections = 4;
  useAfter(ready && typedDone, animate ? 900 + sections * 350 + 900 : 0, onPlayed);
  const sectionStyle = (i: number) => (animate ? { animationDelay: `${300 + i * 350}ms` } : undefined);
  const show = !animate || typedDone;

  if (status === "failed" && !profile?.summary) return null;
  if (status !== "done" && !profile?.summary) {
    return <Working agent="atlas" text="Reading your website to learn what you sell, who it helps and how you talk about it." />;
  }
  if (!profile) return null;
  const site = host(profile.website_url);

  const start = () => {
    setForm({
      company_name: profile.company_name,
      summary: profile.summary,
      offering: profile.offering,
      value_props: profile.value_props,
      proof_points: profile.proof_points,
      target_customers: profile.target_customers,
      competitors: profile.competitors,
      tone: profile.tone,
    });
    setEditing(true);
  };
  const set = <K extends keyof CompanyProfile>(k: K, v: CompanyProfile[K]) => setForm((f) => ({ ...f, [k]: v }));
  const save = async () => {
    setSaving(true);
    try {
      if (saveTo) await saveTo(form);
      else onSaved(await outbound.saveCompanyProfile(workspaceId, form));
      setEditing(false);
      toast.success("Saved. Quill writes new emails from this.");
    } catch (err) {
      toast.error(errorMessage(err, "Couldn't save."));
    } finally {
      setSaving(false);
    }
  };

  const chips = (items: string[], tone = "bg-gray-100 text-gray-700 dark:bg-muted dark:text-foreground") =>
    items.length ? (
      <div className="flex flex-wrap gap-1.5">
        {items.map((t) => (
          <span key={t} className={cn("rounded-lg px-2.5 py-1 text-[12px]", tone)}>{t}</span>
        ))}
      </div>
    ) : (
      <p className="text-[12px] text-muted-foreground">Nothing found on the site.</p>
    );

  return (
    <>
      <PageHead
        title="Research your company"
        agent="atlas"
        hint={saveTo ? `What Atlas learned from ${site || "this website"}. Quill writes this project's emails from it.` : "What Atlas learned from your website. Quill writes every email from this."}
        action={
          editing || readOnly ? null : (
            <Button size="sm" variant="outline" className="gap-1.5" onClick={start}>
              <Pencil className="h-3.5 w-3.5" /> Edit
            </Button>
          )
        }
      />
      <div className={cn(card, "p-6")}>
        <div className="flex items-start justify-between gap-4">
          <div className="flex min-w-0 items-center gap-3.5">
            {profile.logo_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={profile.logo_url} alt="" className="h-12 w-12 shrink-0 rounded-xl border border-gray-100 bg-white object-contain p-1" />
            ) : (
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-gray-950 text-sm font-semibold text-white dark:bg-foreground dark:text-background">
                {initials(profile.company_name || site)}
              </span>
            )}
            <div className="min-w-0">
              <p className="truncate text-lg font-semibold text-gray-950 dark:text-foreground">{profile.company_name || site || "Your company"}</p>
              {site ? (
                <a href={`https://${site}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-[12px] text-muted-foreground hover:text-gray-900">
                  <Globe className="h-3 w-3" /> {site}
                </a>
              ) : null}
            </div>
          </div>
          {animate && !typedDone ? (
            <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-violet-50 px-2.5 py-1 text-[11px] font-semibold text-violet-700">
              <AgentAvatar id="atlas" size="xs" working /> Drafting…
            </span>
          ) : !profile.summary ? null : (
            <span className={cn("inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700", animate && "animate-in zoom-in-95 fade-in duration-300")}>
              <Check className="h-3 w-3" strokeWidth={3} /> Researched
            </span>
          )}
        </div>

        {editing ? (
          <div className="mt-6 grid gap-4 md:grid-cols-2">
            <div className="md:col-span-2">
              <Label htmlFor="r-summary">What your company does</Label>
              <Textarea id="r-summary" rows={3} className="mt-1.5" value={form.summary ?? ""} onChange={(e) => set("summary", e.target.value)} />
            </div>
            <div className="md:col-span-2">
              <Label htmlFor="r-offering">What you offer buyers</Label>
              <Textarea id="r-offering" rows={2} className="mt-1.5" value={form.offering ?? ""} onChange={(e) => set("offering", e.target.value)} />
            </div>
            <div>
              <Label htmlFor="r-vp">Why buyers pick you</Label>
              <div className="mt-1.5"><ListInput id="r-vp" value={form.value_props ?? []} onChange={(v) => set("value_props", v)} placeholder="Add a reason" /></div>
            </div>
            <div>
              <Label htmlFor="r-proof">Proof (customers, numbers)</Label>
              <div className="mt-1.5"><ListInput id="r-proof" value={form.proof_points ?? []} onChange={(v) => set("proof_points", v)} placeholder="Add proof" /></div>
            </div>
            <div>
              <Label htmlFor="r-who">Who you sell to</Label>
              <div className="mt-1.5"><ListInput id="r-who" value={form.target_customers ?? []} onChange={(v) => set("target_customers", v)} placeholder="Add a customer type" /></div>
            </div>
            <div>
              <Label htmlFor="r-comp">Competitors</Label>
              <div className="mt-1.5"><ListInput id="r-comp" value={form.competitors ?? []} onChange={(v) => set("competitors", v)} placeholder="Add a competitor" /></div>
            </div>
            <div className="md:col-span-2">
              <Label htmlFor="r-tone">How you sound</Label>
              <Input id="r-tone" className="mt-1.5" value={form.tone ?? ""} onChange={(e) => set("tone", e.target.value)} placeholder="Friendly, direct, no hype" />
            </div>
            <div className="flex justify-end gap-2 md:col-span-2">
              <Button variant="outline" size="sm" disabled={saving} onClick={() => setEditing(false)}>Cancel</Button>
              <Button size="sm" disabled={saving || !form.summary?.trim()} onClick={() => void save()} className="gap-1.5">
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} Save
              </Button>
            </div>
          </div>
        ) : (
          <>
            <p className="mt-5 min-h-[3em] text-[15px] leading-relaxed text-gray-800 dark:text-foreground">
              {animate ? typed : profile.summary || (
                <span className="text-[14px] text-muted-foreground">{readOnly ? "No notes for this website yet." : "No notes for this website yet. Click Edit to add what you sell; Quill writes this project's emails from it."}</span>
              )}
              {animate && !typedDone ? <Caret /> : null}
            </p>
            {show && profile.offering && profile.offering !== profile.summary ? (
              <p className={cn("mt-2 text-[13px] leading-relaxed text-muted-foreground", animate && rise)}>{profile.offering}</p>
            ) : null}
            {show ? (
            <div className="mt-6 grid gap-6 md:grid-cols-2">
              <section className={animate ? rise : undefined} style={sectionStyle(0)}>
                <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-gray-400">Why buyers pick you</p>
                {profile.value_props.length ? (
                  <ul className="space-y-1.5">
                    {profile.value_props.map((v) => (
                      <li key={v} className="flex gap-2 text-[13px] text-gray-700 dark:text-foreground">
                        <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" /> {v}
                      </li>
                    ))}
                  </ul>
                ) : <p className="text-[12px] text-muted-foreground">Nothing found on the site.</p>}
              </section>
              <section className={animate ? rise : undefined} style={sectionStyle(1)}>
                <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-gray-400">Proof</p>
                {profile.proof_points.length ? (
                  <ul className="space-y-1.5">
                    {profile.proof_points.map((v) => (
                      <li key={v} className="text-[13px] text-gray-700 dark:text-foreground">“{v}”</li>
                    ))}
                  </ul>
                ) : <p className="text-[12px] text-muted-foreground">Nothing found on the site.</p>}
              </section>
              <section className={animate ? rise : undefined} style={sectionStyle(2)}>
                <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-gray-400">Who you sell to</p>
                {chips(profile.target_customers, "bg-sky-50 text-sky-800 dark:bg-sky-950/40 dark:text-sky-200")}
              </section>
              <section className={animate ? rise : undefined} style={sectionStyle(3)}>
                <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-gray-400">Competitors</p>
                {chips(profile.competitors)}
              </section>
            </div>
            ) : null}
            {show && profile.tone ? (
              <p className="mt-6 border-t border-gray-100 pt-4 text-[12px] text-muted-foreground dark:border-border">
                <span className="font-semibold text-gray-700 dark:text-foreground">How you sound:</span> {profile.tone}
              </p>
            ) : null}
          </>
        )}
      </div>
    </>
  );
}

/* ---------------------------------------------------------------- Segments */

const STATUS_CHIP: Record<RunState, string> = {
  sending: "bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-950/30 dark:text-emerald-300 dark:ring-emerald-900",
  finding: "bg-sky-50 text-sky-700 ring-sky-200 dark:bg-sky-950/30 dark:text-sky-300 dark:ring-sky-900",
  paused: "bg-amber-50 text-amber-700 ring-amber-200 dark:bg-amber-950/30 dark:text-amber-300 dark:ring-amber-900",
  idle: "bg-gray-100 text-gray-600 ring-gray-200 dark:bg-muted dark:text-muted-foreground dark:ring-border",
};
const STATUS_LABEL: Record<RunState, string> = { ...RUN_LABEL, finding: "Finding people · no mailbox yet" };

function PauseResume({ workspaceId, campaign, onChanged }: { workspaceId: string; campaign: Campaign; onChanged?: () => void }) {
  const [busy, setBusy] = useState(false);
  const state = runState(campaign);
  if (state === "idle") return null;
  const paused = state === "paused";
  const run = async () => {
    setBusy(true);
    try {
      const { failed } = await setSegmentsRunning(workspaceId, [campaign.id], paused, websiteHost(campaign.source_website));
      if (failed.length) throw failed[0];
      toast.success(paused ? `${campaign.name} is running again` : `${campaign.name} is paused`);
      onChanged?.();
    } catch (err) {
      toast.error(errorMessage(err, paused ? "Couldn't run this segment." : "Couldn't pause this segment."));
    } finally {
      setBusy(false);
    }
  };
  return (
    <button type="button" disabled={busy} onClick={() => void run()}
      className={cn("inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium disabled:opacity-60",
        paused ? "bg-emerald-600 text-white hover:bg-emerald-700" : "border border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200")}>
      {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : paused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
      {paused ? "Run" : "Pause"}
    </button>
  );
}

function SegmentPage({ workspaceId, campaign, animate, live, onChanged }: { workspaceId: string; campaign: Campaign; animate?: boolean; live?: boolean; onChanged?: () => void }) {
  const { data: icp } = useSWR(["outbound-icp", workspaceId, campaign.icp], () => outbound.getIcp(workspaceId, campaign.icp));
  const f = icp?.filters;
  const groups: [string, string[]][] = f
    ? [
        ["Titles", f.person_titles ?? []],
        ["Seniority", f.person_seniorities ?? []],
        ["Company size", (f.organization_num_employees_ranges ?? []).map((r) => r.replace(",", "–") + " people")],
        ["Industries", [...(f.organization_industries ?? []), ...(f.q_organization_keyword_tags ?? [])]],
        ["Where", [...(f.person_locations ?? []), ...(f.organization_locations ?? [])]],
      ]
    : [];
  const s = campaign.stats;
  return (
    <div className={cn(card, "p-6")}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-2 text-lg font-semibold text-gray-950 dark:text-foreground">
            {campaign.name}
            {live ? (
              <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-medium ring-1", STATUS_CHIP[runState(campaign)])}>
                {campaign.status === "completed" ? "Finished" : STATUS_LABEL[runState(campaign)]}
              </span>
            ) : null}
          </p>
          {live && campaign.status === "paused" && campaign.pause_reason ? <p className="mt-0.5 text-[12px] text-amber-700 dark:text-amber-300">{campaign.pause_reason}</p> : null}
          {icp?.description ? <p className="mt-1 max-w-2xl text-[13px] leading-relaxed text-muted-foreground">{icp.description}</p> : null}
        </div>
        <div className="flex shrink-0 gap-2">
          {live ? <PauseResume workspaceId={workspaceId} campaign={campaign} onChanged={onChanged} /> : null}
          <Link href={workspacePath(workspaceId, "/settings/icp")} className="inline-flex h-8 items-center gap-1.5 rounded-full border border-gray-200 px-3 text-xs font-medium text-gray-700 hover:bg-gray-50 dark:border-border dark:text-foreground">
            <Pencil className="h-3.5 w-3.5" /> Edit targeting
          </Link>
          <Link href={workspacePath(workspaceId, `/autopilot/${campaign.id}`)} className="inline-flex h-8 items-center gap-1.5 rounded-full bg-gray-950 px-3 text-xs font-medium text-white hover:bg-gray-800 dark:bg-foreground dark:text-background">
            Open segment <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </div>
      <dl className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          ["Fit", campaign.fit_score ? `${campaign.fit_score}%` : "–"],
          ["Found", (s?.sourced ?? 0).toLocaleString()],
          ["Sent", (s?.sent ?? 0).toLocaleString()],
          ["Replied", (s?.replied ?? 0).toLocaleString()],
        ].map(([k, v], i) => (
          <div key={k} className={cn("rounded-2xl bg-gray-50 px-4 py-3 dark:bg-background/40", animate && rise)} style={animate ? delay(i, 90) : undefined}>
            <dt className="text-[11px] font-medium uppercase tracking-[0.06em] text-gray-400">{k}</dt>
            <dd className="mt-0.5 text-xl font-semibold tabular-nums text-gray-950 dark:text-foreground">{v}</dd>
          </div>
        ))}
      </dl>
      {icp ? (
        <div className="mt-5 grid gap-4 md:grid-cols-2">
          {groups.filter(([, v]) => v.length).map(([k, v], i) => (
            <div key={k} className={animate ? rise : undefined} style={animate ? delay(i + 4, 90) : undefined}>
              <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-gray-400">{k}</p>
              <div className="flex flex-wrap gap-1.5">
                {v.map((t) => <span key={t} className="rounded-lg bg-gray-100 px-2 py-0.5 text-[12px] text-gray-700 dark:bg-muted dark:text-foreground">{t}</span>)}
              </div>
            </div>
          ))}
          {icp.persona?.angle || icp.persona?.pains?.length ? (
            <div className="md:col-span-2 rounded-2xl border border-violet-100 bg-violet-50/50 p-4 dark:border-violet-900/40 dark:bg-violet-950/20">
              <p className="flex items-center gap-1.5 text-[12px] font-semibold text-violet-900 dark:text-violet-200"><Sparkles className="h-3.5 w-3.5" /> How Quill pitches them</p>
              {icp.persona.angle ? <p className="mt-1 text-[13px] text-gray-800 dark:text-foreground">{icp.persona.angle}</p> : null}
              {icp.persona.pains?.length ? (
                <p className="mt-1.5 text-[12px] text-muted-foreground">Their pains: {icp.persona.pains.join(" · ")}</p>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : (
        <div className="py-8 text-center"><Loader2 className="mx-auto h-4 w-4 animate-spin text-gray-400" /></div>
      )}
    </div>
  );
}

/* ---------------------------------------------------------- Companies/people */

type Row = CampaignLead & { segment: string; campaignId: string };

function Companies({ rows, onPeople, animate }: { rows: Row[]; onPeople: (company: string) => void; animate?: boolean }) {
  const companies = useMemo(() => {
    const m = new Map<string, { name: string; people: Row[]; segments: Set<string> }>();
    for (const r of rows) {
      const key = (r.company || "Unknown company").trim();
      const c = m.get(key.toLowerCase()) ?? { name: key, people: [], segments: new Set<string>() };
      c.people.push(r);
      c.segments.add(r.segment);
      m.set(key.toLowerCase(), c);
    }
    return [...m.values()].sort((a, b) => b.people.length - a.people.length);
  }, [rows]);
  return (
    <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {companies.map((c, i) => (
        <li key={c.name} className={animate ? rise : undefined} style={animate ? delay(i, 80) : undefined}>
          <button type="button" onClick={() => onPeople(c.name)} className={cn(card, "flex h-full w-full items-start gap-3 p-4 text-left transition hover:border-gray-300")}>
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gray-100 text-[12px] font-semibold text-gray-600 dark:bg-muted">{initials(c.name)}</span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[14px] font-semibold text-gray-950 dark:text-foreground">{c.name}</span>
              <span className="mt-0.5 block truncate text-[12px] text-muted-foreground">{[...c.segments].join(" · ")}</span>
              <span className="mt-2 flex items-center gap-1.5 text-[12px] text-gray-600 dark:text-foreground">
                <Users className="h-3.5 w-3.5 text-gray-400" /> {c.people.length} decision maker{c.people.length === 1 ? "" : "s"}
                <span className="truncate text-gray-400">· {c.people.map((p) => p.name.split(" ")[0]).join(", ")}</span>
              </span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function People({ workspaceId, rows, filter, onFilter, animate }: { workspaceId: string; rows: Row[]; filter: string; onFilter: (q: string) => void; animate?: boolean }) {
  const q = filter.trim().toLowerCase();
  const shown = q ? rows.filter((r) => [r.name, r.title, r.company, r.segment].some((x) => (x || "").toLowerCase().includes(q))) : rows;
  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="flex min-w-[220px] flex-1 items-center gap-2 rounded-xl border border-gray-200 bg-white px-3 dark:border-border dark:bg-card">
          <Search className="h-4 w-4 text-gray-400" />
          <input value={filter} onChange={(e) => onFilter(e.target.value)} placeholder="Search name, title, company or segment" aria-label="Search people" className="h-10 flex-1 bg-transparent text-[13px] outline-none" />
        </div>
        <span className="text-[12px] text-muted-foreground">{shown.length} of {rows.length} people</span>
      </div>
      <div className={cn(card, "overflow-hidden")}>
        <table className="w-full text-left text-[13px]">
          <thead className="border-b border-gray-100 text-[11px] uppercase tracking-[0.06em] text-gray-400 dark:border-border">
            <tr>
              <th className="px-4 py-2.5 font-medium">Decision maker</th>
              <th className="hidden px-4 py-2.5 font-medium md:table-cell">Company</th>
              <th className="hidden px-4 py-2.5 font-medium lg:table-cell">Email</th>
              <th className="px-4 py-2.5 font-medium">Stage</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100 dark:divide-border">
            {shown.map((r, i) => (
              <tr key={r.id} className={cn("hover:bg-gray-50/70 dark:hover:bg-muted/30", animate && "animate-in fade-in slide-in-from-left-1 duration-500 fill-mode-both motion-reduce:animate-none")} style={animate ? delay(i, 60) : undefined}>
                <td className="px-4 py-3">
                  <div className="flex items-center gap-3">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gray-100 text-[11px] font-semibold text-gray-600 dark:bg-muted">{initials(r.name)}</span>
                    <div className="min-w-0">
                      {r.lead_id ? (
                        <Link href={workspacePath(workspaceId, `/leads/${r.lead_id}`)} className="block truncate font-medium text-gray-950 hover:underline dark:text-foreground">{r.name}</Link>
                      ) : <span className="block truncate font-medium text-gray-950 dark:text-foreground">{r.name}</span>}
                      <p className="truncate text-[12px] text-muted-foreground">{r.title}</p>
                    </div>
                  </div>
                </td>
                <td className="hidden px-4 py-3 md:table-cell">
                  <p className="truncate text-gray-800 dark:text-foreground">{r.company}</p>
                  <span className="mt-0.5 inline-block max-w-full truncate rounded-md bg-gray-50 px-1.5 py-0.5 text-[10px] text-gray-500 dark:bg-muted/50">{r.segment}</span>
                </td>
                <td className="hidden px-4 py-3 lg:table-cell"><HiddenEmail email={r.email} /></td>
                <td className="px-4 py-3">
                  <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-medium", stageTone(r.stage))}>{STAGE_LABEL[r.stage] ?? r.stage}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!shown.length ? <p className="px-4 py-8 text-center text-[13px] text-muted-foreground">No one matches.</p> : null}
      </div>
    </>
  );
}

/** Hide an address so it can't be copied out and used elsewhere: pat@prospect.io → p•••@p•••••••.io */
export function maskEmail(email?: string | null) {
  const e = (email || "").trim();
  if (e.includes("•")) return e;
  const at = e.indexOf("@");
  if (at < 1) return "";
  const local = e.slice(0, at);
  const domain = e.slice(at + 1);
  const dot = domain.lastIndexOf(".");
  const name = dot > 0 ? domain.slice(0, dot) : domain;
  const tld = dot > 0 ? domain.slice(dot) : "";
  return `${local[0]}${"•".repeat(Math.max(local.length - 1, 3))}@${name[0] ?? ""}${"•".repeat(Math.max(name.length - 1, 3))}${tld}`;
}

function HiddenEmail({ email, empty = "–" }: { email?: string | null; empty?: string }) {
  const m = maskEmail(email);
  if (!m) return <span className="text-[12px] text-gray-400">{empty}</span>;
  return (
    <span className="inline-flex max-w-full select-none items-center gap-1 text-[12px] text-gray-500" title="Hidden. Pana sends to this address for you.">
      <Lock className="h-3 w-3 shrink-0 text-gray-400" aria-label="Hidden" />
      <span className="truncate">{m}</span>
    </span>
  );
}

function stageTone(stage: string) {
  if (["replied", "interested", "meeting"].includes(stage)) return "bg-violet-50 text-violet-700 dark:bg-violet-950/30 dark:text-violet-300";
  if (["enrolled", "finished"].includes(stage)) return "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300";
  if (["drafted", "enriched", "verified"].includes(stage)) return "bg-sky-50 text-sky-700 dark:bg-sky-950/30 dark:text-sky-300";
  if (["bounced", "unsubscribed"].includes(stage)) return "bg-rose-50 text-rose-700 dark:bg-rose-950/30 dark:text-rose-300";
  return "bg-gray-100 text-gray-700 dark:bg-muted dark:text-foreground";
}

function creditLabel(cost?: string) {
  const n = Number(cost || 0);
  if (!n) return "Free";
  return `${n % 1 ? n.toFixed(1) : n} credit${n === 1 ? "" : "s"}`;
}

/* ------------------------------------------------------------------ Emails */

type Draft = CampaignDraft & { campaignId: string; segment: string; sendCost?: string; leadCost?: string; canSend?: boolean };

/** The person's own email: their fields filled in, Quill's first line in place. */
function personal(text: string, d: Draft) {
  const first = d.name.split(" ")[0] || "there";
  const last = d.name.split(" ").slice(1).join(" ");
  return text
    .replace(/\{(lead_)?first_name\}/g, first)
    .replace(/\{(lead_)?last_name\}/g, last)
    .replace(/\{(lead_)?company\}/g, d.company || "your team")
    .replace(/\{(lead_title|job_title)\}/g, d.title || "")
    .replace(/\{personalized_line\}/g, d.opener || "");
}

function bodyFor(d: Draft, i: number) {
  const body = personal(d.emails[i]?.body ?? "", d);
  // Quill's first line goes above the first email (unless you wrote it yourself).
  if (i === 0 && d.opener && d.written_by !== "you" && !body.includes(d.opener)) return `${d.opener}\n\n${body}`;
  return body;
}

function Emails({ workspaceId, drafts, onSaved, fromEmail, animate, onPlayed, live }: { workspaceId: string; drafts: Draft[]; onSaved: () => void; fromEmail?: string; animate?: boolean; onPlayed?: () => void; live?: boolean }) {
  const [sel, setSel] = useState(drafts[0]?.id ?? "");
  const [step, setStep] = useState(0);
  const [editing, setEditing] = useState(false);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [saving, setSaving] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [sending, setSending] = useState(false);
  const [q, setQ] = useState("");
  const [seg, setSeg] = useState("");
  const segments = useMemo(() => [...new Set(drafts.map((x) => x.segment))], [drafts]);
  const needle = q.trim().toLowerCase();
  const listed = drafts.filter((x) => (!seg || x.segment === seg) && (!needle || [x.name, x.title, x.company].some((v) => (v || "").toLowerCase().includes(needle))));
  const d = drafts.find((x) => x.id === sel) ?? listed[0] ?? drafts[0];
  useEffect(() => {
    setEditing(false);
    setConfirming(false);
  }, [sel, step]);
  const email = d?.emails[Math.min(step, d.emails.length - 1)];
  const locked = !!email?.sent;
  const full = d ? bodyFor(d, step).replace(/\{sender_name\}/g, fromEmail?.split("@")[0] || "You") : "";
  // Quill "writes" the first person's first email while you watch.
  const [typed, typedDone] = useTypewriter(full, !!animate && !!d && d.id === drafts[0]?.id && step === 0, 2600);
  useAfter(!!d && typedDone, animate ? 1400 : 0, onPlayed);
  if (!d) return null;

  const first = d.name.split(" ")[0] || d.name;
  const next = d.emails.findIndex((e) => !e.sent);
  const allSent = next < 0;
  const sendable = !allSent && (d.stage === "drafted" || d.stage === "enrolled" || !d.stage);
  const cost = creditLabel(d.sendCost);

  const start = () => {
    if (locked) return;
    setSubject(personal(email?.subject ?? "", d));
    setBody(bodyFor(d, step));
    setEditing(true);
  };
  const save = async () => {
    if (!subject.trim() || !body.trim()) {
      toast.error("Add a subject and a message.");
      return;
    }
    setSaving(true);
    try {
      await outbound.saveCampaignDraft(workspaceId, d.campaignId, d.id, {
        emails: [{ step: email.step, subject: subject.trim(), body: body.trim() }],
        send: false,
      });
      toast.success(`Saved ${first}'s email ${step + 1}`);
      setEditing(false);
      onSaved();
    } catch (err) {
      toast.error(errorMessage(err, "Couldn't save the email."));
    } finally {
      setSaving(false);
    }
  };
  const sendNow = async () => {
    setSending(true);
    try {
      await outbound.sendDraftNow(workspaceId, d.campaignId, d.id);
      toast.success(`Email ${next + 1} to ${first} is on its way`);
      setConfirming(false);
      onSaved();
    } catch (err) {
      toast.error(errorMessage(err, "Couldn't send the email."));
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="grid gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
      <div className="min-w-0">
        <div className="mb-2 flex items-center gap-2 rounded-xl border border-gray-200 bg-white px-3 dark:border-border dark:bg-card">
          <Search className="h-4 w-4 text-gray-400" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search people" aria-label="Search emails" className="h-9 flex-1 bg-transparent text-[13px] outline-none" />
          <span className="text-[11px] text-gray-400">{listed.length}</span>
        </div>
        {segments.length > 1 ? (
          <div className="mb-2 flex flex-wrap gap-1">
            {["", ...segments].map((s) => (
              <button key={s || "all"} type="button" onClick={() => setSeg(s)}
                className={cn("max-w-full truncate rounded-full border px-2.5 py-1 text-[11px] font-medium transition",
                  seg === s ? "border-gray-950 bg-gray-950 text-white dark:border-foreground dark:bg-foreground dark:text-background" : "border-gray-200 bg-white text-gray-600 hover:border-gray-300 dark:border-border dark:bg-card")}>
                {s || `Every segment`}
              </button>
            ))}
          </div>
        ) : null}
        <ul className="max-h-[600px] space-y-1.5 overflow-y-auto pr-1">
          {listed.map((x, i) => {
            const sent = x.emails.filter((e) => e.sent).length;
            return (
              <li key={x.id} className={animate ? rise : undefined} style={animate ? delay(i, 70) : undefined}>
                <button
                  type="button"
                  onClick={() => { setSel(x.id); setStep(0); }}
                  className={cn(
                    "flex w-full items-center gap-3 rounded-xl border bg-white px-3 py-2.5 text-left transition dark:bg-card",
                    x.id === d.id ? "border-gray-950 ring-1 ring-gray-950 dark:border-foreground dark:ring-foreground" : "border-gray-200 hover:border-gray-300 dark:border-border",
                  )}
                >
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gray-100 text-[11px] font-semibold text-gray-600 dark:bg-muted">{initials(x.name)}</span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5">
                      <span className="truncate text-[13px] font-semibold text-gray-950 dark:text-foreground">{x.name}</span>
                      {x.written_by === "you" ? <Pencil className="h-3 w-3 shrink-0 text-gray-400" aria-label="Edited by you" /> : null}
                    </span>
                    <span className="block truncate text-[11px] text-muted-foreground">{[x.title, x.company].filter(Boolean).join(" · ")}</span>
                  </span>
                  <span className={cn("shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-medium",
                    sent ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300" : "bg-gray-100 text-gray-600 dark:bg-muted dark:text-muted-foreground")}>
                    {sent ? `${sent}/${x.emails.length} sent` : `${x.emails.length} email${x.emails.length === 1 ? "" : "s"}`}
                  </span>
                </button>
              </li>
            );
          })}
          {!listed.length ? <li className="px-2 py-6 text-center text-[12px] text-muted-foreground">No one matches.</li> : null}
        </ul>
      </div>

      <div className={cn(card, "flex min-w-0 flex-col overflow-hidden")}>
        <div className="flex items-center gap-3 border-b border-gray-100 px-5 py-3.5 dark:border-border">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gray-100 text-[12px] font-semibold text-gray-600 dark:bg-muted">{initials(d.name)}</span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[14px] font-semibold text-gray-950 dark:text-foreground">{d.name}</p>
            <p className="truncate text-[12px] text-muted-foreground">{[d.title, d.company].filter(Boolean).join(" · ")}</p>
          </div>
          <span className="hidden shrink-0 rounded-md bg-gray-50 px-2 py-1 text-[11px] text-gray-500 sm:inline dark:bg-muted/50">{d.segment}</span>
        </div>
        {d.emails.length > 1 ? (
          <div className="flex gap-1 overflow-x-auto border-b border-gray-100 px-4 pt-3 dark:border-border">
            {d.emails.map((e, i) => (
              <button key={e.step} type="button" onClick={() => setStep(i)}
                className={cn("-mb-px shrink-0 border-b-2 px-3 pb-2 text-[12px] font-medium", i === step ? "border-gray-950 text-gray-950 dark:border-foreground dark:text-foreground" : "border-transparent text-gray-500 hover:text-gray-900")}>
                {e.sent ? <Check className="mr-1 inline h-3 w-3 text-emerald-600" aria-label="Sent" /> : null}Email {i + 1}<span className="ml-1 text-gray-400">{e.delay_days ? `· day ${d.emails.slice(0, i + 1).reduce((t, x) => t + x.delay_days, 0)}` : "· first"}</span>
              </button>
            ))}
          </div>
        ) : null}
        <dl className="divide-y divide-gray-100 text-[13px] dark:divide-border">
          <div className="flex gap-3 px-5 py-2.5"><dt className="w-12 shrink-0 text-gray-400">From</dt><dd className="truncate text-gray-700 dark:text-foreground">{fromEmail || "Your mailbox (connect one to send)"}</dd></div>
          <div className="flex items-center gap-3 px-5 py-2.5">
            <dt className="w-12 shrink-0 text-gray-400">To</dt>
            <dd className="flex min-w-0 items-center gap-2 text-gray-900 dark:text-foreground">
              <span className="truncate">{d.name}</span>
              <HiddenEmail email={d.email} empty="Address found when it sends" />
            </dd>
          </div>
          <div className="flex items-center gap-3 px-5 py-2.5">
            <dt className="w-12 shrink-0 text-gray-400">Subject</dt>
            <dd className="min-w-0 flex-1 font-semibold text-gray-950 dark:text-foreground">
              {editing ? (
                <input value={subject} onChange={(e) => setSubject(e.target.value)} aria-label="Subject" className="w-full rounded-lg border border-gray-200 px-2 py-1 font-semibold outline-none focus:border-gray-400 dark:border-border dark:bg-background" />
              ) : personal(email?.subject ?? "", d) || <span className="text-gray-400">No subject</span>}
            </dd>
          </div>
        </dl>
        {editing ? (
          <div className="flex-1 border-t border-gray-100 px-5 py-4 dark:border-border">
            <Textarea value={body} onChange={(e) => setBody(e.target.value)} rows={12} aria-label="Message" className="text-[14px] leading-relaxed" />
            <p className="mt-1.5 text-[11px] text-muted-foreground">{"{sender_name}"} becomes your name when it sends.</p>
            <div className="mt-3 flex justify-end gap-2">
              <Button variant="outline" size="sm" disabled={saving} onClick={() => setEditing(false)}>Cancel</Button>
              <Button size="sm" disabled={saving} onClick={() => void save()} className="gap-1.5">
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} Save email
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex-1 border-t border-gray-100 px-5 py-4 dark:border-border">
            <p className="whitespace-pre-line text-[14px] leading-relaxed text-gray-800 dark:text-foreground">
              {typed}
              {!typedDone ? <Caret /> : null}
            </p>
            {locked ? (
              <p className="mt-3 text-[11px] text-emerald-700 dark:text-emerald-300"><Check className="mr-1 inline h-3 w-3" />Sent, so it can't change</p>
            ) : null}
          </div>
        )}

        {!editing ? (
          <div className="border-t border-gray-100 bg-gray-50/60 px-5 py-3 dark:border-border dark:bg-background/40">
            {confirming ? (
              <div className="flex flex-wrap items-center gap-2">
                <p className="mr-auto text-[13px] text-gray-800 dark:text-foreground">
                  Send email {next + 1} to {first} now? <span className="font-semibold">{cost}</span>
                  <span className="block text-[11px] text-muted-foreground">It goes out from your mailbox in the next minute and can't be taken back.</span>
                </p>
                <Button variant="outline" size="sm" disabled={sending} onClick={() => setConfirming(false)}>Cancel</Button>
                <Button size="sm" disabled={sending} onClick={() => void sendNow()} className="gap-1.5">
                  {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} Send now
                </Button>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <p className="mr-auto flex min-w-0 items-center gap-1.5 text-[11px] text-muted-foreground">
                  <AgentAvatar id="quill" size="xs" /> Written for {first} only
                  {Number(d.leadCost || 0) ? <span>· finding {first} cost {creditLabel(d.leadCost)} (already paid)</span> : null}
                </p>
                <Button variant="outline" size="sm" disabled={locked} onClick={start} className="gap-1.5" title={locked ? "Already sent" : undefined}>
                  <Pencil className="h-3.5 w-3.5" /> Edit
                </Button>
                {allSent ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[12px] font-medium text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300"><Check className="h-3.5 w-3.5" /> All {d.emails.length} sent</span>
                ) : (
                  <Button size="sm" disabled={!d.canSend || !sendable} onClick={() => setConfirming(true)} className="gap-1.5"
                    title={!d.canSend ? "Connect a mailbox to send" : !sendable ? "This person can't be emailed right now" : undefined}>
                    <Send className="h-3.5 w-3.5" /> Send email {next + 1} now
                    <span className="rounded-full bg-white/20 px-1.5 py-0.5 text-[10px] font-semibold">{cost}</span>
                  </Button>
                )}
              </div>
            )}
            {!d.canSend && !allSent && !confirming ? <p className="mt-1.5 text-right text-[11px] text-amber-700 dark:text-amber-300">Connect a mailbox to send.</p> : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- Settings */

const REPLY_MODES: { value: ReplyMode; label: string; hint: string }[] = [
  { value: "auto", label: "Echo replies for you", hint: "Answers questions and interested people right away, in your voice." },
  { value: "draft", label: "Echo drafts, you approve", hint: "Every answer waits in Replies until you press send." },
  { value: "off", label: "Off", hint: "Echo only sorts replies. You answer them yourself." },
];

function SettingCard({ icon, title, value, hint, tone, onChange, action = "Change" }: {
  icon: ReactNode;
  title: string;
  value: ReactNode;
  hint?: ReactNode;
  tone?: "ok" | "warn";
  onChange: () => void;
  action?: string;
}) {
  return (
    <button
      type="button"
      onClick={onChange}
      className={cn(card, "group flex h-full w-full flex-col p-5 text-left transition hover:-translate-y-0.5 hover:border-gray-300 hover:shadow-[0_12px_30px_-18px_rgba(0,0,0,0.25)]", tone === "warn" && "border-amber-200 bg-amber-50/40 dark:border-amber-900/50")}
    >
      <span className="flex items-center justify-between gap-2">
        <span className={cn("flex h-9 w-9 items-center justify-center rounded-xl", tone === "warn" ? "bg-amber-100 text-amber-800" : tone === "ok" ? "bg-emerald-50 text-emerald-700" : "bg-gray-100 text-gray-600 dark:bg-muted")}>{icon}</span>
        <span className="rounded-full border border-gray-200 px-2.5 py-0.5 text-[11px] font-medium text-gray-600 transition group-hover:border-gray-950 group-hover:bg-gray-950 group-hover:text-white dark:border-border dark:text-foreground">{action}</span>
      </span>
      <span className="mt-4 text-[11px] font-semibold uppercase tracking-[0.08em] text-gray-400">{title}</span>
      <span className="mt-1 block truncate text-[15px] font-semibold text-gray-950 dark:text-foreground">{value}</span>
      {hint ? <span className="mt-1 text-[12px] leading-relaxed text-muted-foreground">{hint}</span> : null}
    </button>
  );
}

function SettingDialog({ open, onClose, icon, title, description, children, footer }: {
  open: boolean;
  onClose: () => void;
  icon: ReactNode;
  title: string;
  description: string;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <Dialog open={open} onOpenChange={(o) => (o ? null : onClose())}>
      <DialogContent className="w-[96vw] max-w-lg gap-0 overflow-hidden rounded-[20px] p-0">
        <div className="border-b border-gray-100 px-5 py-4 dark:border-border">
          <DialogTitle className="flex items-center gap-2.5 text-[15px] font-semibold">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-gray-100 text-gray-700 dark:bg-muted dark:text-foreground">{icon}</span>
            {title}
          </DialogTitle>
          <DialogDescription className="mt-1.5 text-[12px]">{description}</DialogDescription>
        </div>
        <div className="max-h-[60vh] overflow-y-auto px-5 py-4">{children}</div>
        {footer ? <div className="flex justify-end gap-2 border-t border-gray-100 bg-gray-50/60 px-5 py-3 dark:border-border dark:bg-background/40">{footer}</div> : null}
      </DialogContent>
    </Dialog>
  );
}

function SendSettings({ workspaceId, profile, mailboxes, campaigns, connect, onSaved }: {
  workspaceId: string;
  profile?: CompanyProfile;
  mailboxes: Mailbox[];
  campaigns: Campaign[];
  /** Connect buttons (Gmail, Outlook, SMTP), for the mailbox pop-up. */
  connect?: ReactNode;
  onSaved: (p: CompanyProfile) => void;
}) {
  const [open, setOpen] = useState<null | "mailbox" | "replies" | "meeting" | "rules">(null);
  const [booking, setBooking] = useState("");
  const [mode, setMode] = useState<ReplyMode>("auto");
  const [saving, setSaving] = useState(false);
  const replyMode = (profile?.reply_mode as ReplyMode) || "auto";
  const connected = mailboxes.filter((m) => m.status === "connected");
  const modeInfo = REPLY_MODES.find((m) => m.value === replyMode) ?? REPLY_MODES[0];

  const openDialog = (k: NonNullable<typeof open>) => {
    setBooking(profile?.booking_url ?? "");
    setMode(replyMode);
    setOpen(k);
  };
  const save = async (data: Partial<CompanyProfile>, done: string) => {
    setSaving(true);
    try {
      const saved = await outbound.saveCompanyProfile(workspaceId, data);
      onSaved(saved);
      toast.success(done);
      setOpen(null);
    } catch (err) {
      toast.error(errorMessage(err, "Couldn't save."));
    } finally {
      setSaving(false);
    }
  };
  const cancel = (
    <Button variant="outline" size="sm" disabled={saving} onClick={() => setOpen(null)}>Cancel</Button>
  );

  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className={rise} style={delay(0, 90)}>
          <SettingCard
            icon={<Send className="h-4 w-4" />}
            title="Sending from"
            tone={connected.length ? "ok" : "warn"}
            value={connected[0]?.email_address ?? "No mailbox yet"}
            hint={connected.length > 1 ? `+${connected.length - 1} more mailbox${connected.length > 2 ? "es" : ""}` : connected.length ? "Your own address, a few at a time" : "Connect one to start sending"}
            action={connected.length ? "Manage" : "Connect"}
            onChange={() => openDialog("mailbox")}
          />
        </div>
        <div className={rise} style={delay(1, 90)}>
          <SettingCard
            icon={<MessageSquareReply className="h-4 w-4" />}
            title="Replies"
            value={modeInfo.label}
            hint={modeInfo.hint}
            onChange={() => openDialog("replies")}
          />
        </div>
        <div className={rise} style={delay(2, 90)}>
          <SettingCard
            icon={<CalendarClock className="h-4 w-4" />}
            title="Meeting link"
            tone={profile?.booking_url ? "ok" : undefined}
            value={profile?.booking_url ? host(profile.booking_url) : "Not set"}
            hint={profile?.booking_url ? "Echo shares it when someone wants to talk" : "Add one so people can book a time"}
            action={profile?.booking_url ? "Change" : "Add"}
            onChange={() => openDialog("meeting")}
          />
        </div>
        <div className={rise} style={delay(3, 90)}>
          <SettingCard
            icon={<ShieldCheck className="h-4 w-4" />}
            title="Sending rules"
            value="Mon–Fri, 9–5"
            hint="Their time zone · safe daily limits · stops on reply"
            action="View"
            onChange={() => setOpen("rules")}
          />
        </div>
      </div>

      {campaigns.length ? (
        <section className={cn(card, rise, "mt-4 p-5")} style={delay(4, 90)}>
          <p className="text-sm font-semibold text-gray-950 dark:text-foreground">Budgets per segment</p>
          <p className="mt-0.5 text-[12px] text-muted-foreground">How many credits and people each segment may use.</p>
          <ul className="mt-3 grid gap-2 sm:grid-cols-2">
            {campaigns.map((c) => (
              <li key={c.id}>
                <Link href={workspacePath(workspaceId, `/autopilot/${c.id}`)} className="flex items-center justify-between gap-3 rounded-xl border border-gray-100 px-3 py-2.5 text-[13px] hover:border-gray-300 dark:border-border">
                  <span className="truncate font-medium text-gray-900 dark:text-foreground">{c.name}</span>
                  <span className="flex shrink-0 items-center gap-1 text-[12px] text-muted-foreground">Edit budget <ArrowRight className="h-3 w-3" /></span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <SettingDialog
        open={open === "mailbox"}
        onClose={() => setOpen(null)}
        icon={<Send className="h-4 w-4" />}
        title="Sending from"
        description="Relay sends from your own address within safe daily limits, and reads replies there."
        footer={
          <Link href={workspacePath(workspaceId, "/settings/integrations")} className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-gray-950 px-3 text-xs font-medium text-white hover:bg-gray-800 dark:bg-foreground dark:text-background">
            Mailbox settings <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        }
      >
        {mailboxes.length ? (
          <ul className="space-y-2">
            {mailboxes.map((m) => (
              <li key={m.id} className="flex items-center gap-3 rounded-xl border border-gray-100 px-3 py-2.5 dark:border-border">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gray-100 text-gray-600 dark:bg-muted"><Mail className="h-3.5 w-3.5" /></span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-medium text-gray-950 dark:text-foreground">{m.email_address}</span>
                  <span className="block text-[11px] capitalize text-muted-foreground">{m.provider}</span>
                </span>
                <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium", m.status === "connected" ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-800")}>
                  {m.status === "connected" ? "Connected" : "Needs attention"}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-[13px] text-muted-foreground">No mailbox yet. Emails start sending as soon as you connect one.</p>
        )}
        {!connected.length && connect ? <div className="mt-4">{connect}</div> : null}
      </SettingDialog>

      <SettingDialog
        open={open === "replies"}
        onClose={() => setOpen(null)}
        icon={<MessageSquareReply className="h-4 w-4" />}
        title="How replies are handled"
        description="Echo reads every reply, sorts it (interested, question, not now, unsubscribe) and answers the way you choose."
        footer={
          <>
            {cancel}
            <Button size="sm" disabled={saving || mode === replyMode} onClick={() => void save({ reply_mode: mode }, "Reply settings saved")} className="gap-1.5">
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} Save
            </Button>
          </>
        }
      >
        <div role="radiogroup" aria-label="Replies" className="space-y-2">
          {REPLY_MODES.map((m) => (
            <button
              key={m.value}
              type="button"
              role="radio"
              aria-checked={mode === m.value}
              onClick={() => setMode(m.value)}
              className={cn("flex w-full items-start gap-3 rounded-xl border px-3.5 py-3 text-left transition", mode === m.value ? "border-gray-950 bg-gray-50 ring-1 ring-gray-950 dark:border-foreground dark:bg-muted/40 dark:ring-foreground" : "border-gray-200 hover:border-gray-300 dark:border-border")}
            >
              <span className={cn("mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border", mode === m.value ? "border-gray-950 dark:border-foreground" : "border-gray-300")}>
                {mode === m.value ? <span className="h-2 w-2 rounded-full bg-gray-950 dark:bg-foreground" /> : null}
              </span>
              <span>
                <span className="block text-[13px] font-semibold text-gray-950 dark:text-foreground">{m.label}</span>
                <span className="block text-[12px] text-muted-foreground">{m.hint}</span>
              </span>
            </button>
          ))}
        </div>
      </SettingDialog>

      <SettingDialog
        open={open === "meeting"}
        onClose={() => setOpen(null)}
        icon={<CalendarClock className="h-4 w-4" />}
        title="Meeting link"
        description="When someone wants to talk, Echo sends this link so they can pick a time. Leave it empty and Echo asks them for a time instead."
        footer={
          <>
            {cancel}
            <Button
              size="sm"
              disabled={saving || booking.trim() === (profile?.booking_url ?? "")}
              onClick={() => void save({ booking_url: booking.trim() ? normalizeUrl(booking) : "" }, booking.trim() ? "Meeting link saved" : "Meeting link removed")}
              className="gap-1.5"
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} Save
            </Button>
          </>
        }
      >
        <Label htmlFor="flow-booking">Link</Label>
        <Input
          id="flow-booking"
          autoFocus
          value={booking}
          onChange={(e) => setBooking(e.target.value)}
          placeholder="cal.com/you/intro or calendly.com/you"
          inputMode="url"
          className="mt-1.5"
          onKeyDown={(e) => {
            if (e.key === "Enter") void save({ booking_url: booking.trim() ? normalizeUrl(booking) : "" }, "Meeting link saved");
          }}
        />
        <p className="mt-2 text-[11px] text-muted-foreground">Calendly, Cal.com, HubSpot or Google Calendar booking pages all work.</p>
      </SettingDialog>

      <SettingDialog
        open={open === "rules"}
        onClose={() => setOpen(null)}
        icon={<ShieldCheck className="h-4 w-4" />}
        title="Sending rules"
        description="Relay follows these for every segment, so your mailbox stays healthy and nobody gets too much."
        footer={
          <Link href={workspacePath(workspaceId, "/leads/do-not-contact")} className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 text-xs font-medium hover:bg-gray-50 dark:border-border dark:bg-card">
            Do-not-contact list <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        }
      >
        <ul className="space-y-2.5 text-[13px] text-gray-700 dark:text-foreground">
          {[
            "Sends Monday to Friday, 9am to 5pm in each person's own time zone",
            "Safe daily limits per mailbox, warmed up slowly",
            "A reply stops the rest of that person's sequence",
            "Unsubscribes and your do-not-contact list are never emailed",
            "Bounced addresses are dropped straight away",
          ].map((t) => (
            <li key={t} className="flex gap-2.5"><Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" /> {t}</li>
          ))}
        </ul>
      </SettingDialog>
    </>
  );
}

/* ---------------------------------------------------------------- Find more */

/** Before a mailbox: change how many people each segment finds first. */
function FindMore({ workspaceId, campaigns, rows, onSaved }: { workspaceId: string; campaigns: Campaign[]; rows: number; onSaved: () => void }) {
  const waiting = campaigns.filter((c) => c.status === "draft" && !(c.mailbox_ids?.length));
  const current = waiting[0]?.sample_size ?? 10;
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(current);
  const [saving, setSaving] = useState(false);
  const { data: estimate } = useSWR(open && waiting[0] ? ["outbound-campaign-estimate", workspaceId, waiting[0].id] : null, () =>
    outbound.getCampaignEstimate(workspaceId, waiting[0].id),
  );
  if (!waiting.length) return null;

  const save = async () => {
    setSaving(true);
    try {
      await Promise.all(waiting.map((c) => outbound.updateCampaign(workspaceId, c.id, { sample_size: value })));
      toast.success(value === 0 ? "Scout is finding everyone in your segments" : `Scout will find ${value.toLocaleString()} people per segment`);
      setOpen(false);
      onSaved();
    } catch (err) {
      toast.error(errorMessage(err, "Couldn't change it."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => { setValue(current); setOpen(true); }}
        className="inline-flex h-8 items-center gap-1.5 rounded-full bg-gray-950 px-3.5 text-xs font-medium text-white hover:bg-gray-800 dark:bg-foreground dark:text-background"
      >
        <Users className="h-3.5 w-3.5" /> Find more people
      </button>
      <SettingDialog
        open={open}
        onClose={() => setOpen(false)}
        icon={<Users className="h-4 w-4" />}
        title="How many people to find"
        description={`Right now each segment finds ${sampleLabel(current).toLowerCase()} and waits for a mailbox (${rows.toLocaleString()} found so far). Raise it to fill your segments now.`}
        footer={
          <>
            <Button variant="outline" size="sm" disabled={saving} onClick={() => setOpen(false)}>Cancel</Button>
            <Button size="sm" disabled={saving || value === current} onClick={() => void save()} className="gap-1.5">
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} Find them
            </Button>
          </>
        }
      >
        <SampleSizePicker
          value={value}
          onChange={setValue}
          segments={waiting.length}
          costPerLead={estimate ? Number(estimate.cost_per_lead) : undefined}
          reachable={undefined}
        />
        <p className="mt-3 rounded-xl bg-gray-50 px-3 py-2 text-[11px] text-muted-foreground dark:bg-background/40">
          Applies to {waiting.length} segment{waiting.length === 1 ? "" : "s"} waiting for a mailbox. Once a mailbox is connected, Scout finds more every day within your sending limits.
        </p>
      </SettingDialog>
    </>
  );
}

/* -------------------------------------------------------------------- Flow */

export function AutopilotFlow({
  workspaceId,
  job,
  banner,
  onChanged,
  connect,
  mode = "setup",
  scope,
  initialStep,
}: {
  workspaceId: string;
  /** The setup run; null in project mode when there was never one. */
  job: AutostartJob | null;
  /** setup: follow the team while it sets up. project: edit a running project. */
  mode?: "setup" | "project";
  /** Project mode: only one website's segments (folder key) or one segment. */
  scope?: { site?: string | null; segment?: string | null };
  /** Open on this step (project mode). */
  initialStep?: FlowKey;
  /** Connect buttons (Gmail, Outlook, SMTP) for the Send step's mailbox pop-up. */
  connect?: ReactNode;
  /** Shown above the page (connect a mailbox, add credits, an error). */
  banner?: ReactNode;
  onChanged: () => unknown;
}) {
  const project = mode === "project";
  const running = !project && job?.status === "running";
  const byKey = new Map((job?.steps || []).map((s) => [s.key, s]));
  const reviewing = !project && job?.blocker === "review" && !!job.review && !job.review.approved;
  const ids = job?.campaign_ids || [];

  const { data: profile, mutate: mutateProfile } = useSWR(["outbound-company-profile", workspaceId], () => outbound.getCompanyProfile(workspaceId), {
    refreshInterval: running ? 4000 : 0,
  });
  const { data: list, mutate: mutateList } = useSWR(project || ids.length ? ["outbound-campaigns", workspaceId] : null, () => outbound.listCampaigns(workspaceId), {
    refreshInterval: running ? 5000 : project ? 30000 : 0,
  });
  const campaigns = useMemo(() => {
    const all = Array.isArray(list) ? list : list?.results ?? [];
    // A project is every segment you still run; setup shows the ones it made.
    if (project)
      return all.filter(
        (c) =>
          c.status !== "stopped" &&
          (!scope?.site || (websiteHost(c.source_website) || MANUAL_GROUP_KEY) === scope.site) &&
          (!scope?.segment || c.id === scope.segment),
      );
    return ids.map((id) => all.find((c) => c.id === id)).filter((c): c is Campaign => !!c);
  }, [list, project, scope?.site, scope?.segment, ids.join(",")]); // eslint-disable-line react-hooks/exhaustive-deps

  const { data: rows = [] } = useSWR(
    campaigns.length ? ["autopilot-flow-leads", workspaceId, campaigns.map((c) => c.id).join(",")] : null,
    async () => {
      const pages = await Promise.all(campaigns.map((c) => outbound.listCampaignLeads(workspaceId, c.id, { page_size: 100 }).then((p) => ({ c, p }))));
      return pages.flatMap(({ c, p }) =>
        (p.results ?? []).filter((l) => !["skipped", "failed", "excluded", "locked", "sourced"].includes(l.stage)).map((l) => ({ ...l, segment: c.name, campaignId: c.id })),
      );
    },
    { refreshInterval: running ? 6000 : 30000 },
  );
  const { data: drafts = [], mutate: mutateDrafts } = useSWR(
    campaigns.length ? ["autopilot-flow-drafts", workspaceId, campaigns.map((c) => c.id).join(","), project] : null,
    async () => {
      const all = await Promise.all(campaigns.map((c) => outbound.listCampaignDrafts(workspaceId, c.id, { live: project }).then((r) => r.drafts.map((d) => ({ ...d, campaignId: c.id, segment: c.name, sendCost: r.send_cost, leadCost: r.lead_cost, canSend: r.can_send })))));
      return all.flat();
    },
    { refreshInterval: running ? 8000 : 0 },
  );
  const { data: mailboxes = [] } = useSWR(["outbound-mailboxes", workspaceId], () => outbound.listMailboxes(workspaceId));
  const sender = mailboxes.find((m) => m.status === "connected");

  // A running project has no setup steps to follow: each step's state comes from what exists.
  const sentTotal = campaigns.reduce((n, c) => n + (c.stats?.sent ?? 0), 0);
  const derived: Record<AutostartStep["key"], Status> = {
    learn: "done",
    segments: campaigns.length ? "done" : "pending",
    prospects: rows.length || campaigns.some((c) => (c.stats?.sourced ?? 0) > 0) ? "done" : "pending",
    emails: drafts.length || sentTotal ? "done" : "pending",
    send: campaigns.some((c) => c.status === "active") ? "done" : campaigns.length ? "blocked" : "pending",
  };
  const statusOf = (k: AutostartStep["key"]): Status => (project ? derived[k] : byKey.get(k)?.status ?? "pending");

  // Where the team is now.
  const current: FlowKey = project
    ? "segments"
    : reviewing
      ? "segments"
      : (FLOW.find((f) => ["running", "blocked", "failed"].includes(statusOf(f.job)))?.key ?? (job?.status === "done" ? "send" : "research"));

  // Playback: walk through the steps in order (1 → current), each one playing
  // its animation before handing over to the next. Played steps are
  // remembered for this run, so a refresh doesn't replay them.
  const storeKey = `autopilot-played:${job?.id ?? "project"}`;
  const [played, setPlayed] = useState<FlowKey[]>(() => (project ? FLOW.map((f) => f.key) : []));
  useEffect(() => {
    if (project) return;
    try {
      setPlayed(JSON.parse(sessionStorage.getItem(storeKey) || "[]"));
    } catch {
      setPlayed([]);
    }
  }, [storeKey, project]);
  const markPlayed = useCallback(
    (k: FlowKey) =>
      setPlayed((prev) => {
        if (prev.includes(k)) return prev;
        const next = [...prev, k];
        try {
          sessionStorage.setItem(storeKey, JSON.stringify(next));
        } catch {
          /* private mode: replay is fine */
        }
        return next;
      }),
    [storeKey],
  );
  const currentIdx = FLOW.findIndex((f) => f.key === current);
  const autoView: FlowKey = FLOW.find((f, i) => i <= currentIdx && !played.includes(f.key))?.key ?? current;
  const [picked, setPicked] = useState<FlowKey | null>(initialStep ?? null);
  const [segment, setSegment] = useState<string | null>(null);
  const [peopleQuery, setPeopleQuery] = useState("");
  const view: FlowKey = picked ?? autoView;
  const following = picked === null;
  /** This step is playing for the first time (animate it, then hand over). */
  const playing = (k: FlowKey) => following && view === k && !played.includes(k);
  const done = (k: AutostartStep["key"]) => statusOf(k) === "done";

  const companyCount = new Set(rows.map((r) => (r.company || "").toLowerCase())).size;

  // Hand-offs for the steps without their own animation timer.
  useAfter(playing("segments") && done("segments") && !reviewing && campaigns.length > 0, 2200, () => markPlayed("segments"));
  useAfter(playing("companies") && done("prospects") && rows.length > 0, 1200 + Math.min(companyCount, 14) * 80, () => markPlayed("companies"));
  useAfter(playing("people") && done("prospects") && rows.length > 0, 1400 + Math.min(rows.length, 14) * 60, () => markPlayed("people"));
  // No drafts to show (already in the sequence): emails hand over once Quill is done.
  useAfter(playing("emails") && done("emails") && drafts.length === 0, 1500, () => markPlayed("emails"));

  const counts: Partial<Record<FlowKey, number>> = {
    companies: rows.length ? companyCount : undefined,
    people: rows.length || undefined,
    emails: drafts.length || undefined,
  };
  // Which company this view is about. The workspace profile holds only the
  // latest website; a run (project) for another site keeps its own copy.
  const profileSite = host(profile?.website_url);
  const jobSite = host(job?.website_url);
  const manualScope = project && scope?.site === MANUAL_GROUP_KEY;
  const scopedSite = project && !manualScope ? scope?.site || (scope?.segment ? jobSite : "") : "";
  const ownCompany = project ? (!!scopedSite && scopedSite !== profileSite) : (!!jobSite && jobSite !== profileSite);
  const companyJob = ownCompany && job && (!project || jobSite === scopedSite) ? job : null;
  const company: CompanyProfile | undefined = ownCompany
    ? ({
        company_name: "",
        summary: "",
        offering: "",
        tone: "",
        logo_url: "",
        ...(companyJob?.company ?? {}),
        value_props: companyJob?.company?.value_props ?? [],
        proof_points: companyJob?.company?.proof_points ?? [],
        target_customers: companyJob?.company?.target_customers ?? [],
        competitors: companyJob?.company?.competitors ?? [],
        website_url: companyJob?.company?.website_url || companyJob?.website_url || `https://${scopedSite || jobSite}`,
      } as CompanyProfile)
    : profile;
  const site = host(company?.website_url);
  // The site's own icon when Atlas kept no logo (same icons as the sidebar folders).
  const { data: siteIcons } = useSWR(
    site && !company?.logo_url ? ["autopilot-flow-site-icons", workspaceId] : null,
    () => outbound.siteIcons(workspaceId),
    { revalidateOnFocus: false, dedupingInterval: 3600_000 },
  );
  const logo = company?.logo_url || (site ? siteIcons?.icons?.[site] : "") || "";
  const selectedCampaign = campaigns.find((c) => c.id === segment) ?? campaigns[0];

  const go = (k: FlowKey) => {
    setPicked(k === autoView ? null : k);
    if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
  };

  return (
    <div className="mx-auto grid w-full max-w-[1320px] gap-6 px-4 py-6 lg:grid-cols-[280px_minmax(0,1fr)] lg:px-6">
      {/* Rail */}
      <aside className="lg:sticky lg:top-4 lg:self-start">
        <div className={cn(card, "p-4")}>
          <div className="flex items-center gap-2.5">
            {logo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={logo} alt="" className="h-8 w-8 rounded-lg border border-gray-100 bg-white object-contain p-0.5" />
            ) : (
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-gray-950 text-[11px] font-semibold text-white dark:bg-foreground dark:text-background">
                {initials(company?.company_name || site || "?")}
              </span>
            )}
            <div className="min-w-0">
              <p className="truncate text-[14px] font-semibold text-gray-950 dark:text-foreground">{company?.company_name || site || "Your company"}</p>
              {site ? <p className="truncate text-[11px] text-muted-foreground">{site}</p> : null}
            </div>
          </div>
          {project ? (() => {
            const gr = groupRun(campaigns);
            const tone = gr.sending ? "emerald" : gr.finding ? "sky" : "amber";
            return (
              <p className={cn("mt-3 flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-[11px] font-medium",
                tone === "emerald" ? "bg-emerald-50 text-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-200"
                  : tone === "sky" ? "bg-sky-50 text-sky-800 dark:bg-sky-950/30 dark:text-sky-200"
                    : "bg-amber-50 text-amber-800 dark:bg-amber-950/30 dark:text-amber-200")}>
                <span className={cn("h-1.5 w-1.5 rounded-full", tone === "emerald" ? "animate-pulse bg-emerald-500" : tone === "sky" ? "animate-pulse bg-sky-500" : "bg-amber-500")} />
                {gr.sending ? `Live · ${gr.sending} sending` : gr.finding ? `Finding people · ${gr.finding} segment${gr.finding === 1 ? "" : "s"}` : gr.paused.length ? "Paused" : "Not started"}
                {gr.sending && gr.finding ? ` · ${gr.finding} finding` : ""}
                {gr.paused.length && gr.working.length ? ` · ${gr.paused.length} paused` : ""}
              </p>
            );
          })() : null}
          {company?.summary ? <p className="mt-2.5 line-clamp-3 text-[12px] leading-relaxed text-gray-600 dark:text-muted-foreground">{company.summary}</p> : null}

          <ol className="mt-4 space-y-0.5 border-t border-gray-100 pt-3 dark:border-border">
            {FLOW.map((f, i) => {
              const st: Status = f.key === "segments" && reviewing ? "review" : statusOf(f.job);
              const on = view === f.key;
              // A step that hasn't played yet looks pending, so the rail fills in with the playback.
              const shown: Status = following && !played.includes(f.key) && f.key !== view && FLOW.findIndex((x) => x.key === f.key) > FLOW.findIndex((x) => x.key === view) ? "pending" : st;
              return (
                <li key={f.key}>
                  <button
                    type="button"
                    onClick={() => go(f.key)}
                    aria-current={on ? "step" : undefined}
                    className={cn("flex w-full items-center gap-2.5 rounded-xl px-2 py-2 text-left text-[13px] transition", on ? "bg-gray-100 font-semibold text-gray-950 dark:bg-muted dark:text-foreground" : "text-gray-700 hover:bg-gray-50 dark:text-muted-foreground dark:hover:bg-muted/40")}
                  >
                    <span key={shown} className="animate-in zoom-in-50 fade-in duration-300"><Dot status={shown} n={i + 1} /></span>
                    <span className="min-w-0 flex-1 truncate">{f.label}</span>
                    {counts[f.key] ? <span className="text-[11px] tabular-nums text-gray-400">{counts[f.key]}</span> : null}
                  </button>
                  {f.key === "segments" && campaigns.length && !reviewing ? (
                    <ul className="mb-1 ml-[18px] mt-0.5 space-y-0.5 border-l border-gray-100 pl-3 dark:border-border">
                      {campaigns.map((c) => (
                        <li key={c.id}>
                          <button
                            type="button"
                            onClick={() => { setSegment(c.id); go("segments"); }}
                            className={cn("flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-[12px]", view === "segments" && selectedCampaign?.id === c.id ? "bg-white font-medium text-gray-950 shadow-sm ring-1 ring-gray-200 dark:bg-card dark:text-foreground dark:ring-border" : "text-gray-600 hover:bg-gray-50 dark:text-muted-foreground")}
                          >
                            <span className="truncate">{c.name}</span>
                            <span className="shrink-0 tabular-nums text-gray-400">{c.stats?.sourced ?? 0}</span>
                          </button>
                        </li>
                      ))}
                      <li>
                        <Link href={workspacePath(workspaceId, "/autopilot/setup")} className="flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-[12px] font-medium text-gray-500 hover:bg-gray-50 hover:text-gray-900">
                          <Plus className="h-3 w-3" /> New segment
                        </Link>
                      </li>
                    </ul>
                  ) : null}
                </li>
              );
            })}
          </ol>
          {!following && !project ? (
            <button type="button" onClick={() => setPicked(null)} className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-xl bg-gray-950 px-3 py-2 text-[12px] font-medium text-white hover:bg-gray-800 dark:bg-foreground dark:text-background">
              <Play className="h-3 w-3" /> Follow the team
            </button>
          ) : null}
        </div>
      </aside>

      {/* Page */}
      <main className="min-w-0 space-y-5">
        {banner}
        <div key={view} className="animate-in fade-in slide-in-from-bottom-3 duration-500 fill-mode-both motion-reduce:animate-none">

        {view === "research" ? (
          <Research key={site} workspaceId={workspaceId} profile={company && logo !== company.logo_url ? { ...company, logo_url: logo } : company} status={ownCompany ? "done" : statusOf("learn")} onSaved={(p) => void mutateProfile(p, false)}
            readOnly={ownCompany && !companyJob}
            saveTo={ownCompany ? (companyJob ? async (form) => { await outbound.saveAutostartCompany(workspaceId, companyJob.id, form); await onChanged(); } : undefined) : undefined}
            animate={playing("research")} onPlayed={() => markPlayed("research")} />
        ) : null}

        {view === "segments" ? (
          reviewing ? (
            <>
              <PageHead title="Choose who to reach" agent="atlas" hint="Atlas suggested these. Pick, edit or ask for changes, then start." />
              <SegmentReview workspaceId={workspaceId} job={job} onChanged={onChanged} />
            </>
          ) : (
            <>
              <PageHead
                title="Choose who to reach"
                agent="atlas"
                hint={campaigns.length
                  ? project
                    ? `${campaigns.length} segment${campaigns.length === 1 ? "" : "s"}, ${groupRun(campaigns).working.length} running. Each gets its own emails.`
                    : `${campaigns.length} segment${campaigns.length === 1 ? "" : "s"} running. Each gets its own emails.`
                  : "Atlas scores the buyers most likely to want what you sell."}
                action={
                  <Link href={workspacePath(workspaceId, "/autopilot/setup")} className="inline-flex h-8 items-center gap-1.5 rounded-full border border-gray-200 bg-white px-3 text-xs font-medium text-gray-700 hover:bg-gray-50 dark:border-border dark:bg-card dark:text-foreground">
                    <Plus className="h-3.5 w-3.5" /> New segment
                  </Link>
                }
              />
              {selectedCampaign ? (
                <>
                  {campaigns.length > 1 && campaigns.length <= 6 ? (
                    <div className="mb-3 flex flex-wrap gap-1.5">
                      {campaigns.map((c) => (
                        <button key={c.id} type="button" onClick={() => setSegment(c.id)}
                          className={cn("rounded-full border px-3 py-1 text-[12px] font-medium", c.id === selectedCampaign.id ? "border-gray-950 bg-gray-950 text-white dark:border-foreground dark:bg-foreground dark:text-background" : "border-gray-200 bg-white text-gray-700 hover:border-gray-300 dark:border-border dark:bg-card dark:text-foreground")}>
                          {c.name}
                        </button>
                      ))}
                    </div>
                  ) : null}
                  <SegmentPage key={selectedCampaign.id} workspaceId={workspaceId} campaign={selectedCampaign} animate={playing("segments")}
                    live={project} onChanged={() => { void mutateList(); void onChanged(); }} />
                </>
              ) : !project && (statusOf("segments") === "running" || statusOf("learn") !== "done") ? (
                <Working agent="atlas" text="Scoring possible buyers against what you sell, and leaving out the segments you already run." />
              ) : (
                <Empty icon={<Target className="h-5 w-5" />} title="No segments yet" text="Approve Atlas's suggestions, or start one yourself." />
              )}
            </>
          )
        ) : null}

        {view === "companies" ? (
          <>
            <PageHead title="Find companies" agent="scout" hint={rows.length ? `${companyCount} companies that match your segments.` : "Scout searches for companies that match each segment."}
              action={rows.length ? (
                <div className="flex flex-wrap gap-2">
                  <FindMore workspaceId={workspaceId} campaigns={campaigns} rows={campaigns.reduce((n, c) => n + (c.stats?.sourced ?? 0), 0)} onSaved={() => void mutateList()} />
                  <Button size="sm" variant="outline" className="gap-1.5" onClick={() => go("people")}>See decision makers <ArrowRight className="h-3.5 w-3.5" /></Button>
                </div>
              ) : null} />
            {rows.length ? (
              <Companies rows={rows} animate={playing("companies")} onPeople={(c) => { setPeopleQuery(c); go("people"); }} />
            ) : statusOf("prospects") === "running" ? (
              <Working agent="scout" text="Searching for companies that match, then the right person at each." />
            ) : (
              <Empty icon={<Building2 className="h-5 w-5" />} title="No companies yet" text={reviewing ? "Approve your segments and Scout starts searching." : "Scout starts once your segments are set."} />
            )}
          </>
        ) : null}

        {view === "people" ? (
          <>
            <PageHead title="Find decision makers" agent="scout" hint={rows.length ? `${rows.length} people with verified emails. Click a name for everything Scout found.` : "The person to email at each company, with a verified email."}
              action={rows.length ? <FindMore workspaceId={workspaceId} campaigns={campaigns} rows={campaigns.reduce((n, c) => n + (c.stats?.sourced ?? 0), 0)} onSaved={() => void mutateList()} /> : null} />
            {rows.length ? (
              <People workspaceId={workspaceId} rows={rows} filter={peopleQuery} onFilter={setPeopleQuery} animate={playing("people")} />
            ) : statusOf("prospects") === "running" ? (
              <Working agent="scout" text="Finding the right person at each company and checking their email." />
            ) : (
              <Empty icon={<Users className="h-5 w-5" />} title="No one yet" text="People show up here as Scout finds them." />
            )}
          </>
        ) : null}

        {view === "emails" ? (
          <>
            <PageHead title="Write emails" agent="quill"
              hint={project
                ? drafts.length ? `${drafts.length} people. Change any email that hasn't gone out yet; sent ones are locked.` : "Every person's emails show here once Quill writes them."
                : drafts.length ? `${drafts.length} people have their own emails ready. Click any email to change it.` : "Quill reads each company's site and writes every person their own emails."}
              action={campaigns[0] ? (
                <Link href={workspacePath(workspaceId, `/sequences/${campaigns[0].id}`)} className="inline-flex h-8 items-center gap-1.5 rounded-full border border-gray-200 bg-white px-3 text-xs font-medium text-gray-700 hover:bg-gray-50 dark:border-border dark:bg-card dark:text-foreground">
                  Sequence steps <ExternalLink className="h-3 w-3" />
                </Link>
              ) : null} />
            {drafts.length ? (
              <Emails workspaceId={workspaceId} drafts={drafts} onSaved={() => void mutateDrafts()} fromEmail={sender?.email_address}
                animate={playing("emails")} onPlayed={() => markPlayed("emails")} live={project} />
            ) : statusOf("emails") === "running" ? (
              <Working agent="quill" text="Reading each company's website and writing a first line only they would get." />
            ) : statusOf("emails") === "done" ? (
              <Empty icon={<Mail className="h-5 w-5" />} title="All emails are in the sequence" text="They're scheduled to send. Open a segment's sequence to see and change them."
                action={campaigns[0] ? <Link href={workspacePath(workspaceId, `/sequences/${campaigns[0].id}`)} className="text-[13px] font-medium text-primary hover:underline">Open sequence</Link> : null} />
            ) : (
              <Empty icon={<Mail className="h-5 w-5" />} title="No emails yet" text="Quill writes once Scout has found people." />
            )}
          </>
        ) : null}

        {view === "send" ? (
          <>
            <PageHead title="Send and book meetings" agent="relay" hint="Where your emails go out from, how replies are handled and where meetings get booked. Change any of it here." />
            {statusOf("send") === "done" ? (
              <div className={cn(card, "mb-4 flex flex-wrap items-center justify-between gap-4 p-5")}>
                <div className="flex items-center gap-3">
                  <span className="flex h-10 w-10 items-center justify-center rounded-full bg-emerald-50 text-emerald-600"><Send className="h-4 w-4" /></span>
                  <div>
                    <p className="text-sm font-semibold text-gray-950 dark:text-foreground">Your team is live</p>
                    <p className="text-[13px] text-muted-foreground">{byKey.get("send")?.detail || "Sending on schedule."}</p>
                  </div>
                </div>
                <div className="flex gap-2">
                  <Link href={workspacePath(workspaceId, "/live")} className="inline-flex h-9 items-center gap-1.5 rounded-full border border-gray-200 px-3.5 text-xs font-medium hover:bg-gray-50 dark:border-border">Watch live</Link>
                  <Link href={workspacePath(workspaceId, "/replies")} className="inline-flex h-9 items-center gap-1.5 rounded-full bg-gray-950 px-3.5 text-xs font-medium text-white hover:bg-gray-800 dark:bg-foreground dark:text-background">Replies <ArrowRight className="h-3.5 w-3.5" /></Link>
                </div>
              </div>
            ) : null}

            <SendSettings
              workspaceId={workspaceId}
              profile={profile}
              mailboxes={mailboxes}
              campaigns={campaigns}
              connect={connect}
              onSaved={(p) => void mutateProfile(p, false)}
            />
          </>
        ) : null}
        </div>

        {/* Next step */}
        {!reviewing ? (() => {
          const i = FLOW.findIndex((f) => f.key === view);
          const next = FLOW[i + 1];
          return next ? (
            <div className="flex justify-end">
              <button type="button" onClick={() => go(next.key)} className="inline-flex items-center gap-1.5 text-[13px] font-medium text-gray-500 hover:text-gray-950 dark:hover:text-foreground">
                Next: {next.label} <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : null;
        })() : null}
      </main>
    </div>
  );
}
