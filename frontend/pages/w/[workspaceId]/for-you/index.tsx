/**
 * For you: everything the team of agents can't do without a person.
 * Blockers, reply drafts to approve, hot prospects to follow up, segments
 * that need a decision, and your tasks.
 */
import { useState, type ReactElement, type ReactNode } from "react";
import Head from "next/head";
import Link from "next/link";
import toast from "react-hot-toast";
import { ArrowRight, Check, CircleAlert, Inbox, Loader2 } from "lucide-react";
import MainLayout from "@/components/main-layout";
import { SectionLoader } from "@/components/ui/loader";
import { AddCreditsCard, ConnectMailboxCard, IntentBadge, ReplyDecision } from "@/components/outbound/agent";
import { AGENTS, AgentAvatar, AgentStack, type AgentId } from "@/components/outbound/agents";
import apiClient from "@/lib/apiClient";
import { pageTitle } from "@/lib/brand";
import { cn } from "@/lib/utils";
import { useForYou, type ForYouTask } from "@/lib/useForYou";
import { useWorkspaceId } from "@/lib/useWorkspaceId";
import { workspacePath } from "@/lib/workspacePath";

function ago(iso: string | null | undefined): string {
  if (!iso) return "";
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  return `${days} days ago`;
}

function dueLabel(t: ForYouTask): string {
  if (!t.due_date) return "No due date";
  const d = new Date(t.due_date);
  if (t.is_overdue) return `Overdue · ${d.toLocaleDateString(undefined, { day: "numeric", month: "short" })}`;
  if (t.bucket === "current") return "Due today";
  return `Due ${d.toLocaleDateString(undefined, { day: "numeric", month: "short" })}`;
}

function Section({
  id,
  agent,
  title,
  hint,
  count,
  children,
}: {
  id: string;
  agent?: AgentId;
  title: string;
  hint: string;
  count: number;
  children: ReactNode;
}) {
  return (
    <section id={id} className="scroll-mt-6">
      <div className="mb-2.5 flex items-end justify-between gap-3">
        <div className="flex items-center gap-2.5">
          {agent ? <AgentAvatar id={agent} size="sm" /> : null}
          <div>
            <h2 className="flex items-center gap-2 text-sm font-semibold text-gray-950 dark:text-foreground">
              {title}
              <span className="rounded-full bg-gray-100 px-1.5 text-[10px] font-medium tabular-nums text-gray-500 dark:bg-muted">
                {count}
              </span>
            </h2>
            <p className="text-xs text-muted-foreground">{hint}</p>
          </div>
        </div>
      </div>
      {children}
    </section>
  );
}

const card = "rounded-2xl border border-gray-200/80 bg-white shadow-sm dark:border-border dark:bg-card";

