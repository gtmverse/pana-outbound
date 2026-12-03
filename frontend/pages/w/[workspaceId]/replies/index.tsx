/**
 * Echo's inbox: every reply the team received, what Echo made of it, and drafts
 * waiting for approval.
 */
import { useState, type ReactElement } from "react";
import Head from "next/head";
import Link from "next/link";
import useSWR from "swr";
import { ArrowUpRight, Check, ChevronDown, Inbox, Reply, Search, SlidersHorizontal, X } from "lucide-react";
import MainLayout from "@/components/main-layout";
import { SectionLoader } from "@/components/ui/loader";
import { ReplyDecision } from "@/components/outbound/agent";
import { AGENTS, AgentAvatar } from "@/components/outbound/agents";
import { Button } from "@/components/ui/button";
import { pageTitle } from "@/lib/brand";
import { cn } from "@/lib/utils";
import { useWorkspaceId } from "@/lib/useWorkspaceId";
import { workspacePath } from "@/lib/workspacePath";
import { HOT_INTENTS, INTENT_LABEL, outbound, type ReplyIntent, type TriagedReply } from "@/lib/outbound";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

type View = "all" | "approval" | "hot" | "answered";

const VIEWS: { key: View; label: string; match: (r: TriagedReply) => boolean }[] = [
  { key: "all", label: "All", match: () => true },
  { key: "approval", label: "Needs approval", match: (r) => r.action === "draft_ready" },
  { key: "hot", label: "Hot", match: (r) => Boolean(r.intent && HOT_INTENTS.includes(r.intent as ReplyIntent)) },
  { key: "answered", label: "Answered by Echo", match: (r) => r.action === "auto_replied" || r.action === "sent" },
];

const INTENT_DOT: Partial<Record<ReplyIntent, string>> = {
  interested: "bg-emerald-500",
  meeting: "bg-indigo-500",
  question: "bg-sky-500",
  referral: "bg-violet-500",
  objection: "bg-amber-500",
  not_interested: "bg-gray-400",
  out_of_office: "bg-gray-300",
  unsubscribe: "bg-red-400",
  auto_reply: "bg-gray-300",
  other: "bg-gray-300",
};

const INTENT_ORDER: ReplyIntent[] = [
  "interested",
  "meeting",
  "question",
  "referral",
  "objection",
  "not_interested",
  "out_of_office",
  "unsubscribe",
  "auto_reply",
  "other",
];

