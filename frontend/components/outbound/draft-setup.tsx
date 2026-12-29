/**
 * The screen for a segment saved as a draft: what's still needed before it
 * can launch (how it runs, the sequence, a mailbox, a budget, credits), each
 * step fixable right here, then Launch.
 */
import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/router";
import useSWR from "swr";
import toast from "react-hot-toast";
import { ArrowRight, Check, Eye, Loader2, Mail, PenLine, Plus, Rocket, Trash2 } from "lucide-react";
import { DeleteDialog } from "@/components/ui/delete-dialog";
import { BudgetFields, describeBudget } from "@/components/outbound/outbound-ui";
import { ExcludeListCard } from "@/components/outbound/exclude-list";
import { MODES } from "@/components/outbound/sequence-ui";
import { workspacePath } from "@/lib/workspacePath";
import { cn } from "@/lib/utils";
import { planProblems, describePlan } from "@/lib/sequencePlan";
import {
  MODE_LABEL,
  TONE_PRESETS,
  errorMessage,
  formatCredits,
  outbound,
  type Campaign,
  type CampaignBudget,
  type CampaignMode,
} from "@/lib/outbound";

type StepState = "done" | "todo" | "optional";

function Step({
  n,
  title,
  summary,
  state,
  open,
  onToggle,
  children,
}: {
  n: number;
  title: string;
  summary: ReactNode;
  state: StepState;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <li className={cn("rounded-2xl border bg-white transition-colors dark:bg-card", open ? "border-gray-300 dark:border-white/20" : "border-gray-200/80 dark:border-border")}>
      <button type="button" onClick={onToggle} className="flex w-full items-center gap-3 px-4 py-3.5 text-left">
        <span
          className={cn(
            "flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold",
            state === "done" ? "bg-[#3f8f43] text-white" : state === "todo" ? "border-2 border-amber-400 text-amber-700" : "border border-gray-300 text-gray-500",
          )}
        >
          {state === "done" ? <Check className="h-3.5 w-3.5" strokeWidth={3} /> : n}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-gray-950 dark:text-foreground">{title}</span>
          <span className={cn("block truncate text-xs", state === "todo" ? "text-amber-700" : "text-gray-500")}>{summary}</span>
        </span>
        <span className="shrink-0 text-xs font-medium text-gray-500">{open ? "Close" : state === "todo" ? "Set up" : "Change"}</span>
      </button>
      {open ? <div className="border-t border-gray-100 px-4 py-4 dark:border-border">{children}</div> : null}
    </li>
  );
}

