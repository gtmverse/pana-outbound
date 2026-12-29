/**
 * The automatic flow: website in → agent running.
 * AutostartHero (input) → AgentProgress (live pipeline) → AgentDashboard.
 */
import { useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import useSWR from "swr";
import toast from "react-hot-toast";
import {
  ArrowRight,
  Check,
  CircleAlert,
  CreditCard,
  Loader2,
  Mail,
  Pause,
  Pencil,
  Play,
  RotateCw,
  Send,
  Sparkles,
  X,
  Hand,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Panel, StatTile } from "@/components/outbound/outbound-ui";
import { AGENTS, AgentAvatar, stepAgent } from "@/components/outbound/agents";
import { AutostartHero, normalizeUrl } from "@/components/outbound/autostart-hero";
import { AutopilotFlow } from "@/components/outbound/autopilot-flow";
import apiClient from "@/lib/apiClient";
import { BRAND_NAME } from "@/lib/brand";
import { startMailboxOAuthConnect } from "@/lib/mailboxConnect";
import { clearMailboxOAuthSession } from "@/lib/mailboxOAuth";
import { cn } from "@/lib/utils";
import { workspacePath } from "@/lib/workspacePath";
import { useAccess } from "@/lib/permissions";
import {
  ACTION_LABEL,
  AUTOSTART_STEPS,
  INTENT_LABEL,
  PERFORMANCE_LABEL,
  errorMessage,
  formatCredits,
  outbound,
  type AutostartJob,
  type AutostartStep,
  type CampaignLead,
  type HotLead,
  type Overview,
  type OverviewSegment,
  type ReplyAction,
  type ReplyIntent,
  type ReplyMode,
  type SegmentPerformance,
} from "@/lib/outbound";

/* ------------------------------------------------------------------ */
/* Badges                                                              */
/* ------------------------------------------------------------------ */

const INTENT_TONE: Partial<Record<ReplyIntent, string>> = {
  interested: "bg-emerald-50 text-emerald-700",
  meeting: "bg-violet-50 text-violet-700",
  question: "bg-sky-50 text-sky-700",
  referral: "bg-indigo-50 text-indigo-700",
  objection: "bg-amber-50 text-amber-800",
  not_interested: "bg-gray-100 text-gray-600",
  unsubscribe: "bg-red-50 text-red-700",
  out_of_office: "bg-gray-100 text-gray-600",
  auto_reply: "bg-gray-100 text-gray-500",
};

export function IntentBadge({ intent }: { intent: ReplyIntent | "" | null | undefined }) {
  if (!intent) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-500">
        <Loader2 className="h-3 w-3 animate-spin" /> Reading
      </span>
    );
  }
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium",
        INTENT_TONE[intent] ?? "bg-gray-100 text-gray-700",
      )}
    >
      {INTENT_LABEL[intent] ?? intent}
    </span>
  );
}

const ACTION_TONE: Partial<Record<ReplyAction, string>> = {
  auto_replied: "bg-emerald-50 text-emerald-700",
  sent: "bg-emerald-50 text-emerald-700",
  draft_ready: "bg-amber-50 text-amber-800",
  failed: "bg-red-50 text-red-700",
};

export function ActionBadge({ action }: { action: ReplyAction }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium",
        ACTION_TONE[action] ?? "bg-gray-100 text-gray-600",
      )}
    >
      {action === "auto_replied" ? <Sparkles className="h-3 w-3" /> : null}
      {ACTION_LABEL[action] ?? action}
    </span>
  );
}

const PERF_TONE: Record<SegmentPerformance | "paused", string> = {
  scaling: "bg-emerald-50 text-emerald-700",
  working: "bg-sky-50 text-sky-700",
  learning: "bg-gray-100 text-gray-600",
  underperforming: "bg-amber-50 text-amber-800",
  paused: "bg-gray-100 text-gray-500",
};