function RepliesPage() {
  const workspaceId = useWorkspaceId() as string | undefined;
  const [view, setView] = useState<View>("all");
  const [intent, setIntent] = useState<ReplyIntent | "">("");
  const [query, setQuery] = useState("");

  // One list; views, intent and search filter it here so they combine freely.
  const { data: all, isLoading, mutate } = useSWR<TriagedReply[]>(
    workspaceId ? ["outbound-replies", workspaceId, "all"] : null,
    () => outbound.listReplies(workspaceId as string, {}),
    { shouldRetryOnError: false, refreshInterval: 30000 },
  );
  const everything = all ?? [];
  const inView = everything.filter(VIEWS.find((v) => v.key === view)!.match);
  const q = query.trim().toLowerCase();
  const replies = inView.filter(
    (r) =>
      (!intent || r.intent === intent) &&
      (!q ||
        [r.lead?.name, r.lead?.email, r.lead?.company, r.lead?.title, r.summary, r.snippet, r.campaign?.name]
          .filter(Boolean)
          .some((v) => String(v).toLowerCase().includes(q))),
  );
  const intentCounts = INTENT_ORDER.map((k) => ({ key: k, n: inView.filter((r) => r.intent === k).length })).filter(
    (x) => x.n > 0 || x.key === intent,
  );
  const filtered = view !== "all" || Boolean(intent) || Boolean(q);
  const echo = AGENTS.echo;

  const refresh = () => {
    mutate();
  };

  return (
    <>
      <Head>
        <title>{pageTitle("Replies")}</title>
      </Head>
      <div className="min-h-full bg-[#fbfbfc] dark:bg-background">
        <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-8">
          {/* Intro */}
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="max-w-2xl">
              <div className="flex items-center gap-2.5">
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 via-violet-500 to-fuchsia-500 text-white shadow-sm">
                  <Inbox className="h-4 w-4" />
                </span>
                <h1 className="text-xl font-semibold tracking-tight text-gray-950 dark:text-foreground sm:text-2xl">
                  Replies
                </h1>
              </div>
              <div className="mt-3 flex items-start gap-2.5">
                <AgentAvatar id="echo" size="sm" working />
                <p className="text-sm leading-relaxed text-muted-foreground">
                  <span className={cn("font-semibold", echo.text)}>Echo</span> reads every reply, sorts it and answers
                  or drafts a response. Drafts wait here for your approval.
                </p>
              </div>
            </div>
            {workspaceId ? (
              <Button asChild variant="outline" size="sm" className="gap-1.5 bg-white dark:bg-card">
                <Link href={workspacePath(workspaceId, "/email-campaigns/inbox")}>
                  Open full inbox <ArrowUpRight className="h-3.5 w-3.5" />
                </Link>
              </Button>
            ) : null}
          </div>

          {/* Filters */}
          <div className="mt-6 flex flex-wrap items-center gap-3">
            <div
              role="tablist"
              aria-label="Filter replies"
              className="inline-flex rounded-xl border border-gray-200/80 bg-white p-1 shadow-sm dark:border-border dark:bg-card"
            >
              {VIEWS.map((v) => {
                const n = everything.filter(v.match).length;
                const active = view === v.key;
                return (
                  <button
                    key={v.key}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setView(v.key)}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-all",
                      active
                        ? "bg-gray-900 text-white shadow-sm dark:bg-white dark:text-gray-900"
                        : "text-gray-600 hover:bg-gray-50 hover:text-gray-950 dark:text-muted-foreground dark:hover:bg-muted",
                    )}
                  >
                    {v.key === "approval" && n > 0 ? (
                      <span className={cn("h-1.5 w-1.5 rounded-full", active ? "bg-amber-300" : "bg-amber-500")} />
                    ) : null}
                    {v.label}
                    <span
                      className={cn(
                        "min-w-[18px] rounded-full px-1.5 text-[10px] tabular-nums",
                        active ? "bg-white/15 text-white dark:bg-gray-900/10 dark:text-gray-900" : "bg-gray-100 text-gray-500 dark:bg-muted",
                      )}
                    >
                      {all ? n : "–"}
                    </span>
                  </button>
                );
              })}
            </div>

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  className={cn(
                    "inline-flex h-9 items-center gap-2 rounded-xl border bg-white px-3 text-xs font-medium shadow-sm transition-colors hover:bg-gray-50 dark:bg-card dark:hover:bg-muted",
                    intent ? "border-primary/40 text-gray-950 dark:text-foreground" : "border-gray-200/80 text-gray-600 dark:border-border",
                  )}
                >
                  {intent ? (
                    <span className={cn("h-2 w-2 rounded-full", INTENT_DOT[intent] ?? "bg-gray-300")} />
                  ) : (
                    <SlidersHorizontal className="h-3.5 w-3.5" />
                  )}
                  {intent ? INTENT_LABEL[intent] : "Any intent"}
                  <ChevronDown className="h-3.5 w-3.5 text-gray-400" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-56 rounded-xl p-1.5">
                <DropdownMenuItem onSelect={() => setIntent("")} className="flex items-center gap-2 rounded-lg text-xs">
                  <span className="h-2 w-2 rounded-full border border-gray-300" />
                  Any intent
                  {!intent ? <Check className="ml-auto h-3.5 w-3.5 text-primary" /> : null}
                </DropdownMenuItem>
                {intentCounts.length ? <div className="my-1 h-px bg-gray-100 dark:bg-border" /> : null}
                {intentCounts.map(({ key, n }) => (
                  <DropdownMenuItem key={key} onSelect={() => setIntent(key)} className="flex items-center gap-2 rounded-lg text-xs">
                    <span className={cn("h-2 w-2 rounded-full", INTENT_DOT[key] ?? "bg-gray-300")} />
                    {INTENT_LABEL[key]}
                    <span className="ml-auto tabular-nums text-gray-400">{n}</span>
                    {intent === key ? <Check className="h-3.5 w-3.5 text-primary" /> : null}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>

            <div className="relative ml-auto w-full sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search name, company or reply…"
                className="h-9 w-full rounded-xl border border-gray-200/80 bg-white pl-8 pr-3 text-xs shadow-sm outline-none transition-shadow placeholder:text-gray-400 focus:border-primary/40 focus:ring-4 focus:ring-primary/10 dark:border-border dark:bg-card"
              />
            </div>
          </div>

          {filtered ? (
            <div className="mt-2.5 flex items-center gap-2 text-xs text-muted-foreground">
              Showing {replies.length} of {everything.length}
              <button
                type="button"
                onClick={() => {
                  setView("all");
                  setIntent("");
                  setQuery("");
                }}
                className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium text-primary hover:bg-primary/10"
              >
                <X className="h-3 w-3" /> Clear filters
              </button>
            </div>
          ) : null}

          {/* List */}
          <div className="mt-3 rounded-2xl border border-gray-200/80 bg-white px-5 shadow-sm dark:border-border dark:bg-card">
            {!workspaceId || isLoading ? (
              <div className="py-10">
                <SectionLoader />
              </div>
            ) : replies.length === 0 ? (
              <div className="flex flex-col items-center py-12 text-center">
                <AgentAvatar id="echo" size="lg" />
                <p className="mt-3 text-sm font-medium text-gray-900 dark:text-foreground">
                  {!filtered ? "No replies yet" : "No replies match these filters"}
                </p>
                <p className="mt-1 max-w-sm text-xs text-muted-foreground">
                  {!filtered
                    ? "Echo is watching the inbox. When prospects answer, their replies show up here."
                    : "Try another view or intent, or clear the filters."}
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-gray-100 dark:divide-border">
                {replies.map((r) => (
                  <ReplyDecision
                    key={r.id}
                    workspaceId={workspaceId}
                    id={r.id}
                    name={r.lead?.name || r.lead?.email || "Unknown"}
                    subtitle={[r.lead?.title, r.lead?.company].filter(Boolean).join(" at ")}
                    intent={r.intent}
                    summary={r.summary}
                    action={r.action}
                    draft={r.draft}
                    sentBody={r.sent_body}
                    receivedAt={r.received_at}
                    error={r.error}
                    onChanged={refresh}
                    extra={
                      <div className="mt-2 space-y-2">
                        {r.snippet ? (
                          <blockquote className="rounded-xl border-l-2 border-pink-200 bg-gray-50/70 px-3 py-2 text-sm italic text-gray-600 dark:border-pink-900/50 dark:bg-muted/30 dark:text-muted-foreground">
                            {r.snippet}
                          </blockquote>
                        ) : null}
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-400">
                          <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium", echo.tint, echo.text)}>
                            <AgentAvatar id="echo" size="xs" /> Handled by Echo
                          </span>
                          {r.campaign ? (
                            <Link
                              className="hover:text-gray-700 hover:underline"
                              href={workspacePath(workspaceId, `/autopilot/${r.campaign.id}`)}
                            >
                              Segment: {r.campaign.name}
                            </Link>
                          ) : null}
                          {r.lead?.slug ? (
                            <Link
                              className="inline-flex items-center gap-1 rounded-full bg-gray-900 px-2.5 py-0.5 font-medium text-white hover:bg-gray-700 dark:bg-white dark:text-gray-900"
                              href={`${workspacePath(workspaceId, `/leads/${r.lead.slug}`)}?tab=emails`}
                            >
                              <Reply className="h-3 w-3" /> Reply
                            </Link>
                          ) : null}
                          {r.thread_id ? (
                            <Link
                              className="hover:text-gray-700 hover:underline"
                              href={`${workspacePath(workspaceId, "/email-campaigns/inbox")}?thread=${encodeURIComponent(r.thread_id)}`}
                            >
                              View thread
                            </Link>
                          ) : null}
                        </div>
                      </div>
                    }
                  />
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </>
  );
}

RepliesPage.getLayout = function getLayout(page: ReactElement) {
  return <MainLayout>{page}</MainLayout>;
};

export default RepliesPage;