export function DraftSetup({
  workspaceId,
  campaign: c,
  onUpdated,
  onEditSequence,
  onPreview,
  canEdit,
  canDelete,
}: {
  workspaceId: string;
  campaign: Campaign;
  onUpdated: (c: Campaign) => void | Promise<unknown>;
  /** Opens the sequence builder; without it, links to the sequence page. */
  onEditSequence?: () => void;
  /** Opens the inbox preview of the emails. */
  onPreview?: () => void;
  canEdit: boolean;
  canDelete: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState<string | null>(null);
  const [saving, setSaving] = useState<string | null>(null);
  const [launching, setLaunching] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [tone, setTone] = useState(c.tone ?? "");
  const [budget, setBudget] = useState<CampaignBudget>(c.budget);
  useEffect(() => setTone(c.tone ?? ""), [c.tone]);
  useEffect(() => setBudget(c.budget), [c.budget]);

  // Mailboxes revalidate when you come back to the tab, so one connected in
  // Settings shows up here without a reload.
  const { data: mailboxes = [], isLoading: mailboxesLoading } = useSWR(["outbound-mailboxes", workspaceId], () => outbound.listMailboxes(workspaceId), {
    revalidateOnFocus: true,
  });
  const { data: plan } = useSWR(["outbound-campaign-sequence", workspaceId, c.id], () => outbound.getCampaignSequence(workspaceId, c.id));
  const { data: estimate } = useSWR(["outbound-campaign-estimate", workspaceId, c.id], () => outbound.getCampaignEstimate(workspaceId, c.id), {
    shouldRetryOnError: false,
  });

  const usable = mailboxes.filter((m) => m.status === "connected");
  const chosen = usable.filter((m) => c.mailbox_ids?.includes(m.id));
  const steps = plan?.steps ?? [];
  const seqProblems = plan ? planProblems(steps) : [];
  const available = Number(estimate?.credits_available ?? 0);
  const costPer = Number(estimate?.cost_per_lead ?? 0);
  const enoughCredits = !estimate || available >= costPer;

  const ready = {
    sequence: !!plan && steps.length > 0 && !seqProblems.length,
    mailbox: chosen.length > 0,
    credits: enoughCredits,
  };
  const blockers = [
    !ready.sequence && plan ? "Fix the sequence" : null,
    !ready.mailbox ? (usable.length ? "Pick a mailbox to send from" : "Connect a mailbox") : null,
    !ready.credits ? "Top up credits" : null,
  ].filter(Boolean) as string[];
  const doneCount = 5 - blockers.length;

  // Open the first step that needs you.
  useEffect(() => {
    if (open !== null || !plan || mailboxesLoading) return;
    if (!ready.mailbox) setOpen("mailbox");
    else if (!ready.sequence) setOpen("sequence");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan, mailboxesLoading]);

  const save = async (key: string, data: Partial<Campaign>, ok: string) => {
    setSaving(key);
    try {
      const updated = await outbound.updateCampaign(workspaceId, c.id, data);
      await onUpdated(updated);
      toast.success(ok);
      return true;
    } catch (err) {
      toast.error(errorMessage(err, "Could not save that"));
      return false;
    } finally {
      setSaving(null);
    }
  };

  const toggleMailbox = (id: string) => {
    const current = chosen.map((m) => m.id);
    const next = current.includes(id) ? current.filter((x) => x !== id) : [...current, id];
    if (!next.length) {
      toast.error("Keep at least one mailbox to send from.");
      return;
    }
    void save("mailbox", { mailbox_ids: next }, next.length > current.length ? "Mailbox added" : "Mailbox removed");
  };

  const launch = async () => {
    setLaunching(true);
    try {
      const updated = await outbound.launchCampaign(workspaceId, c.id);
      await onUpdated(updated);
      toast.success("Launched. Scout is finding people now.");
    } catch (err) {
      toast.error(errorMessage(err, "Could not launch"));
    } finally {
      setLaunching(false);
    }
  };

  const remove = async () => {
    try {
      await outbound.deleteCampaign(workspaceId, c.id);
      toast.success("Draft deleted");
      void router.push(workspacePath(workspaceId, "/sequences"));
    } catch (err) {
      toast.error(errorMessage(err, "Could not delete the draft"));
    }
  };

  const flip = (key: string) => setOpen((o) => (o === key ? null : key));
  const busy = (key: string) => saving === key;
  const integrations = workspacePath(workspaceId, "/settings/integrations");

  return (
    <section className="mt-6 overflow-hidden rounded-[24px] border border-black/[0.06] bg-[#fbfbf8] dark:border-white/[0.08] dark:bg-card">
      <div className="flex flex-wrap items-center justify-between gap-3 bg-[#14331f] px-5 py-4 text-white">
        <div>
          <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-[#c8f04a]">Draft</p>
          <h2 className="mt-0.5 text-base font-semibold">Finish setting up, then launch</h2>
          <p className="text-xs text-white/70">Nothing runs and no credits are used until you launch.</p>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-xs tabular-nums text-white/80">{doneCount} of 5 ready</span>
          <span className="h-1.5 w-28 overflow-hidden rounded-full bg-white/15">
            <span className="block h-1.5 rounded-full bg-[#c8f04a] transition-all" style={{ width: `${(doneCount / 5) * 100}%` }} />
          </span>
        </div>
      </div>

      <ol className="space-y-2.5 p-4">
        {/* 1. How it runs */}
        <Step
          n={1}
          title="How it runs"
          state="done"
          summary={`${MODE_LABEL[c.mode]}${c.mode === "autopilot" ? ` · tone: ${c.tone || "from your company profile"}` : ""}`}
          open={open === "mode"}
          onToggle={() => flip("mode")}
        >
          <div className="grid gap-2 sm:grid-cols-3">
            {MODES.map((m) => (
              <button
                key={m.mode}
                type="button"
                disabled={!canEdit || busy("mode")}
                onClick={() => m.mode !== c.mode && void save("mode", { mode: m.mode as CampaignMode }, `Runs as ${MODE_LABEL[m.mode]}`)}
                className={cn(
                  "rounded-xl border px-3 py-2.5 text-left transition-colors disabled:opacity-60",
                  c.mode === m.mode ? "border-gray-950 bg-gray-950 text-white dark:border-foreground dark:bg-foreground dark:text-background" : "border-gray-200 bg-white hover:border-gray-300 dark:border-border dark:bg-background",
                )}
              >
                <span className="flex items-center gap-1.5 text-[13px] font-semibold">{m.icon} {MODE_LABEL[m.mode]}</span>
                <span className={cn("mt-0.5 block text-[11px]", c.mode === m.mode ? "text-white/70 dark:text-background/70" : "text-gray-500")}>{m.hint}</span>
              </button>
            ))}
          </div>
          {c.mode === "autopilot" ? (
            <div className="mt-4">
              <p className="text-xs font-semibold text-gray-900 dark:text-foreground">Tone</p>
              <p className="text-[11px] text-gray-500">Quill writes every personal email in this voice. Leave empty to use your company profile.</p>
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                {TONE_PRESETS.map((t) => (
                  <button key={t} type="button" disabled={!canEdit} onClick={() => setTone(t)}
                    className={cn("h-7 rounded-full border px-3 text-xs", tone === t ? "border-gray-950 bg-gray-950 text-white dark:bg-foreground dark:text-background" : "border-gray-200 bg-white text-gray-700 hover:border-gray-300 dark:border-border dark:bg-background dark:text-foreground")}>
                    {t}
                  </button>
                ))}
              </div>
              <div className="mt-2 flex gap-2">
                <input value={tone} onChange={(e) => setTone(e.target.value)} disabled={!canEdit} maxLength={255}
                  placeholder="Or describe it: warm, short sentences, no buzzwords"
                  className="h-9 min-w-0 flex-1 rounded-lg border border-gray-200 bg-white px-3 text-sm outline-none focus:border-gray-400 dark:border-border dark:bg-background" />
                <button type="button" disabled={!canEdit || busy("tone") || tone.trim() === (c.tone ?? "")}
                  onClick={() => void save("tone", { tone: tone.trim() }, "Tone saved")}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-gray-950 px-3 text-xs font-medium text-white disabled:opacity-40 dark:bg-foreground dark:text-background">
                  {busy("tone") ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null} Save tone
                </button>
              </div>
            </div>
          ) : c.mode === "manual" ? (
            <p className="mt-3 text-xs text-gray-500">Scout finds people. You write and send each person&apos;s emails from the Sequences page.</p>
          ) : (
            <p className="mt-3 text-xs text-gray-500">Quill drafts the first {c.review_batch_size ?? 10} emails and waits. Once you approve, it runs on its own.</p>
          )}
        </Step>

        {/* 2. Sequence */}
        <Step
          n={2}
          title="Sequence"
          state={!plan ? "optional" : ready.sequence ? "done" : "todo"}
          summary={!plan ? "Loading…" : seqProblems[0] ?? describePlan(steps)}
          open={open === "sequence"}
          onToggle={() => flip("sequence")}
        >
          <div className="flex flex-wrap items-center gap-1.5">
            {steps.map((s, i) => (
              <span key={i} className="inline-flex h-7 items-center gap-1 rounded-full border border-gray-200 bg-white px-2.5 text-xs text-gray-700 dark:border-border dark:bg-background dark:text-foreground">
                {i + 1} · {s.channel === "email" ? "Email" : "LinkedIn"}
                {s.wait_days ? <span className="text-gray-400">· wait {s.wait_days}d</span> : null}
              </span>
            ))}
          </div>
          {seqProblems.length ? <p className="mt-2 text-xs text-amber-700">{seqProblems.join(" ")}</p> : null}
          <div className="mt-3 flex flex-wrap items-center gap-4">
          {onPreview && steps.some((s) => s.channel === "email") ? (
            <button type="button" onClick={onPreview} className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-gray-950 px-3 text-xs font-medium text-white hover:bg-gray-800 dark:bg-foreground dark:text-background">
              <Eye className="h-3.5 w-3.5" /> Preview in inbox
            </button>
          ) : null}
          {canEdit ? (
            onEditSequence ? (
              <button type="button" onClick={onEditSequence} className="inline-flex items-center gap-1.5 text-xs font-medium text-[#3f6d12] hover:underline">
                <PenLine className="h-3.5 w-3.5" /> Review and edit the emails
              </button>
            ) : (
              <Link href={workspacePath(workspaceId, `/sequences/${c.id}`)} className="inline-flex items-center gap-1.5 text-xs font-medium text-[#3f6d12] hover:underline">
                <PenLine className="h-3.5 w-3.5" /> Review and edit the emails <ArrowRight className="h-3 w-3" />
              </Link>
            )
          ) : null}
          </div>
        </Step>

        {/* 3. Mailboxes */}
        <Step
          n={3}
          title="Send from"
          state={ready.mailbox ? "done" : "todo"}
          summary={
            ready.mailbox
              ? chosen.map((m) => m.email_address).join(", ")
              : usable.length
                ? "Pick at least one mailbox"
                : "No mailbox connected yet"
          }
          open={open === "mailbox"}
          onToggle={() => flip("mailbox")}
        >
          {mailboxesLoading ? <Loader2 className="h-4 w-4 animate-spin text-gray-400" /> : null}
          <div className="space-y-2">
            {usable.map((m) => {
              const on = !!c.mailbox_ids?.includes(m.id);
              return (
                <button key={m.id} type="button" disabled={!canEdit || busy("mailbox")} onClick={() => toggleMailbox(m.id)}
                  className="flex w-full items-center gap-3 rounded-xl bg-white px-3 py-2.5 text-left ring-1 ring-gray-200 hover:ring-gray-300 disabled:opacity-60 dark:bg-background dark:ring-border">
                  <span className={cn("flex h-4 w-4 shrink-0 items-center justify-center rounded border", on ? "border-gray-950 bg-gray-950 text-white dark:bg-foreground dark:text-background" : "border-gray-300 bg-white")}>
                    {on ? <Check className="h-3 w-3" strokeWidth={3} /> : null}
                  </span>
                  <Mail className="h-4 w-4 shrink-0 text-[#ea4335]" />
                  <span className="min-w-0 flex-1 truncate text-[13px] text-gray-900 dark:text-foreground">{m.email_address}</span>
                  <span className="shrink-0 text-[11px] text-gray-500"><span className="text-emerald-500">●</span> {m.provider}</span>
                </button>
              );
            })}
          </div>
          {!mailboxesLoading && !usable.length ? (
            <div className="rounded-xl bg-amber-50 px-3 py-3 text-xs text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
              <p className="font-semibold">Connect Gmail, Outlook or SMTP to send from.</p>
              <p className="mt-0.5">Connect it in Settings, then come back to this tab: it shows up here on its own.</p>
            </div>
          ) : null}
          <Link href={integrations} target="_blank" rel="noopener"
            className="mt-3 inline-flex h-8 items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 text-xs font-medium text-gray-800 hover:bg-gray-50 dark:border-border dark:bg-background dark:text-foreground">
            <Plus className="h-3.5 w-3.5" /> {usable.length ? "Connect another mailbox" : "Connect a mailbox"}
          </Link>
        </Step>

        {/* 4. Budget */}
        <Step n={4} title="Budget" state="done" summary={describeBudget(c.budget)} open={open === "budget"} onToggle={() => flip("budget")}>
          <BudgetFields value={budget} onChange={setBudget} disabled={!canEdit || busy("budget")} />
          <div className="mt-3 flex justify-end">
            <button type="button" disabled={!canEdit || busy("budget")} onClick={() => void save("budget", { budget }, "Budget saved")}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-gray-950 px-3 text-xs font-medium text-white disabled:opacity-40 dark:bg-foreground dark:text-background">
              {busy("budget") ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null} Save budget
            </button>
          </div>
        </Step>

        {/* 5. Credits */}
        <Step
          n={5}
          title="Credits"
          state={ready.credits ? "done" : "todo"}
          summary={
            estimate
              ? `${formatCredits(estimate.credits_available)} credits · ${formatCredits(estimate.cost_per_lead)} per person · ~${estimate.estimated_leads.toLocaleString()} people`
              : "Checking your balance…"
          }
          open={open === "credits"}
          onToggle={() => flip("credits")}
        >
          <p className="text-xs text-gray-600 dark:text-muted-foreground">
            Credits are used per person found and written for. Sending is free.
            {!ready.credits ? " You need more credits to start." : ""}
          </p>
          <Link href={workspacePath(workspaceId, "/settings/plans")} className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-[#3f6d12] hover:underline">
            Top up credits <ArrowRight className="h-3 w-3" />
          </Link>
        </Step>
      </ol>

      <div className="border-t border-gray-100 px-5 py-4 dark:border-border">
        <ExcludeListCard workspaceId={workspaceId} />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-gray-100 bg-white px-5 py-4 dark:border-border dark:bg-card">
        {canDelete ? (
          <button type="button" onClick={() => setDeleting(true)} className="inline-flex items-center gap-1.5 text-xs font-medium text-gray-500 hover:text-red-600">
            <Trash2 className="h-3.5 w-3.5" /> Delete draft
          </button>
        ) : <span />}
        <div className="flex flex-wrap items-center gap-3">
          {blockers.length ? <p className="text-xs text-amber-700">{blockers[0]} to launch.</p> : <p className="text-xs text-gray-500">Ready. You can pause any time.</p>}
          {canEdit ? (
            <button type="button" disabled={!!blockers.length || launching} onClick={() => void launch()}
              className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[#c8f04a] px-4 text-sm font-semibold text-[#14331f] hover:bg-[#bde63c] disabled:opacity-40">
              {launching ? <Loader2 className="h-4 w-4 animate-spin" /> : <Rocket className="h-4 w-4" />} Launch
            </button>
          ) : null}
        </div>
      </div>

      <DeleteDialog
        open={deleting}
        onOpenChange={setDeleting}
        onConfirm={remove}
        title={`Delete "${c.name}"?`}
        description="The draft and its sequence go away for good. This can't be undone."
        confirmText="Delete draft"
      />
    </section>
  );
}