export function PerformanceBadge({
  performance,
  status,
}: {
  performance?: SegmentPerformance | null;
  status?: string;
}) {
  const key = status === "paused" || status === "stopped" ? "paused" : performance || "learning";
  const label = key === "paused" ? "Paused" : PERFORMANCE_LABEL[key as SegmentPerformance];
  return (
    <span className={cn("inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium", PERF_TONE[key])}>
      {label}
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* 1. Hero: "Enter your website"                                       */
/* ------------------------------------------------------------------ */

export { AutostartHero };

/* ------------------------------------------------------------------ */
/* 2. Live pipeline                                                    */
/* ------------------------------------------------------------------ */

function mergedSteps(job: AutostartJob): AutostartStep[] {
  const byKey = new Map((job.steps || []).map((s) => [s.key, s]));
  return AUTOSTART_STEPS.map(
    (d) => byKey.get(d.key) ?? { key: d.key, label: d.label, status: "pending" as const },
  );
}

function StepIcon({ status }: { status: AutostartStep["status"] }) {
  if (status === "done")
    return (
      <span className="flex h-8 w-8 items-center justify-center rounded-full bg-emerald-500 text-white">
        <Check className="h-4 w-4" strokeWidth={3} />
      </span>
    );
  if (status === "running")
    return (
      <span className="relative flex h-8 w-8 items-center justify-center rounded-full bg-amber-400 text-white">
        <span className="absolute inset-0 animate-ping rounded-full bg-amber-300 opacity-60 motion-reduce:animate-none" />
        <Loader2 className="relative h-4 w-4 animate-spin" />
      </span>
    );
  if (status === "failed")
    return (
      <span className="flex h-8 w-8 items-center justify-center rounded-full bg-red-500 text-white">
        <X className="h-4 w-4" strokeWidth={3} />
      </span>
    );
  if (status === "review")
    return (
      <span className="relative flex h-8 w-8 items-center justify-center rounded-full bg-amber-100 text-amber-700 ring-2 ring-amber-300">
        <Hand className="h-4 w-4" />
      </span>
    );
  if (status === "blocked")
    return (
      <span className="flex h-8 w-8 items-center justify-center rounded-full bg-amber-100 text-amber-700">
        <CircleAlert className="h-4 w-4" />
      </span>
    );
  return <span className="flex h-8 w-8 items-center justify-center rounded-full border-2 border-gray-200 bg-white dark:bg-card" />;
}

/** The pill links under a finished step: open, edit or review what it made. */
function StepLinks({ links }: { links: { href: string; label: string; icon?: ReactNode }[] }) {
  if (!links.length) return null;
  return (
    <div className="mt-2 flex flex-wrap gap-1.5">
      {links.map((l) => (
        <Link
          key={l.href + l.label}
          href={l.href}
          className="inline-flex max-w-[260px] items-center gap-1 rounded-full border border-gray-200 bg-white px-2.5 py-1 text-[11px] font-medium text-gray-700 hover:border-gray-300 hover:bg-gray-50 dark:border-border dark:bg-card dark:text-foreground"
        >
          {l.icon ?? <Pencil className="h-3 w-3 shrink-0 text-gray-400" />}
          <span className="truncate">{l.label}</span>
        </Link>
      ))}
    </div>
  );
}

/** "What you sell", editable in place: Quill writes from it. */
function LearnEditor({ workspaceId, fallback }: { workspaceId: string; fallback?: string }) {
  const { data: profile, mutate } = useSWR(["outbound-company-profile", workspaceId], () => outbound.getCompanyProfile(workspaceId));
  const [editing, setEditing] = useState(false);
  const [summary, setSummary] = useState("");
  const [offering, setOffering] = useState("");
  const [saving, setSaving] = useState(false);
  const text = profile?.summary || fallback || "";

  const save = async () => {
    setSaving(true);
    try {
      const saved = await outbound.saveCompanyProfile(workspaceId, { summary: summary.trim(), offering: offering.trim() });
      await mutate(saved, false);
      setEditing(false);
      toast.success("Saved. New emails use this.");
    } catch (err) {
      toast.error(errorMessage(err, "Couldn't save."));
    } finally {
      setSaving(false);
    }
  };

  if (!editing) {
    return (
      <>
        {text ? <p className="mt-0.5 text-xs leading-relaxed text-gray-500">{text}</p> : null}
        <div className="mt-2 flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => {
              setSummary(profile?.summary || fallback || "");
              setOffering(profile?.offering || "");
              setEditing(true);
            }}
            className="inline-flex items-center gap-1 rounded-full border border-gray-200 bg-white px-2.5 py-1 text-[11px] font-medium text-gray-700 hover:border-gray-300 hover:bg-gray-50 dark:border-border dark:bg-card dark:text-foreground"
          >
            <Pencil className="h-3 w-3 text-gray-400" /> Edit what you sell
          </button>
          <Link
            href={workspacePath(workspaceId, "/settings/company-profile")}
            className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11px] font-medium text-gray-500 hover:text-gray-900 dark:hover:text-foreground"
          >
            Full profile <ArrowRight className="h-3 w-3" />
          </Link>
        </div>
      </>
    );
  }
  return (
    <div className="mt-2 space-y-2.5 rounded-xl border border-gray-200 bg-gray-50/60 p-3 dark:border-border dark:bg-background/40">
      <div>
        <Label htmlFor="learn-summary" className="text-[11px] text-gray-600">What your company does</Label>
        <Textarea id="learn-summary" value={summary} onChange={(e) => setSummary(e.target.value)} rows={3} className="mt-1 bg-white text-[13px] dark:bg-card" />
      </div>
      <div>
        <Label htmlFor="learn-offering" className="text-[11px] text-gray-600">What you offer buyers</Label>
        <Textarea id="learn-offering" value={offering} onChange={(e) => setOffering(e.target.value)} rows={2} className="mt-1 bg-white text-[13px] dark:bg-card" />
      </div>
      <div className="flex justify-end gap-2">
        <Button size="sm" variant="outline" disabled={saving} onClick={() => setEditing(false)}>Cancel</Button>
        <Button size="sm" disabled={saving || !summary.trim()} onClick={() => void save()}>
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} Save
        </Button>
      </div>
    </div>
  );
}