function TaskRow({ t, workspaceId, onDone }: { t: ForYouTask; workspaceId: string; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const done = async () => {
    if (!t.lead?.id) return;
    setBusy(true);
    try {
      await apiClient.fetch(`/v1/${workspaceId}/leads/${t.lead.id}/tasks/${t.id}/`, {
        method: "PATCH",
        body: JSON.stringify({ status: "DONE" }),
      });
      toast.success("Task completed");
      onDone();
    } catch {
      toast.error("Couldn't complete the task. Try again.");
    } finally {
      setBusy(false);
    }
  };
  const leadHref = t.lead ? workspacePath(workspaceId, `/leads/${t.lead.slug || t.lead.id}?tab=tasks`) : null;
  return (
    <li className="flex items-start gap-3 px-4 py-3">
      <button
        type="button"
        onClick={() => void done()}
        disabled={busy || !t.lead?.id}
        title="Mark as done"
        className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border border-gray-300 text-transparent transition-colors hover:border-primary hover:text-primary disabled:opacity-50 dark:border-border"
      >
        {busy ? <Loader2 className="h-3 w-3 animate-spin text-gray-400" /> : <Check className="h-3 w-3" />}
      </button>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-gray-900 dark:text-foreground">{t.title}</p>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
          <span className={cn(t.is_overdue && "font-medium text-red-600", t.bucket === "current" && !t.is_overdue && "font-medium text-amber-700")}>
            {dueLabel(t)}
          </span>
          {leadHref ? (
            <Link href={leadHref} className="hover:text-gray-800 hover:underline">
              {t.lead?.name || t.lead_name}
              {t.lead?.company ? ` · ${t.lead.company}` : ""}
            </Link>
          ) : null}
        </p>
      </div>
      {t.priority ? (
        <span className="shrink-0 rounded-full bg-gray-100 px-2 py-0.5 text-[10px] font-medium uppercase text-gray-500 dark:bg-muted">
          {t.priority.toLowerCase()}
        </span>
      ) : null}
    </li>
  );
}

function ForYouPage() {
  const workspaceId = useWorkspaceId() as string | undefined;
  const data = useForYou(workspaceId);

  if (!workspaceId || data.loading) return <SectionLoader />;

  const sections = [
    { id: "blockers", label: "Blockers", n: data.blocker ? 1 : 0 },
    { id: "approvals", label: "To approve", n: data.drafts.length },
    { id: "follow-ups", label: "Follow up", n: data.followUps.length },
    { id: "segments", label: "Segments", n: data.segments.length },
    { id: "tasks", label: "Tasks", n: data.tasks.length },
  ];
  const nothing = sections.every((s) => s.n === 0);

  return (
    <>
      <Head>
        <title>{pageTitle("For you")}</title>
      </Head>
      <div className="min-h-full bg-[#fbfbfc] dark:bg-background">
        <div className="mx-auto w-full max-w-5xl px-4 py-8 sm:px-8">
          {/* Intro */}
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="max-w-2xl">
              <div className="flex items-center gap-2.5">
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 via-violet-500 to-fuchsia-500 text-white shadow-sm">
                  <Inbox className="h-4 w-4" />
                </span>
                <h1 className="text-xl font-semibold tracking-tight text-gray-950 dark:text-foreground sm:text-2xl">For you</h1>
              </div>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                Everything the team can&apos;t do without you, in one place.
              </p>
            </div>
            <AgentStack size="sm" />
          </div>

          {/* Summary chips */}
          {!nothing ? (
            <div className="mt-5 flex flex-wrap gap-1.5">
              {sections
                .filter((s) => s.n > 0)
                .map((s) => (
                  <a
                    key={s.id}
                    href={`#${s.id}`}
                    className="inline-flex items-center gap-1.5 rounded-full border border-gray-200/80 bg-white px-3 py-1 text-xs font-medium text-gray-700 shadow-sm transition-colors hover:border-gray-300 dark:border-border dark:bg-card dark:text-foreground"
                  >
                    {s.label}
                    <span className="rounded-full bg-gray-900 px-1.5 text-[10px] tabular-nums text-white dark:bg-white dark:text-gray-900">{s.n}</span>
                  </a>
                ))}
            </div>
          ) : null}

          {nothing ? (
            <div className={cn(card, "mt-8 flex flex-col items-center px-6 py-16 text-center")}>
              <AgentStack size="sm" />
              <p className="mt-4 text-base font-semibold text-gray-950 dark:text-foreground">You&apos;re all caught up</p>
              <p className="mt-1 max-w-md text-sm text-muted-foreground">
                The team is prospecting, writing and answering on its own. Anything that needs a decision from you will show up here.
              </p>
              <Link
                href={workspacePath(workspaceId, "/home")}
                className="mt-5 inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
              >
                See what the team is doing <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          ) : (
            <div className="mt-8 space-y-8">
              {data.blocker ? (
                <Section
                  id="blockers"
                  agent="relay"
                  title="Blocking the team"
                  hint="Relay can't send until this is sorted."
                  count={1}
                >
                  {data.blocker === "mailbox" ? <ConnectMailboxCard workspaceId={workspaceId} /> : <AddCreditsCard workspaceId={workspaceId} />}
                </Section>
              ) : null}

              {data.drafts.length ? (
                <Section
                  id="approvals"
                  agent="echo"
                  title="Replies waiting for your approval"
                  hint="Echo drafted these answers. Send, edit or dismiss them."
                  count={data.drafts.length}
                >
                  <div className={cn(card, "px-5")}>
                    <ul className="divide-y divide-gray-100 dark:divide-border">
                      {data.drafts.map((r) => (
                        <ReplyDecision
                          key={r.id}
                          workspaceId={workspaceId}
                          id={r.id}
                          name={r.lead?.name || r.lead?.email || "Prospect"}
                          subtitle={[r.lead?.title, r.lead?.company].filter(Boolean).join(" at ")}
                          intent={r.intent}
                          summary={r.summary}
                          action={r.action}
                          draft={r.draft}
                          receivedAt={r.received_at}
                          error={r.error}
                          onChanged={data.refresh}
                          extra={
                            r.snippet ? (
                              <blockquote className="mt-2 rounded-xl border-l-2 border-pink-200 bg-gray-50/70 px-3 py-2 text-sm italic text-gray-600 dark:border-pink-900/50 dark:bg-muted/30 dark:text-muted-foreground">
                                {r.snippet}
                              </blockquote>
                            ) : null
                          }
                        />
                      ))}
                    </ul>
                  </div>
                </Section>
              ) : null}

              {data.followUps.length ? (
                <Section
                  id="follow-ups"
                  agent="echo"
                  title="Hot prospects to follow up"
                  hint="Echo answered these more than two days ago and no meeting is booked yet."
                  count={data.followUps.length}
                >
                  <ul className={cn(card, "divide-y divide-gray-100 dark:divide-border")}>
                    {data.followUps.map((r) => {
                      const href = r.lead?.slug
                        ? `${workspacePath(workspaceId, `/leads/${r.lead.slug}`)}?tab=emails`
                        : workspacePath(workspaceId, "/replies");
                      return (
                        <li key={r.id}>
                          <Link href={href} className="group flex items-center gap-3 px-4 py-3 transition-colors hover:bg-gray-50/70 dark:hover:bg-muted/30">
                            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gray-900 text-[11px] font-semibold text-white dark:bg-white dark:text-gray-900">
                              {(r.lead?.name || r.lead?.email || "?")
                                .split(" ")
                                .slice(0, 2)
                                .map((p) => p[0]?.toUpperCase())
                                .join("")}
                            </span>
                            <div className="min-w-0 flex-1">
                              <p className="flex flex-wrap items-center gap-2 text-sm">
                                <span className="font-medium text-gray-950 dark:text-foreground">{r.lead?.name || r.lead?.email}</span>
                                {r.intent ? <IntentBadge intent={r.intent} /> : null}
                              </p>
                              <p className="truncate text-xs text-muted-foreground">
                                {r.summary || r.snippet} · replied {ago(r.received_at)}
                              </p>
                            </div>
                            <span className="shrink-0 text-xs font-medium text-primary group-hover:underline">Write follow-up</span>
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                </Section>
              ) : null}

              {data.segments.length ? (
                <Section
                  id="segments"
                  agent="atlas"
                  title="Segments that need you"
                  hint="Atlas paused these and needs a decision before it can continue."
                  count={data.segments.length}
                >
                  <div className="space-y-2.5">
                    {data.segments.map((s) => (
                      <div
                        key={s.campaign_id}
                        className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50/60 p-4 dark:border-amber-900/50 dark:bg-amber-950/20"
                      >
                        <CircleAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                        <div className="min-w-0 flex-1 text-sm">
                          <p className="font-medium text-gray-900 dark:text-foreground">&ldquo;{s.name}&rdquo; is paused</p>
                          <p className="text-gray-600 dark:text-muted-foreground">{s.pause_reason}</p>
                        </div>
                        <Link
                          href={workspacePath(workspaceId, `/autopilot/${s.campaign_id}`)}
                          className="shrink-0 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50 dark:border-border dark:bg-card dark:text-foreground"
                        >
                          Open
                        </Link>
                      </div>
                    ))}
                  </div>
                </Section>
              ) : null}

              {data.tasks.length ? (
                <Section
                  id="tasks"
                  title="Your tasks"
                  hint={
                    data.tasksDue
                      ? `${data.tasksDue} due today or overdue. Tick one off when it's done.`
                      : "Open tasks assigned to you. Tick one off when it's done."
                  }
                  count={data.tasksTotal}
                >
                  <ul className={cn(card, "divide-y divide-gray-100 dark:divide-border")}>
                    {data.tasks.map((t) => (
                      <TaskRow key={t.id} t={t} workspaceId={workspaceId} onDone={() => void data.mutateTasks()} />
                    ))}
                  </ul>
                  {data.tasksTotal > data.tasks.length ? (
                    <Link
                      href={`${workspacePath(workspaceId, "/leads")}?segment=tasks`}
                      className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                    >
                      All {data.tasksTotal} tasks <ArrowRight className="h-3 w-3" />
                    </Link>
                  ) : null}
                </Section>
              ) : null}
            </div>
          )}

          <p className="mt-10 flex items-center justify-center gap-1.5 text-[11px] text-gray-400">
            <AgentAvatar id="atlas" size="xs" />
            <span className={AGENTS.atlas.text}>Atlas</span> keeps this list up to date every 30 seconds.
          </p>
        </div>
      </div>
    </>
  );
}

ForYouPage.getLayout = function getLayout(page: ReactElement) {
  return <MainLayout>{page}</MainLayout>;
};

export default ForYouPage;
