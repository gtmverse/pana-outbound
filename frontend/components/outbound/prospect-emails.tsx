/**
 * Prospect → Emails tab: the full thread between the team and one prospect.
 * Sequence emails (written by Quill, sent by Relay), their replies, Echo's
 * answers, and the next scheduled step.
 */
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import useSWR from "swr";
import toast from "react-hot-toast";
import { CalendarClock, ChevronDown, Eye, Globe, Loader2, Mail, MailWarning, MessageSquare, PenSquare, Reply, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { workspacePath } from "@/lib/workspacePath";
import { errorMessage, outbound, type ProspectEmail, type ProspectEmails as ProspectEmailsData, type UpcomingEmail, type DraftedSequence, type CompanyResearch } from "@/lib/outbound";
import { IntentBadge } from "@/components/outbound/agent";
import { AGENTS, AgentAvatar } from "@/components/outbound/agents";
import { useAccess } from "@/lib/permissions";

function htmlToText(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>\s*<p[^>]*>/gi, "\n\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#39;|&rsquo;/g, "’")
    .replace(/&quot;/g, '"')
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function when(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  return d.toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
}

function relative(iso: string): string {
  const diff = new Date(iso).getTime() - Date.now();
  const abs = Math.abs(diff) / 1000;
  const unit = abs < 3600 ? [Math.round(abs / 60), "minute"] : abs < 86400 ? [Math.round(abs / 3600), "hour"] : [Math.round(abs / 86400), "day"];
  const [n, u] = unit as [number, string];
  const label = `${n} ${u}${n === 1 ? "" : "s"}`;
  return diff >= 0 ? `in ${label}` : `${label} ago`;
}

function initials(email: string): string {
  const name = email.split("@")[0] || "?";
  return name
    .split(/[._-]/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("");
}

function StatusPill({ m }: { m: ProspectEmail }) {
  if (m.bounced) return <Pill tone="bg-red-50 text-red-700 dark:bg-red-950/30 dark:text-red-300" icon={MailWarning} label="Bounced" />;
  if (m.status === "failed") return <Pill tone="bg-red-50 text-red-700 dark:bg-red-950/30 dark:text-red-300" icon={MailWarning} label="Failed" />;
  if (m.status === "queued") return <Pill tone="bg-gray-100 text-gray-600 dark:bg-muted" icon={Mail} label="Queued" />;
  if (m.opened_at) return <Pill tone="bg-sky-50 text-sky-700 dark:bg-sky-950/30 dark:text-sky-300" icon={Eye} label="Opened" />;
  return <Pill tone="bg-emerald-50 text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300" icon={Mail} label="Sent" />;
}

function Pill({ tone, icon: Icon, label }: { tone: string; icon: typeof Mail; label: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium", tone)}>
      <Icon className="h-3 w-3" />
      {label}
    </span>
  );
}

function MessageCard({
  m,
  defaultOpen,
  prospectName,
  onReply,
}: {
  m: ProspectEmail;
  defaultOpen: boolean;
  prospectName: string;
  onReply?: () => void;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const body = m.body_html ? htmlToText(m.body_html) : m.body_text;
  const incoming = m.direction === "in";
  const preview = body.replace(/\s+/g, " ").slice(0, 160);

  return (
    <li className={cn("relative flex gap-3", incoming && "sm:pl-10")}>
      {/* Who */}
      {incoming ? (
        <span className="z-10 mt-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gray-900 text-xs font-semibold text-white ring-4 ring-[#fbfbfc] dark:bg-white dark:text-gray-900 dark:ring-background">
          {initials(m.from)}
        </span>
      ) : m.kind === "manual" ? (
        <span className="z-10 mt-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-semibold text-white ring-4 ring-[#fbfbfc] dark:ring-background">
          {(m.author || "You").slice(0, 1).toUpperCase()}
        </span>
      ) : (
        <AgentAvatar id={m.kind === "agent_reply" ? "echo" : "quill"} size="md" className="z-10 mt-1 rounded-full ring-4 ring-[#fbfbfc] dark:ring-background" />
      )}

      <div
        className={cn(
          "min-w-0 flex-1 overflow-hidden rounded-2xl border bg-white shadow-sm dark:bg-card",
          incoming ? "border-gray-900/10 dark:border-white/15" : "border-gray-200/80 dark:border-border",
        )}
      >
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="flex w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-gray-50/60 dark:hover:bg-muted/30"
        >
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              {incoming ? (
                <>
                  <span className="font-semibold text-gray-950 dark:text-foreground">{prospectName} replied</span>
                  {m.intent ? <IntentBadge intent={m.intent} /> : null}
                </>
              ) : m.kind === "manual" ? (
                <>
                  <span className="font-semibold text-gray-950 dark:text-foreground">{m.author || "You"} wrote</span>
                  {m.new_thread ? (
                    <span className="rounded-md bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold text-primary">New email</span>
                  ) : null}
                </>
              ) : m.kind === "agent_reply" ? (
                <>
                  <span className={cn("font-semibold", AGENTS.echo.text)}>Echo answered</span>
                  <span className="text-gray-400">· sent by Relay</span>
                </>
              ) : (
                <>
                  {m.step ? (
                    <span className="rounded-md bg-gray-900 px-1.5 py-0.5 text-[10px] font-semibold text-white dark:bg-white dark:text-gray-900">
                      Step {m.step}
                    </span>
                  ) : null}
                  <span className={cn("font-semibold", AGENTS.quill.text)}>Written by Quill</span>
                  <span className="text-gray-400">· sent by Relay</span>
                </>
              )}
              <span className="ml-auto flex items-center gap-2 text-gray-400">
                {!incoming ? <StatusPill m={m} /> : null}
                {when(m.at)}
              </span>
            </div>
            {m.subject ? (
              <p className="mt-1 truncate text-sm font-semibold text-gray-950 dark:text-foreground">{m.subject}</p>
            ) : null}
            {!open ? <p className="mt-0.5 truncate text-xs text-muted-foreground">{preview}</p> : null}
          </div>
          <ChevronDown className={cn("mt-1 h-4 w-4 shrink-0 text-gray-400 transition-transform", open && "rotate-180")} />
        </button>

        {open ? (
          <div className="border-t border-gray-100 px-4 pb-4 pt-3 dark:border-border">
            <p className="mb-3 text-[11px] text-gray-400">
              {incoming ? `From ${m.from}` : `From ${m.from || "your mailbox"} to ${m.to}`}
            </p>
            <div className="whitespace-pre-line text-sm leading-relaxed text-gray-800 dark:text-foreground">{body || "(empty)"}</div>
            {incoming && m.summary ? (
              <div className="mt-3 flex items-start gap-2 rounded-xl bg-pink-50/60 px-3 py-2 text-xs text-gray-700 dark:bg-pink-950/20 dark:text-foreground">
                <AgentAvatar id="echo" size="xs" className="mt-0.5" />
                <span>
                  <span className={cn("font-semibold", AGENTS.echo.text)}>Echo&apos;s read: </span>
                  {m.summary}
                </span>
              </div>
            ) : null}
            {m.error ? <p className="mt-3 text-xs text-red-600">{m.error}</p> : null}
            {incoming && onReply ? (
              <Button size="sm" variant="outline" className="mt-3 gap-1.5" onClick={onReply}>
                <Reply className="h-3.5 w-3.5" /> Reply
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>
    </li>
  );
}

/** The next email in line: already written, waiting for its send time. */
/** "10:15 AM their time (New York)" for a send timed to the prospect's hours. */
function theirTime(iso: string, zone: string): string {
  try {
    const t = new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit", timeZone: zone });
    const place = zone.split("/").pop()?.replace(/_/g, " ") ?? zone;
    return `${t} their time (${place})`;
  } catch {
    return "";
  }
}

function UpcomingCard({ u, defaultOpen }: { u: UpcomingEmail; defaultOpen: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  const body = htmlToText(u.body_html ?? "");
  return (
    <div className="overflow-hidden rounded-2xl border border-dashed border-emerald-200 bg-emerald-50/40 dark:border-emerald-900/50 dark:bg-emerald-950/10">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full flex-wrap items-center gap-3 px-4 py-3 text-left"
      >
        <AgentAvatar id="relay" size="sm" working />
        <div className="min-w-0 flex-1 text-sm">
          <p className="font-medium text-gray-900 dark:text-foreground">
            Queued: Relay sends step {u.step} {relative(u.at)}
          </p>
          <p className="truncate text-xs text-muted-foreground">
            “{u.subject}”{u.segment ? ` · ${u.segment.name}` : ""}
          </p>
        </div>
        <span className="flex flex-col items-end text-xs text-gray-500">
          <span className="inline-flex items-center gap-1">
            <CalendarClock className="h-3.5 w-3.5" /> {when(u.at)}
          </span>
          {u.recipient_timezone ? (
            <span className="text-[11px] text-gray-400">{theirTime(u.at, u.recipient_timezone)}</span>
          ) : null}
        </span>
        <ChevronDown className={cn("h-4 w-4 shrink-0 text-gray-400 transition-transform", open && "rotate-180")} />
      </button>
      {open ? (
        <div className="border-t border-dashed border-emerald-200 px-4 pb-4 pt-3 dark:border-emerald-900/50">
          <p className="mb-3 text-[11px] text-gray-500">
            Not sent yet. From {u.from || "your mailbox"}
            {u.to ? ` to ${u.to}` : ""}
          </p>
          <div className="whitespace-pre-line text-sm leading-relaxed text-gray-800 dark:text-foreground">{body || "(empty)"}</div>
        </div>
      ) : null}
    </div>
  );
}

const DRAFT_BLOCKER: Record<DraftedSequence["blocker"], string> = {
  mailbox: "Not scheduled: connect a mailbox and Relay starts sending.",
  segment: "Not scheduled: this segment isn't live yet.",
  manual: "Not scheduled: this is a manual segment. Write and send these from Sequences.",
  approval: "Not scheduled: waiting for your approval of the first batch.",
  next_run: "Relay schedules these on its next run.",
};

/** Emails Quill wrote that aren't scheduled yet (e.g. no mailbox connected). */
function DraftedCard({ d, workspaceId, canConnect }: { d: DraftedSequence; workspaceId: string; canConnect: boolean }) {
  const [open, setOpen] = useState<number | null>(d.emails[0]?.step ?? null);
  return (
    <div className="overflow-hidden rounded-2xl border border-dashed border-amber-200 bg-amber-50/40 dark:border-amber-900/50 dark:bg-amber-950/10">
      <div className="flex flex-wrap items-center gap-3 px-4 py-3">
        <AgentAvatar id="quill" size="sm" />
        <div className="min-w-0 flex-1 text-sm">
          <p className="font-medium text-gray-900 dark:text-foreground">
            Written by Quill: {d.emails.length} email{d.emails.length === 1 ? "" : "s"} ready
          </p>
          <p className="text-xs text-muted-foreground">
            {DRAFT_BLOCKER[d.blocker]} · {d.segment.name}
          </p>
        </div>
        {d.blocker === "mailbox" && canConnect ? (
          <Button asChild size="sm" variant="outline" className="bg-white dark:bg-card">
            <Link href={workspacePath(workspaceId, "/settings/integrations")}>Connect a mailbox</Link>
          </Button>
        ) : null}
      </div>
      <ol className="divide-y divide-dashed divide-amber-200 border-t border-dashed border-amber-200 dark:divide-amber-900/50 dark:border-amber-900/50">
        {d.emails.map((e) => {
          const expanded = open === e.step;
          return (
            <li key={e.step}>
              <button
                type="button"
                onClick={() => setOpen(expanded ? null : e.step)}
                aria-expanded={expanded}
                className="flex w-full items-center gap-2 px-4 py-2.5 text-left"
              >
                <span className="rounded-md bg-gray-900 px-1.5 py-0.5 text-[10px] font-semibold text-white dark:bg-white dark:text-gray-900">
                  Step {e.step}
                </span>
                <span className="min-w-0 flex-1 truncate text-sm font-medium text-gray-900 dark:text-foreground">{e.subject}</span>
                <span className="shrink-0 text-[11px] text-gray-400">
                  {e.delay_days ? `${e.delay_days} days after the last` : "First email"}
                </span>
                <ChevronDown className={cn("h-4 w-4 shrink-0 text-gray-400 transition-transform", expanded && "rotate-180")} />
              </button>
              {expanded ? (
                <div className="px-4 pb-4">
                  {d.to ? <p className="mb-2 text-[11px] text-gray-500">To {d.to}</p> : null}
                  <div className="whitespace-pre-line text-sm leading-relaxed text-gray-800 dark:text-foreground">
                    {htmlToText(e.body_html) || "(empty)"}
                  </div>
                </div>
              ) : null}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function siteLabel(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/** "bonsai.io/blog/usage" — enough to tell several pages on one site apart. */
function pageLabel(url: string): string {
  try {
    const u = new URL(url);
    const path = u.pathname.replace(/\/$/, "");
    const label = u.hostname.replace(/^www\./, "") + path;
    return label.length > 40 ? `${label.slice(0, 39)}…` : label;
  } catch {
    return url;
  }
}

function ResearchCard({ r }: { r: CompanyResearch }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="overflow-hidden rounded-2xl border border-gray-200/80 bg-white dark:border-border dark:bg-card">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="flex w-full items-center gap-3 px-4 py-3 text-left"
      >
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-gray-100 text-gray-600 dark:bg-muted dark:text-muted-foreground">
          <Globe className="h-3.5 w-3.5" />
        </span>
        <span className="min-w-0 flex-1 text-sm">
          <span className="block font-medium text-gray-900 dark:text-foreground">
            {r.by_agent ? "What Quill found" : "What Quill read"} about {r.company}
          </span>
          <span className="block truncate text-xs text-muted-foreground">
            {r.what_they_do || `From ${siteLabel(r.source_url)}`}
          </span>
        </span>
        <ChevronDown className={cn("h-4 w-4 shrink-0 text-gray-400 transition-transform", open && "rotate-180")} />
      </button>
      {open ? (
        <div className="space-y-3 border-t border-gray-100 px-4 py-3 text-sm dark:border-border">
          {r.who_they_sell_to ? (
            <p className="text-gray-700 dark:text-foreground">
              <span className="text-xs font-medium uppercase tracking-[0.06em] text-gray-400">Sells to </span>
              {r.who_they_sell_to}
            </p>
          ) : null}
          {r.details.length ? (
            <div>
              <p className="text-xs font-medium uppercase tracking-[0.06em] text-gray-400">From their website</p>
              <ul className="mt-1 list-disc space-y-1 pl-5 text-gray-700 dark:text-foreground">
                {r.details.map((d) => <li key={d}>{d}</li>)}
              </ul>
            </div>
          ) : null}
          {r.person?.length ? (
            <div>
              <p className="text-xs font-medium uppercase tracking-[0.06em] text-gray-400">About them</p>
              <ul className="mt-1 list-disc space-y-1 pl-5 text-gray-700 dark:text-foreground">
                {r.person.map((p) => (
                  <li key={p.text}>
                    {p.text}
                    {p.source_url ? (
                      <>
                        {" "}
                        <a href={p.source_url} target="_blank" rel="noopener noreferrer" className="text-xs text-gray-500 underline underline-offset-2">
                          {pageLabel(p.source_url)}
                        </a>
                      </>
                    ) : null}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {r.angles.length ? (
            <div>
              <p className="text-xs font-medium uppercase tracking-[0.06em] text-gray-400">Why it may matter to them</p>
              <ul className="mt-1 list-disc space-y-1 pl-5 text-gray-700 dark:text-foreground">
                {r.angles.map((a) => <li key={a}>{a}</li>)}
              </ul>
            </div>
          ) : null}
          {(r.sources?.length ? r.sources : r.source_url ? [r.source_url] : []).length ? (
            <p className="text-[11px] text-gray-500">
              {r.by_agent ? "Researched by Quill from " : "Source: "}
              {(r.sources?.length ? r.sources : [r.source_url]).map((u, i) => (
                <span key={u}>
                  {i ? ", " : ""}
                  <a href={u} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">
                    {pageLabel(u)}
                  </a>
                </span>
              ))}
              {r.researched_at ? ` · ${new Date(r.researched_at).toLocaleDateString()}` : null}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

type ComposeMode = "reply" | "new";

function Composer({
  workspaceId,
  leadId,
  prospectName,
  canReply,
  mode,
  setMode,
  focusKey,
  onSent,
}: {
  workspaceId: string;
  leadId: string;
  prospectName: string;
  canReply: boolean;
  mode: ComposeMode;
  setMode: (m: ComposeMode) => void;
  focusKey: number;
  onSent: (data: ProspectEmailsData) => void;
}) {
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!focusKey) return;
    boxRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    setTimeout(() => bodyRef.current?.focus(), 250);
  }, [focusKey]);

  const effectiveMode = canReply ? mode : "new";
  const ready = body.trim() && (effectiveMode === "reply" || subject.trim());

  const send = async () => {
    if (!ready || sending) return;
    setSending(true);
    try {
      const data = await outbound.sendProspectEmail(workspaceId, leadId, {
        body,
        subject: effectiveMode === "new" ? subject : undefined,
        new_thread: effectiveMode === "new",
      });
      toast.success(`Email sent to ${prospectName}`);
      setBody("");
      setSubject("");
      onSent(data);
    } catch (err) {
      toast.error(errorMessage(err, "The email wasn't sent. Try again."));
    } finally {
      setSending(false);
    }
  };

  return (
    <div
      ref={boxRef}
      className="overflow-hidden rounded-2xl border border-gray-200/80 bg-white shadow-sm transition-shadow focus-within:border-primary/40 focus-within:ring-4 focus-within:ring-primary/10 dark:border-border dark:bg-card"
    >
      <div className="flex items-center gap-1 border-b border-gray-100 px-2 py-1.5 dark:border-border">
        {([
          { key: "reply", label: "Reply in thread", icon: Reply, disabled: !canReply },
          { key: "new", label: "New email", icon: PenSquare, disabled: false },
        ] as const).map((t) => (
          <button
            key={t.key}
            type="button"
            disabled={t.disabled}
            onClick={() => setMode(t.key)}
            title={t.disabled ? "No conversation to reply to yet" : undefined}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40",
              effectiveMode === t.key
                ? "bg-gray-900 text-white dark:bg-white dark:text-gray-900"
                : "text-gray-600 hover:bg-gray-50 dark:text-muted-foreground dark:hover:bg-muted",
            )}
          >
            <t.icon className="h-3.5 w-3.5" />
            {t.label}
          </button>
        ))}
        <span className="ml-auto pr-2 text-[11px] text-gray-400">To {prospectName}</span>
      </div>
      {effectiveMode === "new" ? (
        <input
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          placeholder="Subject"
          className="block w-full border-b border-gray-100 bg-transparent px-4 py-2.5 text-sm font-medium outline-none placeholder:font-normal placeholder:text-gray-400 dark:border-border"
        />
      ) : null}
      <textarea
        ref={bodyRef}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            void send();
          }
        }}
        rows={5}
        placeholder={effectiveMode === "reply" ? `Write your reply to ${prospectName}…` : `Write a new email to ${prospectName}…`}
        className="block w-full resize-y bg-transparent px-4 py-3 text-sm leading-relaxed outline-none placeholder:text-gray-400"
      />
      <div className="flex items-center justify-between gap-3 border-t border-gray-100 px-4 py-2.5 dark:border-border">
        <p className="text-[11px] text-gray-400">
          {effectiveMode === "reply" ? "Sends in the same thread from your mailbox" : "Starts a new conversation from your mailbox"} · ⌘↵ to send
        </p>
        <Button size="sm" className="gap-1.5" disabled={!ready || sending} onClick={() => void send()}>
          {sending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
          Send
        </Button>
      </div>
    </div>
  );
}

export function ProspectEmails({
  workspaceId,
  leadId,
  prospectName,
}: {
  workspaceId: string;
  leadId: string;
  prospectName: string;
}) {
  const [mode, setMode] = useState<ComposeMode>("reply");
  const [focusKey, setFocusKey] = useState(0);
  const access = useAccess();
  const canSend = access.can("replies", "create");
  const canConnect = access.can("mailboxes", "edit");
  const { data, error, isLoading, mutate } = useSWR(
    ["prospect-emails", workspaceId, leadId],
    () => outbound.getProspectEmails(workspaceId, leadId),
    { refreshInterval: 30000, shouldRetryOnError: false },
  );

  if (isLoading && !data) {
    return (
      <div className="space-y-3" aria-hidden>
        {Array.from({ length: 3 }).map((_, i) => (
          <div key={i} className="h-20 animate-pulse rounded-2xl bg-gray-100 dark:bg-muted" />
        ))}
      </div>
    );
  }
  if (error || !data) {
    return <p className="py-10 text-center text-sm text-muted-foreground">Couldn&apos;t load emails. Refresh and try again.</p>;
  }

  const { messages, upcoming, summary } = data;
  const drafts = data.drafts ?? [];
  const lastIndex = messages.length - 1;
  const canReply = messages.some((m) => !m.new_thread && (m.kind === "sequence" || m.kind === "reply"));
  const compose = (m: ComposeMode) => {
    setMode(m);
    setFocusKey((k) => k + 1);
  };

  return (
    <div className="space-y-5">
      {canSend ? (
        <div className="flex justify-end">
          <Button size="sm" variant="outline" className="gap-1.5 bg-white dark:bg-card" onClick={() => compose("new")}>
            <PenSquare className="h-3.5 w-3.5" /> New email
          </Button>
        </div>
      ) : null}
      {/* Summary */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { label: "Emails sent", value: summary.sent, agent: "relay" as const },
          { label: "Opened", value: summary.opened, agent: "relay" as const },
          { label: "Replies", value: summary.replies, agent: "echo" as const },
          { label: "Answered by Echo", value: summary.answered, agent: "echo" as const },
        ].map((t) => (
          <div key={t.label} className="rounded-2xl border border-gray-200/80 bg-white px-4 py-3 dark:border-border dark:bg-card">
            <p className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-[0.06em] text-gray-400">
              <AgentAvatar id={t.agent} size="xs" />
              {t.label}
            </p>
            <p className="mt-1 text-2xl font-semibold tabular-nums tracking-tight text-gray-950 dark:text-foreground">{t.value}</p>
          </div>
        ))}
      </div>

      {/* What the emails were written from */}
      {data.research ? <ResearchCard r={data.research} /> : null}

      {/* Written but not scheduled yet */}
      {drafts.map((d) => (
        <DraftedCard key={d.segment.id} d={d} workspaceId={workspaceId} canConnect={canConnect} />
      ))}

      {/* Next scheduled step */}
      {upcoming.map((u) => (
        <UpcomingCard key={`${u.step}-${u.segment?.id ?? ""}`} u={u} defaultOpen={messages.length === 0} />
      ))}

      {/* Thread */}
      {messages.length === 0 && (upcoming.length > 0 || drafts.length > 0) ? null : messages.length === 0 ? (
        <div className="flex flex-col items-center rounded-2xl border border-dashed border-gray-200 py-12 text-center dark:border-border">
          <AgentAvatar id="quill" size="lg" />
          <p className="mt-3 text-sm font-medium text-gray-900 dark:text-foreground">No emails yet</p>
          <p className="mt-1 max-w-sm text-xs text-muted-foreground">
            Once Quill writes to {prospectName} and Relay sends it, the whole conversation shows up here.
          </p>
        </div>
      ) : (
        <div>
          {messages[0]?.segment ? (
            <p className="mb-3 flex items-center gap-1.5 text-xs text-muted-foreground">
              <MessageSquare className="h-3.5 w-3.5" />
              Conversation from{" "}
              <Link href={workspacePath(workspaceId, `/autopilot/${messages[0].segment.id}`)} className="font-medium text-gray-700 hover:underline dark:text-foreground">
                {messages[0].segment.name}
              </Link>
            </p>
          ) : null}
          <ol className="relative space-y-3 before:absolute before:bottom-4 before:left-[17px] before:top-4 before:w-px before:bg-gray-200 dark:before:bg-border">
            {messages.map((m, i) => (
              <MessageCard
                key={m.id}
                m={m}
                prospectName={prospectName}
                defaultOpen={i === lastIndex || (i === 0 && messages.length <= 3)}
                onReply={canSend && m.direction === "in" ? () => compose("reply") : undefined}
              />
            ))}
          </ol>
        </div>
      )}

      {canSend ? (
      <Composer
        workspaceId={workspaceId}
        leadId={leadId}
        prospectName={prospectName}
        canReply={canReply}
        mode={mode}
        setMode={setMode}
        focusKey={focusKey}
        onSent={(fresh) => void mutate(fresh, false)}
      />
      ) : (
        <p className="text-center text-xs text-muted-foreground">You have view-only access, so you can&apos;t send emails.</p>
      )}
    </div>
  );
}