export function AgentTimeline({ job, workspaceId }: { job: AutostartJob; workspaceId?: string }) {
  const steps = mergedSteps(job);
  const ids = job.campaign_ids || [];
  const { data: list } = useSWR(workspaceId && ids.length ? ["outbound-campaigns", workspaceId] : null, () =>
    outbound.listCampaigns(workspaceId as string),
  );
  const all = Array.isArray(list) ? list : list?.results ?? [];
  const mine = ids.map((id) => all.find((c) => c.id === id)).filter((c): c is NonNullable<typeof c> => !!c);
  const ws = workspaceId ?? "";
  const linksFor = (step: AutostartStep): { href: string; label: string; icon?: ReactNode }[] => {
    if (!workspaceId || step.status === "pending" || step.status === "running" || step.status === "review") return [];
    if (step.key === "segments")
      return [
        ...mine.map((c) => ({ href: workspacePath(ws, `/autopilot/${c.id}`), label: c.name })),
        ...(mine.length ? [{ href: workspacePath(ws, "/settings/icp"), label: "Edit targeting", icon: <Pencil className="h-3 w-3 text-gray-400" /> }] : []),
      ];
    if (step.key === "prospects")
      return mine.map((c) => ({
        href: workspacePath(ws, `/autopilot/${c.id}?tab=prospects`),
        label: `${c.stats?.sourced ?? 0} · ${c.name}`,
        icon: <AgentAvatar id="scout" size="xs" />,
      }));
    if (step.key === "emails")
      return mine.map((c) => ({
        href: workspacePath(ws, `/sequences/${c.id}`),
        label: `Edit emails · ${c.name}`,
        icon: <AgentAvatar id="quill" size="xs" />,
      }));
    if (step.key === "send" && step.status === "done")
      return [{ href: workspacePath(ws, "/settings/integrations"), label: "Mailboxes and sending limits" }];
    return [];
  };
  return (
    <ol className="relative">
      {steps.map((step, i) => (
        <li key={step.key} className="relative flex gap-4 pb-6 last:pb-0">
          {i < steps.length - 1 ? (
            <span
              className={cn(
                "absolute left-4 top-8 h-[calc(100%-2rem)] w-px -translate-x-1/2",
                step.status === "done" ? "bg-emerald-300" : "bg-gray-200",
              )}
            />
          ) : null}
          <span className="relative z-[1] shrink-0">
            <StepIcon status={step.status} />
          </span>
          <div className="min-w-0 flex-1 pt-1">
            <p
              className={cn(
                "text-sm font-medium",
                step.status === "pending" ? "text-gray-400" : "text-gray-900 dark:text-foreground",
              )}
            >
              {step.label || AUTOSTART_STEPS[i]?.label}
            </p>
            <p className={cn("mt-0.5 flex items-center gap-1.5 text-[11px]", step.status === "pending" && "opacity-50")}>
              <AgentAvatar id={stepAgent(step.key)} size="xs" working={step.status === "running"} />
              <span className={cn("font-semibold", AGENTS[stepAgent(step.key)].text)}>{AGENTS[stepAgent(step.key)].name}</span>
              <span className="text-gray-400">
                {step.status === "running" ? "is on it" : step.status === "done" ? "done" : step.status === "review" ? "is waiting for you" : AGENTS[stepAgent(step.key)].role}
              </span>
            </p>
            {step.key === "learn" && step.status === "done" && workspaceId ? (
              <LearnEditor workspaceId={workspaceId} fallback={step.detail} />
            ) : (
              <>
                {step.detail ? <p className="mt-0.5 text-xs leading-relaxed text-gray-500">{step.detail}</p> : null}
                <StepLinks links={linksFor(step)} />
              </>
            )}
          </div>
        </li>
      ))}
    </ol>
  );
}

