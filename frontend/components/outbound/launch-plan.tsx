/** Setup step 4: the autopilot plan (run mode, sequence, people, senders, limits) and launch. */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/router";
import useSWR, { mutate as globalMutate } from "swr";
import toast from "react-hot-toast";
import { ArrowRight, Check, Eye, Linkedin, Loader2, Mail, Pause, PenLine, Plus, RefreshCw, Rocket, Save, Square, Zap } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { BudgetFields } from "@/components/outbound/outbound-ui";
import { ExcludeListCard } from "@/components/outbound/exclude-list";
import { AudienceRulesCard } from "@/components/outbound/audience-rules";
import { AgentAvatar, AgentStack } from "@/components/outbound/agents";
import {
  AgentLine,
  AiTag,
  DarkCard,
  GHOST_BTN,
  LIME_BTN,
  SetupFooter,
  SmallButton,
  StepTitle,
} from "@/components/outbound/setup-ui";
import { LI_BLUE, SequenceChips, SequenceEditor } from "@/components/outbound/sequence-editor";
import { EmailPreviewDialog, plainBody } from "@/components/outbound/email-preview";
import { workspacePath } from "@/lib/workspacePath";
import { clearSetupDraft, readSetupDraft, writeSetupDraft } from "@/lib/setupDraft";
import { cn } from "@/lib/utils";
import apiClient from "@/lib/apiClient";
import {
  EMPTY_BUDGET,
  MODE_LABEL,
  TONE_PRESETS,
  errorMessage,
  formatCredits,
  outbound,
  type Campaign,
  type CampaignBudget,
  type CampaignMode,
  type ChannelStep,
  type Icp,
} from "@/lib/outbound";
import { PRESETS, mk, needsCopy, planProblems, withDays } from "@/lib/sequencePlan";

function describeBudgetShort(b: CampaignBudget): string {
  const parts: string[] = [];
  if (b.max_total_credits) parts.push(`${b.max_total_credits.toLocaleString()} credits`);
  if (b.max_daily_credits) parts.push(`${b.max_daily_credits.toLocaleString()}/day`);
  if (b.max_leads_per_day) parts.push(`${b.max_leads_per_day} people/day`);
  if (b.end_date) parts.push(`until ${b.end_date}`);
  return parts.length ? parts.join(" · ") : "No limit";
}

function Section({ n, title, subtitle, action, children, muted }: { n: number; title: string; subtitle?: ReactNode; action?: ReactNode; children: ReactNode; muted?: boolean }) {
  return (
    <section className={cn("rounded-2xl border border-gray-200/90 bg-white p-4 transition-opacity dark:border-border dark:bg-card", muted && "opacity-50")}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-gray-200 text-[10px] font-semibold text-gray-500 dark:border-border">{n}</span>
          <div>
            <h3 className="text-[13px] font-semibold text-gray-950 dark:text-foreground">{title}</h3>
            {subtitle ? <p className="mt-0.5 text-xs text-gray-500">{subtitle}</p> : null}
          </div>
        </div>
        {action}
      </div>
      <div className="mt-3 pl-8">{children}</div>
    </section>
  );
}

function SenderRow({ on, onToggle, icon, title, meta }: { on: boolean; onToggle: () => void; icon: ReactNode; title: string; meta: string }) {
  return (
    <button type="button" onClick={onToggle}
      className="flex w-full items-center gap-3 rounded-xl bg-gray-50 px-3 py-2.5 text-left hover:bg-gray-100 dark:bg-background/40 dark:hover:bg-muted">
      <span className={cn("flex h-4 w-4 shrink-0 items-center justify-center rounded border", on ? "border-gray-950 bg-gray-950 text-white dark:border-foreground dark:bg-foreground dark:text-background" : "border-gray-300 bg-white")}>
        {on ? <Check className="h-3 w-3" strokeWidth={3} /> : null}
      </span>
      {icon}
      <span className="min-w-0 flex-1 truncate text-[13px] text-gray-900 dark:text-foreground">{title}</span>
      <span className="shrink-0 font-mono text-[10px] text-gray-500"><span className="text-emerald-500">●</span> {meta}</span>
    </button>
  );
}

function Initials({ name }: { name: string }) {
  const parts = name.split(" ").filter(Boolean);
  const text = ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase() || "?";
  const hue = [...name].reduce((a, c) => a + c.charCodeAt(0), 0) % 5;
  const bg = ["bg-violet-400", "bg-sky-400", "bg-amber-400", "bg-emerald-400", "bg-pink-400"][hue];
  return <span className={cn("flex h-8 w-8 items-center justify-center rounded-full text-[10px] font-semibold text-white ring-2 ring-white dark:ring-card", bg)}>{text}</span>;
}

type Built = { campaign: Campaign; launched: boolean };

export function LaunchPlan({
  workspaceId,
  icp,
  backLabel,
  onBack,
}: {
  workspaceId: string;
  icp: Icp | null;
  backLabel: string;
  onBack: () => void;
}) {
  const router = useRouter();
  /** The sequence Quill builds for autopilot and review first. */
  const [aiSteps, setStepsRaw] = useState<ChannelStep[]>(PRESETS[0].steps);
  /** Manual: your own sequence, starting empty. */
  const [manualSteps, setManualSteps] = useState<ChannelStep[]>([]);
  const [selected, setSelected] = useState(0);
  const [writing, setWriting] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  const [mailboxIds, setMailboxIds] = useState<string[]>([]);
  const [linkedinIds, setLinkedinIds] = useState<string[]>([]);
  const [mode, setMode] = useState<CampaignMode>("review_first");
  /** Autopilot only: how Quill sounds. "" = the company profile's tone. */
  const [tone, setTone] = useState("");
  const [writtenTone, setWrittenTone] = useState("");
  const activeTone = mode === "autopilot" ? tone.trim() : "";
  const [budget, setBudget] = useState<CampaignBudget>(EMPTY_BUDGET);
  const [name, setName] = useState("");
  const [launching, setLaunching] = useState<"draft" | "launch" | null>(null);
  const [built, setBuilt] = useState<Built | null>(null);
  const autoWrote = useRef(false);
  /** Review first: the exact sequence the user accepted ("" = not yet). Any edit asks again. */
  const [acceptedSig, setAcceptedSig] = useState("");
  const [previewAt, setPreviewAt] = useState<number | null>(null);
  /** The saved plan (if any) has been read back; nothing is chosen or written before that. */
  const [planRestored, setPlanRestored] = useState(false);
  const manual = mode === "manual";
  const steps = manual ? manualSteps : aiSteps;

  const setSteps = (next: ChannelStep[], select?: number) => {
    if (manual) setManualSteps(next);
    else setStepsRaw(next);
    setSelected(Math.min(next.length - 1, Math.max(0, select ?? selected)));
  };

  const { data: mailboxes = [], isLoading: mailboxesLoading } = useSWR(["outbound-mailboxes", workspaceId], () => outbound.listMailboxes(workspaceId));
  const usable = mailboxes.filter((m) => m.status === "connected");
  const usesLinkedIn = steps.some((s) => s.channel === "linkedin");
  const { data: accounts = [], isLoading: accountsLoading } = useSWR(["outbound-linkedin-accounts", workspaceId], () => outbound.listLinkedInAccounts(workspaceId), {
    shouldRetryOnError: false,
  });
  const liAccounts = accounts.filter((a) => a.status === "connected");
  const { data: preview } = useSWR(icp ? ["outbound-icp-preview", workspaceId, icp.id] : null, () => outbound.previewIcp(workspaceId, icp!.id), {
    revalidateOnFocus: false,
    shouldRetryOnError: false,
  });
  const { data: balance } = useSWR(["workspace-credits", workspaceId], () => apiClient.getWorkspaceCreditBalance(workspaceId), {
    shouldRetryOnError: false,
  });

  // Pick connected senders by default, and pick one the user just connected
  // (in the other tab) when they come back here. Drop ones no longer connected.
  const seenMailboxes = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (mailboxesLoading || !planRestored) return;
    const ids = usable.map((m) => m.id);
    const fresh = seenMailboxes.current ? ids.filter((id) => !seenMailboxes.current!.has(id)) : [];
    seenMailboxes.current = new Set(ids);
    setMailboxIds((cur) => {
      const kept = cur.filter((id) => ids.includes(id));
      if (!kept.length) return ids;
      return fresh.length ? [...kept, ...fresh] : kept.length === cur.length ? cur : kept;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mailboxes, mailboxesLoading, planRestored]);
  const seenAccounts = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (accountsLoading || !planRestored) return;
    const ids = liAccounts.map((a) => a.id);
    const fresh = seenAccounts.current ? ids.filter((id) => !seenAccounts.current!.has(id)) : [];
    seenAccounts.current = new Set(ids);
    setLinkedinIds((cur) => {
      const kept = cur.filter((id) => ids.includes(id));
      if (fresh.length && !kept.length) return [fresh[0]];
      if (!kept.length) return ids.length ? [ids[0]] : kept.length === cur.length ? cur : kept;
      return kept.length === cur.length ? cur : kept;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accounts, accountsLoading, planRestored]);

  /** Write copy for steps that have none (one charge). `clear` = rewrite those steps. */
  const writeCopy = async (base: ChannelStep[], clear: number[] = []) => {
    if (!icp || writing || planProblems(base).length) return;
    const request = base.map((s, i) => (clear.includes(i) ? mk(s.action, s.wait_days) : s));
    if (!request.some(needsCopy)) return;
    setWriting(true);
    setStepsRaw(request);
    try {
      const res = await outbound.writeCopy(workspaceId, {
        icp_id: icp.id,
        channel_steps: request,
        ...(activeTone ? { tone: activeTone } : {}),
      });
      setWrittenTone(activeTone);
      setStepsRaw((current) =>
        current.map((s, i) => {
          const w = res.steps[i];
          if (!w || w.action !== s.action || !needsCopy(s)) return s;
          return { ...s, subject: w.subject, body: w.body, text: w.text };
        }),
      );
    } catch (err) {
      toast.error(errorMessage(err, "Could not write the messages"));
    } finally {
      setWriting(false);
    }
  };

  // Keep the plan across leaving the page (connecting a mailbox or LinkedIn,
  // a reload): restore it for the same segment, and don't write (or charge) again.
  type PlanDraft = {
    icpId: string;
    aiSteps: ChannelStep[];
    manualSteps: ChannelStep[];
    mode: CampaignMode;
    tone: string;
    writtenTone: string;
    budget: CampaignBudget;
    name: string;
    mailboxIds: string[];
    linkedinIds: string[];
    acceptedSig: string;
  };
  useEffect(() => {
    if (!icp || planRestored) return;
    const saved = readSetupDraft<PlanDraft>(workspaceId, "plan");
    if (saved && saved.icpId === icp.id) {
      autoWrote.current = true;
      setStepsRaw(saved.aiSteps ?? PRESETS[0].steps);
      setManualSteps(saved.manualSteps ?? []);
      setMode(saved.mode ?? "review_first");
      setTone(saved.tone ?? "");
      setWrittenTone(saved.writtenTone ?? "");
      setBudget(saved.budget ?? EMPTY_BUDGET);
      setName(saved.name ?? "");
      setMailboxIds(saved.mailboxIds ?? []);
      setLinkedinIds(saved.linkedinIds ?? []);
      setAcceptedSig(saved.acceptedSig ?? "");
      // Copy that was still being written is lost: write what's missing.
      if ((saved.aiSteps ?? []).some(needsCopy)) autoWrote.current = false;
    }
    setPlanRestored(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [icp]);
  useEffect(() => {
    if (!planRestored || !icp || built) return;
    writeSetupDraft(workspaceId, "plan", {
      icpId: icp.id, aiSteps, manualSteps, mode, tone, writtenTone, budget, name, mailboxIds, linkedinIds, acceptedSig,
    } satisfies PlanDraft);
  }, [planRestored, icp, built, workspaceId, aiSteps, manualSteps, mode, tone, writtenTone, budget, name, mailboxIds, linkedinIds, acceptedSig]);

  // Quill writes the sequence for autopilot and review first. Manual has no
  // shared sequence: you write each person's emails, so nothing is written here.
  useEffect(() => {
    if (!icp || !planRestored || manual || autoWrote.current) return;
    autoWrote.current = true;
    void writeCopy(steps);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [icp, manual, planRestored]);

  const timed = withDays(steps);
  const emails = steps.filter((s) => s.channel === "email").length;
  const liCount = steps.length - emails;
  const unwritten = manual ? 0 : steps.filter(needsCopy).length;
  const seqProblems = planProblems(steps);
  const stepsSig = JSON.stringify(steps);
  const accepted = !writing && !unwritten && acceptedSig === stepsSig;
  const problems = useMemo(() => {
    const p = [...seqProblems];
    if (mode === "review_first" && !accepted) p.push(unwritten || writing ? "Wait for Quill to finish the sequence." : "Accept the sequence Quill wrote before launching.");
    if (!mailboxIds.length) p.push("Pick at least one mailbox to send from.");
    if (usesLinkedIn && !linkedinIds.length) p.push("Pick a LinkedIn account for the LinkedIn steps.");
    return p;
  }, [seqProblems, mode, accepted, unwritten, writing, mailboxIds, usesLinkedIn, linkedinIds]);
  const ready = !problems.length && !!icp && !writing;
  // A draft doesn't run, so it can be saved before a mailbox is connected.
  const draftProblems = problems.filter((p) => !p.startsWith("Pick at least one mailbox") && !p.startsWith("Accept the sequence"));
  const draftReady = !draftProblems.length && !!icp && !writing;
  const title = name.trim() || (icp ? `${icp.name} outbound` : "Autopilot campaign");
  const mailboxLabel = usable.find((m) => mailboxIds.includes(m.id))?.email_address ?? "No mailbox";
  const liAccount = liAccounts.find((a) => linkedinIds.includes(a.id));
  const linkedinLabel = liAccount ? liAccount.profile_name || liAccount.label || "LinkedIn account" : "No account";
  const people = preview?.total ?? icp?.estimated_total ?? null;
  const credits = balance?.balance !== undefined && balance?.balance !== null ? Number(balance.balance) : null;

  const submit = async (launch: boolean) => {
    const blocking = launch ? problems : draftProblems;
    if (!icp || blocking.length) {
      if (blocking[0]) toast.error(blocking[0]);
      return;
    }
    setLaunching(launch ? "launch" : "draft");
    try {
      const campaign = await outbound.autoCreateCampaign(workspaceId, {
        icp_id: icp.id,
        mailbox_ids: mailboxIds,
        mode,
        ...(activeTone ? { tone: activeTone } : {}),
        ...(launch ? {} : { draft: true }),
        budget,
        channel_steps: steps,
        linkedin_connection_ids: usesLinkedIn ? linkedinIds : [],
        ...(name.trim() ? { name: name.trim() } : {}),
      });
      clearSetupDraft(workspaceId);
      // The new segment shows in the sidebar and the segment lists right away.
      void globalMutate(["outbound-campaigns", workspaceId]);
      if (launch) {
        await outbound.launchCampaign(workspaceId, campaign.id);
        void globalMutate(["outbound-campaigns", workspaceId]);
        setBuilt({ campaign, launched: true });
      } else {
        toast.success("Saved as draft. Launch it from here when you're ready.");
        void router.push(workspacePath(workspaceId, `/sequences/${campaign.id}`));
      }
    } catch (err) {
      toast.error(errorMessage(err, "Could not create the campaign"));
    } finally {
      setLaunching(null);
    }
  };

  const toggle = (ids: string[], id: string) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]);
  const building = writing;

  const summaryRows: [string, ReactNode][] = [
    ["Segment", icp?.name ?? "—"],
    ["People match", people !== null ? people.toLocaleString() : "—"],
    ["Run mode", MODE_LABEL[mode]],
    ...(mode === "autopilot" ? [["Tone", activeTone || "Company profile"] as [string, ReactNode]] : []),
    ["Sequence", building ? "Building…" : manual ? (steps.length ? `${steps.length} step${steps.length === 1 ? "" : "s"} you built` : "Empty: build it") : `${steps.length} steps · ${liCount ? "email + LinkedIn" : "email"}`],
    ...(mode === "review_first" && !building ? [["Your approval", accepted ? "Accepted" : "Needed"] as [string, ReactNode]] : []),
    ["Send from", `${mailboxIds.length} mailbox${mailboxIds.length === 1 ? "" : "es"}${usesLinkedIn && linkedinIds.length ? " + LinkedIn" : ""}`],
    ["Budget", describeBudgetShort(budget)],
  ];

  return (
    <div className="flex min-h-[calc(100vh-7.5rem)] flex-col">
      <div className="mx-auto grid w-full max-w-[1240px] flex-1 gap-6 px-6 py-8 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-4">
          <StepTitle
            eyebrow={<AgentLine><span className="font-medium text-gray-800 dark:text-foreground">Atlas</span> planned this campaign{icp ? ` · ${icp.name}` : ""}</AgentLine>}
            title={building ? "Building your campaign" : "Ready to launch"}
            subtitle={building ? "Setting things up. This takes a few seconds." : "Everything is ready. Check the plan, then launch."}
          />

          <div className="overflow-hidden rounded-2xl border border-gray-900/80 dark:border-border">
            <DarkCard className="rounded-none px-4 py-3.5 shadow-none">
              <div className="flex items-center gap-3">
                <AgentStack size="sm" />
                <div>
                  <p className="flex items-center gap-2 text-[13px] font-semibold">Autopilot plan <AiTag /></p>
                  <p className="text-[11px] text-white/60">
                    {building ? "Five agents are building the plan now." : `${steps.length} steps for this segment, run by five agents.`}
                  </p>
                </div>
              </div>
            </DarkCard>

            <div className="space-y-3 bg-gray-50/80 p-3 dark:bg-background/40">
              {building ? (
                <div className="rounded-2xl border border-gray-200 bg-white p-2 dark:border-border dark:bg-card">
                  {[
                    { agent: "scout" as const, title: "Segment and people match", sub: `${icp?.name ?? ""}${people !== null ? ` · ${people.toLocaleString()} people` : ""}`, state: "done" },
                    { agent: "quill" as const, title: "Writing the sequence", sub: `${steps.length} steps · ${emails} email${emails === 1 ? "" : "s"}${liCount ? ` + ${liCount} LinkedIn` : ""}`, state: "working" },
                    { agent: "scout" as const, title: "Find leads", sub: "Starts when you launch", state: "waiting" },
                    { agent: "relay" as const, title: "Mailbox and schedule", sub: "Mon–Fri, 9 AM–5 PM", state: "waiting" },
                  ].map((r) => (
                    <div key={r.title} className={cn("flex items-center gap-3 rounded-xl px-3 py-2.5", r.state === "working" && "bg-[#eef8d0]", r.state === "waiting" && "opacity-50")}>
                      <AgentAvatar id={r.agent} size="sm" />
                      <div className="min-w-0 flex-1">
                        <p className="text-[13px] font-medium text-gray-950 dark:text-foreground">{r.title}</p>
                        <p className="truncate text-[11px] text-gray-500">{r.sub}</p>
                      </div>
                      {r.state === "done" ? <Check className="h-4 w-4 text-emerald-600" /> : r.state === "working" ? <span className="flex items-center gap-1 text-[11px] font-medium text-[#3f6d12]"><Loader2 className="h-3 w-3 animate-spin" />Working…</span> : <span className="text-[11px] text-gray-400">Waiting</span>}
                    </div>
                  ))}
                </div>
              ) : null}

              <Section n={1} title="How should it run?" subtitle="You can switch later from the segment.">
                <div className="grid gap-2 sm:grid-cols-3">
                  {(
                    [
                      ["autopilot", "Runs on its own. Quill writes, Relay sends, Echo answers replies.", true],
                      ["review_first", "You approve the first emails, then it runs on its own.", false],
                      ["manual", "Scout finds people. You write and send each person's emails.", false],
                    ] as [CampaignMode, string, boolean][]
                  ).map(([m, desc, rec]) => {
                    const on = mode === m;
                    return (
                      <button key={m} type="button" aria-pressed={on}
                        onClick={() => {
                          setMode(m);
                          // Leaving manual: Quill writes the words it skipped.
                          setSelected(0);
                          if (m !== "manual" && aiSteps.some(needsCopy)) {
                            autoWrote.current = true;
                            void writeCopy(aiSteps);
                          }
                        }}
                        className={cn("rounded-xl border p-3 text-left transition", on ? "border-gray-950 bg-gray-950 text-white ring-2 ring-[#c8f04a] dark:border-foreground" : "border-gray-200 bg-white hover:border-gray-300 dark:border-border dark:bg-card")}>
                        <div className="flex items-center justify-between gap-2">
                          <span className="flex items-center gap-2 text-[13px] font-semibold">
                            <span className={cn("flex h-4 w-4 items-center justify-center rounded-full border", on ? "border-[#c8f04a] bg-[#c8f04a] text-[#14331f]" : "border-gray-300")}>
                              {on ? <Check className="h-2.5 w-2.5" strokeWidth={3} /> : null}
                            </span>
                            {MODE_LABEL[m]}
                          </span>
                          {rec ? <AiTag>Recommended</AiTag> : null}
                        </div>
                        <p className={cn("mt-1.5 text-xs", on ? "text-white/70" : "text-gray-500")}>{desc}</p>
                      </button>
                    );
                  })}
                </div>

                {mode === "autopilot" ? (
                  <div className="mt-3 rounded-xl bg-gray-50 p-3 dark:bg-background/40">
                    <p className="text-xs font-medium text-gray-900 dark:text-foreground">Tone for the sequence</p>
                    <p className="mt-0.5 text-[11px] text-gray-500">Quill writes the sequence and every personal email in this voice.</p>
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      {TONE_PRESETS.map((t) => {
                        const on = tone.trim().toLowerCase() === t.toLowerCase();
                        return (
                          <button key={t} type="button" aria-pressed={on} onClick={() => setTone(on ? "" : t)}
                            className={cn("h-7 rounded-full border px-3 text-xs font-medium transition", on ? "border-gray-950 bg-gray-950 text-white dark:border-foreground dark:bg-foreground dark:text-background" : "border-gray-200 bg-white text-gray-700 hover:border-gray-300 dark:border-border dark:bg-card dark:text-foreground")}>
                            {t}
                          </button>
                        );
                      })}
                    </div>
                    <Input
                      className="mt-2 h-8 text-xs"
                      value={tone}
                      maxLength={255}
                      placeholder="Or describe it: warm, short sentences, no buzzwords"
                      aria-label="Tone for the sequence"
                      onChange={(e) => setTone(e.target.value)}
                    />
                    {activeTone !== writtenTone && !unwritten ? (
                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-gray-500">
                        <span>The sequence was written {writtenTone ? `in a "${writtenTone}" tone` : "in your profile's tone"}.</span>
                        <button type="button" disabled={writing}
                          onClick={() => void writeCopy(steps, steps.map((_, i) => i))}
                          className="inline-flex items-center gap-1 font-medium text-[#3f6d12] hover:underline disabled:opacity-50">
                          <RefreshCw className={cn("h-3 w-3", writing && "animate-spin")} /> Rewrite in this tone
                        </button>
                      </div>
                    ) : null}
                  </div>
                ) : mode === "manual" ? (
                  <p className="mt-3 rounded-xl bg-gray-50 px-3 py-2.5 text-[11px] text-gray-500 dark:bg-background/40">
                    Scout adds up to 10 people at a time. Each one waits in Sequences until you write their emails and send. Quill writes nothing, so only finding people uses credits.
                  </p>
                ) : null}
              </Section>

              {manual ? (
                <Section
                  n={2}
                  title="Your sequence"
                  subtitle="Manual starts empty. You decide the steps and write them. Quill writes nothing."
                  action={steps.length ? <SmallButton onClick={() => setEditorOpen(true)}><PenLine className="h-3 w-3" /> Edit sequence</SmallButton> : undefined}
                >
                  {steps.length ? (
                    <div className="rounded-xl bg-gray-50 p-3 dark:bg-background/40">
                      <SequenceChips steps={steps} />
                      <p className="mt-3 text-[11px] text-gray-500">
                        {seqProblems[0] ?? "Each person Scout finds waits in Sequences with these steps for you to fill in and send."}
                      </p>
                    </div>
                  ) : (
                    <button type="button" onClick={() => setEditorOpen(true)}
                      className="flex w-full flex-col items-center rounded-xl border border-dashed border-gray-300 bg-white px-4 py-8 text-center transition hover:border-gray-400 hover:bg-gray-50 dark:border-border dark:bg-card">
                      <span className="flex h-9 w-9 items-center justify-center rounded-full bg-gray-950 text-white dark:bg-foreground dark:text-background"><Plus className="h-4 w-4" /></span>
                      <span className="mt-2 text-sm font-semibold text-gray-950 dark:text-foreground">Build your sequence</span>
                      <span className="mt-0.5 text-xs text-gray-500">Add emails and LinkedIn steps, set the waits, write what you want.</span>
                    </button>
                  )}
                </Section>
              ) : (
                <Section
                  n={2}
                  title={mode === "review_first" ? "Sequence · needs your OK" : "Sequence"}
                  subtitle={mode === "review_first"
                    ? "Read what Quill wrote. Accept it, or edit it first. Nothing launches until you do."
                    : "Quill wrote this. It starts on its own: email 1 goes out as soon as Scout finds each person."}
                  action={<SmallButton onClick={() => setEditorOpen(true)}><PenLine className="h-3 w-3" /> Fine-tune</SmallButton>}
                >
                  <div className="mb-3">
                    <p className="text-xs font-medium text-gray-900 dark:text-foreground">Which channels?</p>
                    <div className="mt-2 grid gap-2 sm:grid-cols-2">
                      {(["email", "multi"] as const).map((id) => {
                        const preset = PRESETS.find((p) => p.id === id)!;
                        const on = aiSteps.some((st) => st.channel === "linkedin") === (id === "multi");
                        return (
                          <button key={id} type="button" disabled={writing} aria-pressed={on}
                            onClick={() => {
                              if (on) return;
                              setStepsRaw(preset.steps);
                              setSelected(0);
                              setAcceptedSig("");
                              autoWrote.current = true;
                              void writeCopy(preset.steps);
                            }}
                            className={cn("flex items-center gap-3 rounded-xl border p-3 text-left transition disabled:opacity-60", on ? "border-gray-950 bg-gray-950 text-white dark:border-foreground dark:bg-foreground dark:text-background" : "border-gray-200 bg-white hover:border-gray-300 dark:border-border dark:bg-card")}>
                            <span className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-lg", on ? "bg-white/10" : "bg-gray-100 dark:bg-muted")}>
                              {id === "email" ? <Mail className="h-4 w-4 text-[#ea4335]" /> : <span className="flex -space-x-1"><Mail className="h-3.5 w-3.5 text-[#ea4335]" /><Linkedin className="h-3.5 w-3.5" style={{ color: on ? "#fff" : LI_BLUE }} /></span>}
                            </span>
                            <span className="min-w-0">
                              <span className="block text-[13px] font-semibold">{preset.title}</span>
                              <span className={cn("block text-[11px]", on ? "text-white/70 dark:text-background/70" : "text-gray-500")}>
                                {preset.desc}{id === "multi" && !liAccounts.length && !accountsLoading ? " · connect LinkedIn first" : ""}
                              </span>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                    <p className="mt-2 text-[11px] text-gray-500">Quill picks the steps and timing and writes every message for you.</p>
                  </div>
                  {mode === "review_first" && !writing && !unwritten ? (
                    <div className="space-y-2">
                      {timed.map((st, i) => (
                        <div key={i} className="rounded-xl border border-gray-200 bg-white px-3.5 py-3 dark:border-border dark:bg-card">
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-[11px] font-medium uppercase tracking-[0.06em] text-gray-400">
                              Step {i + 1} · {st.channel === "email" ? "Email" : "LinkedIn"} · {st.day === 0 ? "sent first" : `day ${st.day}`}
                            </p>
                            {st.channel === "email" ? (
                              <button type="button" onClick={() => setPreviewAt(i)} className="inline-flex items-center gap-1 text-[11px] font-medium text-gray-500 hover:text-gray-900">
                                <Eye className="h-3 w-3" /> Preview
                              </button>
                            ) : null}
                          </div>
                          {st.channel === "email" ? (
                            <>
                              <p className="mt-1 text-[13px] font-semibold text-gray-950 dark:text-foreground">{st.subject}</p>
                              <p className="mt-0.5 line-clamp-2 whitespace-pre-line text-xs text-gray-600 dark:text-muted-foreground">
                                {plainBody(st.body ?? "").replace("{personalized_line}", "✦ Quill's opener for each person")}
                              </p>
                            </>
                          ) : (
                            <p className="mt-1 line-clamp-2 text-xs text-gray-600 dark:text-muted-foreground">{st.text || "No note."}</p>
                          )}
                        </div>
                      ))}
                      <div className={cn("flex flex-wrap items-center justify-between gap-3 rounded-xl px-3.5 py-3", accepted ? "bg-[#eef8d0]" : "bg-amber-50 dark:bg-amber-950/30")}>
                        <p className={cn("text-xs", accepted ? "text-[#14331f]" : "text-amber-900 dark:text-amber-200")}>
                          {accepted
                            ? "Accepted. Quill writes each person's emails from this, and you approve the first batch before anything sends."
                            : "Happy with it? Accept to launch. Any edit asks you again."}
                        </p>
                        {accepted ? (
                          <button type="button" onClick={() => setAcceptedSig("")} className="text-xs font-medium text-[#3f6d12] hover:underline">Undo</button>
                        ) : (
                          <button type="button" onClick={() => setAcceptedSig(stepsSig)}
                            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-gray-950 px-3 text-xs font-semibold text-white hover:bg-gray-800 dark:bg-foreground dark:text-background">
                            <Check className="h-3.5 w-3.5" /> Accept sequence
                          </button>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-xl bg-[#f3f7ea] p-3 dark:bg-background/40">
                      <SequenceChips steps={steps} />
                      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-gray-500">
                        <span className="inline-flex items-center gap-1.5">
                          {writing ? (
                            "Quill is writing each message…"
                          ) : unwritten ? (
                            `${unwritten} step${unwritten === 1 ? "" : "s"} without a message yet.`
                          ) : (
                            <>
                              <Zap className="h-3 w-3 text-[#3f8f43]" /> Starts at step 1 right away, no approval. Any reply stops it.
                            </>
                          )}
                        </span>
                        <button type="button" onClick={() => setEditorOpen(true)} className="inline-flex items-center gap-1 font-medium text-[#3f6d12] hover:underline">
                          {unwritten && !writing ? "Write messages" : "Open sequence"} <ArrowRight className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  )}
                </Section>
              )}

              <Section n={3} title="Leads" subtitle="Scout finds people who match and adds them as the campaign runs." muted={building}>
                <div className="flex flex-wrap items-center gap-6 rounded-xl bg-gray-50 px-4 py-3 dark:bg-background/40">
                  <div className="flex -space-x-2">
                    {(preview?.sample ?? []).slice(0, 4).map((p, i) => (
                      <Initials key={i} name={[p.first_name, p.last_name].filter(Boolean).join(" ")} />
                    ))}
                    {people !== null && people > 4 ? (
                      <span className="flex h-8 min-w-8 items-center justify-center rounded-full bg-[#eef8d0] px-1.5 text-[10px] font-semibold text-[#3f6d12] ring-2 ring-white dark:ring-card">
                        +{people - 4 > 999 ? `${Math.round((people - 4) / 1000)}k` : people - 4}
                      </span>
                    ) : null}
                  </div>
                  <div>
                    <p className="text-xl font-semibold tabular-nums text-gray-950 dark:text-foreground">{people !== null ? people.toLocaleString() : "—"}</p>
                    <p className="text-[11px] text-gray-500">People match</p>
                  </div>
                  <div>
                    <p className="text-xl font-semibold tabular-nums text-[#3f6d12]">{budget.max_leads_per_day ?? "Auto"}</p>
                    <p className="text-[11px] text-gray-500">New per day</p>
                  </div>
                </div>
              </Section>

              <Section
                n={4}
                title={usesLinkedIn ? "Sender · email and LinkedIn" : "Sender · email"}
                subtitle="Relay sends from your accounts, within daily limits."
                muted={building}
                action={
                  <Link href={workspacePath(workspaceId, "/settings/integrations?from=setup")} target="_blank" rel="noopener noreferrer" className="inline-flex h-7 items-center gap-1 rounded-lg border border-gray-200 bg-white px-2.5 text-xs font-medium hover:bg-gray-50 dark:border-border dark:bg-card">
                    <Plus className="h-3 w-3" /> Add mailbox
                  </Link>
                }
              >
                <div className="space-y-2">
                  {mailboxesLoading ? <Loader2 className="h-4 w-4 animate-spin text-gray-400" /> : null}
                  {usable.map((m) => (
                    <SenderRow key={m.id} on={mailboxIds.includes(m.id)} onToggle={() => setMailboxIds((ids) => toggle(ids, m.id))}
                      icon={<Mail className="h-4 w-4 shrink-0 text-[#ea4335]" />} title={m.email_address} meta={`Connected · ${m.provider}`} />
                  ))}
                  {!mailboxesLoading && !usable.length ? (
                    <p className="rounded-xl bg-amber-50 px-3 py-2.5 text-xs text-amber-900">
                      No connected mailbox.{" "}
                      <Link className="font-semibold underline" href={workspacePath(workspaceId, "/settings/integrations?from=setup")} target="_blank" rel="noopener noreferrer">Connect Gmail, Outlook or SMTP</Link>
                    </p>
                  ) : null}
                  {usesLinkedIn ? (
                    accountsLoading ? null : liAccounts.length ? (
                      liAccounts.map((a) => (
                        <SenderRow key={a.id} on={linkedinIds.includes(a.id)} onToggle={() => setLinkedinIds((ids) => toggle(ids, a.id))}
                          icon={<span className="flex h-4 w-4 shrink-0 items-center justify-center rounded text-white" style={{ background: LI_BLUE }}><Linkedin className="h-2.5 w-2.5" /></span>}
                          title={`${a.profile_name || a.label || "LinkedIn account"} · LinkedIn`} meta="Connected · LinkedIn" />
                      ))
                    ) : (
                      <p className="rounded-xl bg-amber-50 px-3 py-2.5 text-xs text-amber-900">
                        No connected LinkedIn account.{" "}
                        <Link className="font-semibold underline" href={workspacePath(workspaceId, "/settings/integrations?from=setup")} target="_blank" rel="noopener noreferrer">Connect LinkedIn</Link>{" "}
                        or remove the LinkedIn steps.
                      </p>
                    )
                  ) : null}
                </div>
              </Section>

              <Section n={5} title="Launch · budget and limits" subtitle="Optional. Leave blank to run while you have credits." muted={building}>
                <BudgetFields value={budget} onChange={setBudget} />
                <div className="mt-4 space-y-1.5">
                  <Label htmlFor="campaign-name">Campaign name</Label>
                  <Input id="campaign-name" value={name} placeholder={icp ? `${icp.name} outbound` : "Autopilot campaign"} onChange={(e) => setName(e.target.value)} />
                </div>
                {icp ? <AudienceRulesCard workspaceId={workspaceId} icp={icp} className="mt-4" /> : null}
                <ExcludeListCard workspaceId={workspaceId} className="mt-4" />
              </Section>
            </div>
          </div>
        </div>

        {/* summary */}
        <aside className="lg:sticky lg:top-6 lg:self-start">
          <DarkCard className="p-4">
            <div className="flex items-center gap-2.5">
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#c8f04a]/20 text-[#c8f04a]"><Rocket className="h-4 w-4" /></span>
              <div>
                <p className="text-[13px] font-semibold">Launch summary</p>
                <p className="text-[11px] text-white/60">What happens when you launch</p>
              </div>
            </div>
            <dl className="mt-3 divide-y divide-white/10 rounded-xl border border-white/15 bg-white/[0.03] px-3">
              {summaryRows.map(([k, v]) => (
                <div key={k} className="flex items-start justify-between gap-3 py-2.5 text-xs">
                  <dt className="text-white/60">{k}</dt>
                  <dd className="text-right font-medium">{v}</dd>
                </div>
              ))}
            </dl>
            {credits !== null ? (
              <p className="mt-3 text-xs">
                <span className="font-mono text-[#c8f04a]">{formatCredits(credits)}</span> credits left
              </p>
            ) : null}
            <p className="mt-1 text-[11px] text-white/60">Credits are used per prospect found and written for. Sending is free.</p>
            <button type="button" disabled={!ready || !!launching} onClick={() => void submit(true)} className={cn(LIME_BTN, "mt-4 h-10 w-full")}>
              {launching === "launch" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Rocket className="h-4 w-4" />}
              {launching === "launch" ? "Launching…" : "Create & launch"}
            </button>
            {!ready && problems[0] ? <p className="mt-2 text-center text-[11px] text-amber-300">{problems[0]}</p> : null}
            <p className="mt-3 flex items-center gap-1.5 text-[11px] text-white/60"><Pause className="h-3 w-3" /> Pause or stop any time from Live.</p>
          </DarkCard>
        </aside>
      </div>

      <SetupFooter onBack={onBack} backLabel={backLabel} hint="Last step">
        <button type="button" className={GHOST_BTN} disabled={!draftReady || !!launching} onClick={() => void submit(false)}
          title={mailboxIds.length ? undefined : "Saves without a mailbox; connect one before you launch."}>
          {launching === "draft" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
          Save as draft
        </button>
        <button type="button" className={LIME_BTN} disabled={!ready || !!launching} onClick={() => void submit(true)}>
          Create &amp; launch <Rocket className="h-3.5 w-3.5" />
        </button>
      </SetupFooter>

      <SequenceEditor
        open={editorOpen}
        onClose={() => setEditorOpen(false)}
        title={title}
        steps={steps}
        onChange={setSteps}
        selected={selected}
        onSelect={setSelected}
        writing={writing}
        onWriteMissing={() => (manual ? undefined : void writeCopy(steps))}
        onRewrite={(i) => (manual ? undefined : void writeCopy(steps, [i]))}
        noAi={manual}
        mailboxLabel={mailboxLabel}
        linkedinLabel={linkedinLabel}
      />

      <EmailPreviewDialog open={previewAt !== null} onClose={() => setPreviewAt(null)} steps={timed} start={previewAt ?? 0}
        fromEmail={usable.find((m) => mailboxIds.includes(m.id))?.email_address ?? ""} fromName={usable.find((m) => mailboxIds.includes(m.id))?.display_name || "You"} />

      {built ? (
        <LiveModal
          workspaceId={workspaceId}
          campaign={built.campaign}
          people={people}
          emails={emails}
          liCount={liCount}
          days={timed.at(-1)?.day ?? 0}
          mode={mode}
        />
      ) : null}
    </div>
  );
}

function LiveModal({ workspaceId, campaign, people, emails, liCount, days, mode }: {
  workspaceId: string;
  campaign: Campaign;
  people: number | null;
  emails: number;
  liCount: number;
  days: number;
  mode: CampaignMode;
}) {
  const stats: [ReactNode, string, string][] = [
    [<span key="p" className="text-gray-500"><Square className="h-3.5 w-3.5" /></span>, people !== null ? people.toLocaleString() : "—", "People match"],
    [<Mail key="e" className="h-3.5 w-3.5 text-[#ea4335]" />, String(emails), `Email${emails === 1 ? "" : "s"} each`],
    [<Linkedin key="l" className="h-3.5 w-3.5" style={{ color: LI_BLUE }} />, String(liCount), "LinkedIn touches"],
  ];
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-gray-950/40 p-4 backdrop-blur-[2px]">
      <div className="w-full max-w-md rounded-3xl bg-white p-6 text-center shadow-2xl dark:bg-card">
        <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-[#eef8d0] ring-8 ring-[#f6fbe6]">
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#1d4a27] text-[#c8f04a]"><Check className="h-4 w-4" strokeWidth={3} /></span>
        </span>
        <h2 className="mt-5 text-2xl font-semibold tracking-tight text-gray-950 dark:text-foreground">Your campaign is live</h2>
        <p className="mt-1 text-sm text-gray-500">{campaign.name} launched.</p>
        <p className="text-xs text-gray-400">
          {mode === "review_first"
            ? "Quill drafts the first batch for you to approve."
            : mode === "manual"
              ? "Scout is finding people. Write and send their emails from Sequences."
              : "Step 1 goes out in the next window, Mon–Fri, 9 AM–5 PM."}{" "}
          Runs over {days} days per person.
        </p>
        <div className="mt-5 grid grid-cols-3 gap-2">
          {stats.map(([icon, v, k]) => (
            <div key={k} className="rounded-2xl border border-gray-200 p-3 text-left dark:border-border">
              {icon}
              <p className="mt-2 text-xl font-semibold tabular-nums text-gray-950 dark:text-foreground">{v}</p>
              <p className="text-[11px] text-gray-500">{k}</p>
            </div>
          ))}
        </div>
        <div className="mt-5 grid grid-cols-2 gap-2">
          <Link href={workspacePath(workspaceId, mode === "autopilot" ? "/live" : "/sequences")} className={cn(GHOST_BTN, "h-10 rounded-full")}>
            {mode === "autopilot" ? "Go to Live" : "Go to Sequences"}
          </Link>
          <Link href={workspacePath(workspaceId, `/autopilot/${campaign.id}`)} className={cn(LIME_BTN, "h-10 rounded-full")}>
            View campaign <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </div>
    </div>
  );
}