export function ConnectMailboxCard({ workspaceId }: { workspaceId: string }) {
  const [busy, setBusy] = useState<string | null>(null);
  const canConnect = useAccess().can("mailboxes", "edit");
  const connect = async (provider: "gmail" | "outlook") => {
    setBusy(provider);
    try {
      await startMailboxOAuthConnect(workspaceId, provider, "/home");
    } catch (err) {
      clearMailboxOAuthSession();
      toast.error(errorMessage(err, "Could not start the mailbox connection."));
      setBusy(null);
    }
  };
  return (
    <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-5 dark:border-amber-900/50 dark:bg-amber-950/20">
      <div className="flex items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-400 text-white">
          <Mail className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-[15px] font-semibold text-gray-900 dark:text-foreground">
            Your agent is ready — connect a mailbox to start sending
          </h2>
          <p className="mt-1 text-sm text-gray-600">
            Emails go out from your own address, a few at a time, within safe daily limits. Replies land
            back here and the agent answers them.
          </p>
          {!canConnect ? (
            <p className="mt-3 text-sm font-medium text-amber-900 dark:text-amber-200">Ask a workspace admin to connect a mailbox.</p>
          ) : (
          <div className="mt-4 flex flex-wrap gap-2">
            {/* White button, Google-colour gradient border. */}
            <span className="inline-flex rounded-[10px] bg-[linear-gradient(90deg,#ea4335,#fbbc04,#34a853,#4285f4)] p-[1.5px] shadow-sm">
              <Button onClick={() => connect("gmail")} disabled={!!busy}
                className="h-[37px] rounded-[8.5px] bg-white px-4 text-gray-900 hover:bg-gray-50 dark:bg-card dark:text-foreground dark:hover:bg-muted">
                {busy === "gmail" ? <Loader2 className="h-4 w-4 animate-spin" /> : <img src="/images/gmail.svg" alt="" className="h-4 w-[18px]" />}
                Connect Gmail
              </Button>
            </span>
            <Button variant="outline" onClick={() => connect("outlook")} disabled={!!busy}>
              {busy === "outlook" ? <Loader2 className="h-4 w-4 animate-spin" /> : <img src="/images/outlook-mail.svg" alt="" className="h-4 w-4" />}
              Connect Outlook
            </Button>
            <Button asChild variant="ghost">
              <Link href={workspacePath(workspaceId, "/settings/integrations")}>Other (SMTP)</Link>
            </Button>
          </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function AddCreditsCard({ workspaceId }: { workspaceId: string }) {
  const canBuy = useAccess().can("billing", "edit");
  return (
    <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-5 dark:border-amber-900/50 dark:bg-amber-950/20">
      <div className="flex items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-400 text-white">
          <CreditCard className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-[15px] font-semibold text-gray-900 dark:text-foreground">Add credits to keep the agent running</h2>
          <p className="mt-1 text-sm text-gray-600">
            The agent pauses when credits run out and picks up again as soon as you top up.
          </p>
          {canBuy ? (
            <Button asChild className="mt-4">
              <Link href={workspacePath(workspaceId, "/settings/plans")}>Add credits</Link>
            </Button>
          ) : (
            <p className="mt-3 text-sm font-medium text-amber-900 dark:text-amber-200">Ask a workspace admin to add credits.</p>
          )}
        </div>
      </div>
    </div>
  );
}

/** Drafted emails from the first campaigns, so the user sees the work before connecting. */
function DraftPreview({ workspaceId, campaignIds }: { workspaceId: string; campaignIds: string[] }) {
  const first = campaignIds[0];
  const { data: campaign } = useSWR(
    first ? ["outbound-campaign", workspaceId, first] : null,
    () => outbound.getCampaign(workspaceId, first),
    { shouldRetryOnError: false },
  );
  const { data: leads } = useSWR(
    first ? ["outbound-campaign-leads-preview", workspaceId, first] : null,
    () => outbound.listCampaignLeads(workspaceId, first, {}),
    { shouldRetryOnError: false },
  );
  const sequenceId = campaign?.email_sequence;
  const { data: sequence } = useSWR(
    sequenceId ? ["email-sequence", workspaceId, sequenceId] : null,
    () => apiClient.getEmailSequence(workspaceId, sequenceId),
    { shouldRetryOnError: false },
  );
  const step1 = useMemo(() => {
    const steps = (sequence?.steps ?? []) as { step_order?: number; subject?: string; body_html?: string }[];
    return [...steps].sort((a, b) => (a.step_order ?? 0) - (b.step_order ?? 0))[0];
  }, [sequence]);

  const drafted = (leads?.results ?? []).filter((l: CampaignLead) => l.personalization?.opener).slice(0, 3);
  if (!first || drafted.length === 0) return null;

  const bodyText = (html?: string) =>
    (html || "")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/p>/gi, "\n\n")
      .replace(/<[^>]+>/g, "")
      .replace(/&nbsp;/g, " ")
      .trim();

  const fill = (text: string, lead: CampaignLead) =>
    text
      .replace(/\{personalized_line\}/g, lead.personalization?.opener || "")
      .replace(/\{lead_first_name\}/g, lead.name.split(" ")[0] || "there")
      .replace(/\{lead_company\}/g, lead.company || "your team")
      .replace(/\{sender_name\}/g, "")
      .replace(/\{[a-z_]+\}/g, "")
      .trim();

  return (
    <Panel title="Emails your agent wrote" description="A sample of the personal emails waiting to go out.">
      <div className="space-y-3">
        {drafted.map((lead) => (
          <article key={lead.id} className="rounded-xl border border-gray-200 p-4 dark:border-border">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="text-sm font-medium text-gray-900 dark:text-foreground">
                {lead.name}
                <span className="font-normal text-gray-500"> · {[lead.title, lead.company].filter(Boolean).join(" at ")}</span>
              </p>
            </div>
            {step1?.subject ? (
              <p className="mt-2 text-sm font-medium text-gray-800 dark:text-foreground">{fill(step1.subject, lead)}</p>
            ) : null}
            <p className="mt-1 whitespace-pre-line text-sm leading-relaxed text-gray-600">
              {step1?.body_html ? fill(bodyText(step1.body_html), lead) : lead.personalization?.opener}
            </p>
          </article>
        ))}
      </div>
    </Panel>
  );
}

/** A setup run that failed while other segments keep running: a notice, not a full page. */
export function FailedRunNotice({ workspaceId, job, onRetry, onEdit }: { workspaceId: string; job: AutostartJob; onRetry: () => unknown; onEdit?: () => void }) {
  const [retrying, setRetrying] = useState(false);
  const retry = async () => {
    setRetrying(true);
    try {
      await outbound.startAutostart(workspaceId, { restart: true });
      onRetry();
    } catch (err) {
      toast.error(errorMessage(err, "Could not restart the agent."));
    } finally {
      setRetrying(false);
    }
  };
  return (
    <div className="mx-auto w-full max-w-6xl px-4 pt-6 sm:px-8">
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-[13px] text-red-800 dark:border-red-900/50 dark:bg-red-950/20 dark:text-red-200">
      <p className="min-w-0">
        <span className="font-semibold">Your newest setup didn&apos;t finish{job.website_url ? ` (${job.website_url})` : ""}.</span>{" "}
        {job.error || "Something went wrong."} Your other segments keep running.
      </p>
      <div className="flex shrink-0 gap-2">
        {onEdit ? (
          <Button size="sm" variant="outline" onClick={onEdit} disabled={retrying} className="bg-white dark:bg-card">
            <Pencil className="h-4 w-4" /> {job.website_url ? "Change website" : "Edit"}
          </Button>
        ) : null}
        <Button size="sm" variant="outline" onClick={retry} disabled={retrying} className="bg-white dark:bg-card">
          {retrying ? <Loader2 className="h-4 w-4 animate-spin" /> : <RotateCw className="h-4 w-4" />} Retry
        </Button>
      </div>
    </div>
    </div>
  );
}

export function AgentProgress({
  workspaceId,
  job,
  onRetry,
  onEdit,
}: {
  workspaceId: string;
  job: AutostartJob;
  onRetry: () => unknown;
  /** Re-open the website/description form to start over with new input. */
  onEdit?: () => void;
}) {
  const [retrying, setRetrying] = useState(false);
  const title =
    job.blocker === "review"
      ? "Check who your team will reach"
      : job.status === "failed"
      ? "The agent hit a problem"
      : job.status === "waiting"
        ? "Almost there"
        : job.status === "done"
          ? "Your agent is running"
          : "Your agent is getting to work";

  const retry = async () => {
    setRetrying(true);
    try {
      await outbound.startAutostart(workspaceId, { restart: true });
      onRetry();
    } catch (err) {
      toast.error(errorMessage(err, "Could not restart the agent."));
    } finally {
      setRetrying(false);
    }
  };

  const failed = job.status === "failed" ? (
    <div className="flex items-start justify-between gap-3 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
      <div className="min-w-0">
        <p className="font-semibold">{title}</p>
        <p className="mt-0.5">{job.error || "Something went wrong."}</p>
        {job.website_url || job.description ? (
          <p className="mt-1 truncate text-xs text-red-700/80">
            {job.website_url ? `Website: ${job.website_url}` : `Description: ${job.description}`}
          </p>
        ) : null}
      </div>
      <div className="flex shrink-0 gap-2">
        {onEdit ? (
          <Button size="sm" variant="outline" onClick={onEdit} disabled={retrying}>
            <Pencil className="h-4 w-4" />
            {job.website_url ? "Change website" : "Edit"}
          </Button>
        ) : null}
        <Button size="sm" variant="outline" onClick={retry} disabled={retrying}>
          {retrying ? <Loader2 className="h-4 w-4 animate-spin" /> : <RotateCw className="h-4 w-4" />}
          Retry
        </Button>
      </div>
    </div>
  ) : null;

  const working = job.status === "running" ? (
    <div className="flex items-center gap-2.5 rounded-2xl border border-amber-200/70 bg-amber-50/60 px-4 py-2.5 text-[13px] text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/20 dark:text-amber-200">
      <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
      <span><span className="font-semibold">{title}.</span> Open any step to see what&apos;s done so far. You can leave this page: the team keeps going.</span>
    </div>
  ) : null;

  return (
    <AutopilotFlow
      workspaceId={workspaceId}
      job={job}
      onChanged={onRetry}
      connect={<ConnectMailboxCard workspaceId={workspaceId} />}
      banner={
        failed || working || job.blocker === "mailbox" || job.blocker === "credits" ? (
          <>
            {failed}
            {working}
            {job.blocker === "mailbox" ? <ConnectMailboxCard workspaceId={workspaceId} /> : null}
            {job.blocker === "credits" ? <AddCreditsCard workspaceId={workspaceId} /> : null}
          </>
        ) : null
      }
    />
  );
}

/* ------------------------------------------------------------------ */
/* 3. Dashboard                                                        */
/* ------------------------------------------------------------------ */

export function money(v: number | string | null | undefined): string {
  if (v === null || v === undefined || v === "") return "—";
  const n = Number(v);
  return Number.isFinite(n) ? `${formatCredits(n)} cr` : "—";
}

export function percent(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(Number(v))) return "—";
  const n = Number(v);
  // Accept 0–1 or 0–100.
  return `${(n <= 1 ? n * 100 : n).toFixed(1)}%`;
}

export function timeAgo(iso: string | null | undefined): string {
  if (!iso) return "";
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

function SegmentsTable({
  workspaceId,
  segments,
  onChanged,
}: {
  workspaceId: string;
  segments: OverviewSegment[];
  onChanged: () => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const toggle = async (seg: OverviewSegment) => {
    setBusy(seg.campaign_id);
    try {
      if (seg.status === "paused") await outbound.resumeCampaign(workspaceId, seg.campaign_id);
      else await outbound.pauseCampaign(workspaceId, seg.campaign_id);
      onChanged();
    } catch (err) {
      toast.error(errorMessage(err, "Could not update the segment."));
    } finally {
      setBusy(null);
    }
  };

  if (segments.length === 0) {
    return <p className="text-sm text-gray-500">No segments yet. The agent creates them from your website.</p>;
  }
  return (
    <div className="-mx-5 overflow-x-auto">
      <table className="w-full min-w-[720px] text-sm">
        <thead>
          <tr className="border-b border-gray-100 text-left text-xs text-gray-500 dark:border-border">
            <th className="px-5 py-2 font-medium">Segment</th>
            <th className="px-3 py-2 font-medium">Fit</th>
            <th className="px-3 py-2 font-medium">Status</th>
            <th className="px-3 py-2 text-right font-medium">Sent</th>
            <th className="px-3 py-2 text-right font-medium">Replies</th>
            <th className="px-3 py-2 text-right font-medium">Hot leads</th>
            <th className="px-3 py-2 text-right font-medium">Reply rate</th>
            <th className="px-5 py-2" />
          </tr>
        </thead>
        <tbody>
          {segments.map((seg) => (
            <tr key={seg.campaign_id} className="border-b border-gray-50 last:border-0 dark:border-border/60">
              <td className="px-5 py-3">
                <Link
                  href={workspacePath(workspaceId, `/autopilot/${seg.campaign_id}`)}
                  className="font-medium text-gray-900 hover:underline dark:text-foreground"
                >
                  {seg.name}
                </Link>
                {seg.pause_reason && seg.status === "paused" ? (
                  <p className="mt-0.5 max-w-xs truncate text-xs text-gray-500" title={seg.pause_reason}>
                    {seg.pause_reason}
                  </p>
                ) : seg.description ? (
                  <p className="mt-0.5 max-w-xs truncate text-xs text-gray-500" title={seg.description}>
                    {seg.description}
                  </p>
                ) : null}
              </td>
              <td className="px-3 py-3 tabular-nums">
                {seg.fit_score !== null && seg.fit_score !== undefined ? (
                  <div className="flex items-center gap-2">
                    <div className="h-1.5 w-12 rounded-full bg-gray-100">
                      <div className="h-1.5 rounded-full bg-amber-400" style={{ width: `${seg.fit_score}%` }} />
                    </div>
                    <span className="text-xs font-medium">{seg.fit_score}%</span>
                  </div>
                ) : (
                  "—"
                )}
              </td>
              <td className="px-3 py-3">
                <PerformanceBadge performance={seg.performance} status={seg.status} />
              </td>
              <td className="px-3 py-3 text-right tabular-nums">{seg.sent ?? 0}</td>
              <td className="px-3 py-3 text-right tabular-nums">{seg.replies ?? 0}</td>
              <td className="px-3 py-3 text-right tabular-nums">{seg.hot_leads ?? 0}</td>
              <td className="px-3 py-3 text-right tabular-nums">{percent(seg.reply_rate)}</td>
              <td className="px-5 py-3 text-right">
                {seg.status === "active" || seg.status === "paused" ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => toggle(seg)}
                    disabled={busy === seg.campaign_id}
                    aria-label={seg.status === "paused" ? `Resume ${seg.name}` : `Pause ${seg.name}`}
                  >
                    {busy === seg.campaign_id ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : seg.status === "paused" ? (
                      <Play className="h-4 w-4" />
                    ) : (
                      <Pause className="h-4 w-4" />
                    )}
                  </Button>
                ) : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** One reply with the agent's decision and inline Send / Edit / Dismiss. */
export function ReplyDecision({
  workspaceId,
  id,
  name,
  subtitle,
  intent,
  summary,
  action,
  draft,
  sentBody,
  receivedAt,
  error,
  onChanged,
  compact,
  extra,
  meetingAt,
  meetingLink,
}: {
  workspaceId: string;
  id: string;
  name: string;
  subtitle?: string;
  intent: ReplyIntent | "";
  summary: string;
  action: ReplyAction;
  draft?: string;
  sentBody?: string;
  receivedAt?: string | null;
  error?: string;
  onChanged: () => void;
  compact?: boolean;
  extra?: ReactNode;
  meetingAt?: string | null;
  meetingLink?: string;
}) {
  const [editing, setEditing] = useState(false);
  const [body, setBody] = useState(draft || "");
  const [busy, setBusy] = useState<"send" | "dismiss" | "retriage" | null>(null);
  const canReply = useAccess().can("replies", "edit");
  useEffect(() => setBody(draft || ""), [draft]);

  const run = async (kind: "send" | "dismiss" | "retriage") => {
    setBusy(kind);
    try {
      if (kind === "send") await outbound.sendReply(workspaceId, id, body !== draft ? body : undefined);
      if (kind === "dismiss") await outbound.dismissReply(workspaceId, id);
      if (kind === "retriage") await outbound.retriageReply(workspaceId, id);
      if (kind === "send") toast.success("Reply sent");
      setEditing(false);
      onChanged();
    } catch (err) {
      toast.error(errorMessage(err, "That didn't work. Try again."));
    } finally {
      setBusy(null);
    }
  };

  return (
    <li className="py-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-medium text-gray-900 dark:text-foreground">
            {name}
            {subtitle ? <span className="font-normal text-gray-500"> · {subtitle}</span> : null}
          </p>
          {summary ? <p className="mt-0.5 text-sm text-gray-600">{summary}</p> : null}
          {meetingAt ? (
            <p className="mt-1 text-xs text-gray-600 dark:text-muted-foreground">
              Meeting time checked on your calendar:{" "}
              <span className="font-medium text-gray-900 dark:text-foreground">
                {new Date(meetingAt).toLocaleString([], { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}
              </span>
              {meetingLink ? (
                <>
                  {" · "}
                  <a href={meetingLink} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">
                    invite sent
                  </a>
                </>
              ) : (
                " · Echo books it when this reply is sent"
              )}
            </p>
          ) : null}
          {error && action === "failed" ? <p className="mt-0.5 text-xs text-red-600">{error}</p> : null}
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <IntentBadge intent={intent} />
          <ActionBadge action={action} />
          {receivedAt ? <span className="text-xs text-gray-400">{timeAgo(receivedAt)}</span> : null}
        </div>
      </div>
      {extra}

      {action === "draft_ready" && draft !== undefined ? (
        <div className="mt-2 rounded-xl border border-amber-200 bg-amber-50/50 p-3 dark:border-amber-900/50 dark:bg-amber-950/10">
          <p className="mb-1 text-[11px] font-medium uppercase tracking-wide text-amber-800">AI draft</p>
          {editing ? (
            <Textarea rows={compact ? 4 : 6} value={body} onChange={(e) => setBody(e.target.value)} />
          ) : (
            <p className="whitespace-pre-line text-sm leading-relaxed text-gray-700 dark:text-foreground">{body}</p>
          )}
          {canReply ? (
          <div className="mt-2 flex flex-wrap gap-2">
            <Button size="sm" onClick={() => run("send")} disabled={!!busy || !body.trim()}>
              {busy === "send" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              Send
            </Button>
            <Button size="sm" variant="outline" onClick={() => setEditing((v) => !v)} disabled={!!busy}>
              {editing ? "Done editing" : "Edit"}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => run("dismiss")} disabled={!!busy}>
              Dismiss
            </Button>
          </div>
          ) : (
            <p className="mt-2 text-xs text-amber-800/80">Waiting for a member or admin to approve.</p>
          )}
        </div>
      ) : null}

      {(action === "auto_replied" || action === "sent") && sentBody && !compact ? (
        <div className="mt-2 rounded-xl bg-gray-50 p-3 dark:bg-muted/40">
          <p className="mb-1 text-[11px] font-medium uppercase tracking-wide text-gray-500">Sent reply</p>
          <p className="whitespace-pre-line text-sm leading-relaxed text-gray-700 dark:text-foreground">{sentBody}</p>
        </div>
      ) : null}

      {canReply && (action === "failed" || (!compact && action === "none")) ? (
        <Button size="sm" variant="ghost" className="mt-1" onClick={() => run("retriage")} disabled={!!busy}>
          {busy === "retriage" ? <Loader2 className="h-4 w-4 animate-spin" /> : <RotateCw className="h-4 w-4" />}
          Re-run
        </Button>
      ) : null}
    </li>
  );
}

export function HotLeadsList({
  workspaceId,
  leads,
  onChanged,
}: {
  workspaceId: string;
  leads: HotLead[];
  onChanged: () => void;
}) {
  // Drafts live on the replies endpoint; fetch them only for rows that need one.
  const needDrafts = leads.some((l) => l.action === "draft_ready");
  const { data: drafts } = useSWR(
    needDrafts ? ["outbound-replies", workspaceId, "draft_ready"] : null,
    () => outbound.listReplies(workspaceId, { action: "draft_ready" }),
    { shouldRetryOnError: false },
  );
  const draftById = new Map((drafts ?? []).map((r) => [r.id, r.draft]));

  if (leads.length === 0) {
    return (
      <p className="text-sm text-gray-500">
        No hot leads yet. Interested replies show up here, and the agent answers them for you.
      </p>
    );
  }
  return (
    <ul className="-my-3 divide-y divide-gray-100 dark:divide-border">
      {leads.map((l) => (
        <ReplyDecision
          key={l.triage_id}
          compact
          workspaceId={workspaceId}
          id={l.triage_id}
          name={l.name || l.email}
          subtitle={[l.title, l.company].filter(Boolean).join(" at ")}
          intent={l.intent}
          summary={l.summary}
          action={l.action}
          draft={draftById.get(l.triage_id)}
          receivedAt={l.received_at}
          onChanged={onChanged}
        />
      ))}
    </ul>
  );
}

export function AgentSettingsPanel({
  workspaceId,
  bookingUrl,
  replyMode,
  onSaved,
}: {
  workspaceId: string;
  bookingUrl: string;
  replyMode: ReplyMode;
  onSaved: () => void;
}) {
  const [booking, setBooking] = useState(bookingUrl);
  const [mode, setMode] = useState<ReplyMode>(replyMode);
  const [saving, setSaving] = useState(false);
  useEffect(() => setBooking(bookingUrl), [bookingUrl]);
  useEffect(() => setMode(replyMode), [replyMode]);
  const dirty = booking !== bookingUrl || mode !== replyMode;

  const save = async () => {
    setSaving(true);
    try {
      await outbound.saveCompanyProfile(workspaceId, {
        booking_url: booking.trim() ? normalizeUrl(booking) : "",
        reply_mode: mode,
      });
      toast.success("Agent settings saved");
      onSaved();
    } catch (err) {
      toast.error(errorMessage(err, "Could not save settings."));
    } finally {
      setSaving(false);
    }
  };

  const MODES: { value: ReplyMode; label: string; hint: string }[] = [
    { value: "auto", label: "Auto reply", hint: "Answers interested prospects and questions for you." },
    { value: "draft", label: "Draft for my approval", hint: "Writes the reply; you press send." },
    { value: "off", label: "Off", hint: "Only sorts replies. You answer them." },
  ];

  return (
    <Panel title="Agent settings" description="How the agent handles replies.">
      <div className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="agent-booking">Booking link</Label>
          <Input
            id="agent-booking"
            value={booking}
            onChange={(e) => setBooking(e.target.value)}
            placeholder="calendly.com/you/intro"
            inputMode="url"
          />
        </div>
        <fieldset className="space-y-2">
          <legend className="mb-1 text-sm font-medium">Replies</legend>
          {MODES.map((m) => (
            <label
              key={m.value}
              className={cn(
                "flex cursor-pointer items-start gap-2.5 rounded-xl border px-3 py-2",
                mode === m.value ? "border-gray-900 dark:border-foreground" : "border-gray-200 dark:border-border",
              )}
            >
              <input
                type="radio"
                name="reply-mode"
                value={m.value}
                checked={mode === m.value}
                onChange={() => setMode(m.value)}
                className="mt-1"
              />
              <span>
                <span className="block text-sm font-medium">{m.label}</span>
                <span className="block text-xs text-gray-500">{m.hint}</span>
              </span>
            </label>
          ))}
        </fieldset>
        <Button size="sm" onClick={save} disabled={!dirty || saving}>
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          Save
        </Button>
      </div>
    </Panel>
  );
}

export function AgentDashboard({
  workspaceId,
  overview,
  onChanged,
}: {
  workspaceId: string;
  overview: Overview;
  onChanged: () => void;
}) {
  const { counts, credits, segments, hot_leads: hotLeads, activity, profile } = overview;
  const blocker = overview.blocker || (overview.mailboxes_connected === 0 ? "mailbox" : "");
  return (
    <div className="mx-auto w-full max-w-6xl space-y-5 px-4 py-6 sm:px-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-gray-900 dark:text-foreground">
            {profile?.company_name ? `Agent for ${profile.company_name}` : "Your agent"}
          </h1>
          <p className="mt-1 text-sm text-gray-500">
            Finding prospects, sending emails and answering replies around the clock.
          </p>
        </div>
        <Button asChild variant="outline" size="sm">
          <Link href={workspacePath(workspaceId, "/autopilot/setup")}>New campaign (advanced)</Link>
        </Button>
      </div>

      {blocker === "mailbox" ? <ConnectMailboxCard workspaceId={workspaceId} /> : null}
      {blocker === "credits" ? <AddCreditsCard workspaceId={workspaceId} /> : null}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
        <StatTile label="Prospects found" value={(counts?.prospects ?? 0).toLocaleString()} />
        <StatTile label="Emails sent" value={(counts?.emailed ?? 0).toLocaleString()} />
        <StatTile label="Replies" value={(counts?.replies ?? 0).toLocaleString()} />
        <StatTile label="Hot leads" value={(counts?.hot_leads ?? 0).toLocaleString()} />
        <StatTile label="Meetings" value={(counts?.meetings ?? 0).toLocaleString()} />
        <StatTile label="Cost per hot lead" value={money(overview.cost_per_hot_lead)} />
        <StatTile
          label="Credits left"
          value={formatCredits(credits?.available)}
          hint={credits?.spent_7d !== undefined ? `${formatCredits(credits.spent_7d)} used in 7 days` : undefined}
        />
      </div>

      <Panel
        title="Segments"
        description="Who the agent is targeting. It shifts sending toward segments that reply and pauses the ones that don't."
      >
        <SegmentsTable workspaceId={workspaceId} segments={segments ?? []} onChanged={onChanged} />
      </Panel>

      <div className="grid gap-5 lg:grid-cols-3">
        <Panel
          className="lg:col-span-2"
          title="Hot leads"
          description="Prospects who want to talk."
          actions={
            <Button asChild size="sm" variant="ghost">
              <Link href={workspacePath(workspaceId, "/replies")}>
                All replies <ArrowRight className="h-4 w-4" />
              </Link>
            </Button>
          }
        >
          <HotLeadsList workspaceId={workspaceId} leads={hotLeads ?? []} onChanged={onChanged} />
        </Panel>
        <div className="space-y-5">
          <AgentSettingsPanel
            workspaceId={workspaceId}
            bookingUrl={profile?.booking_url || ""}
            replyMode={(profile?.reply_mode as ReplyMode) || "auto"}
            onSaved={onChanged}
          />
          <Panel title="Agent activity">
            {(activity ?? []).length === 0 ? (
              <p className="text-sm text-gray-500">Nothing yet.</p>
            ) : (
              <ul className="space-y-2.5">
                {activity.slice(0, 12).map((a, i) => (
                  <li key={`${a.at}-${i}`} className="flex gap-2 text-sm">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-400" />
                    <span className="min-w-0 flex-1 text-gray-700 dark:text-foreground">{a.text}</span>
                    <span className="shrink-0 text-xs text-gray-400">{timeAgo(a.at)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      </div>
    </div>
  );
}
