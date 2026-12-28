/** Shared by the Sequences list and a sequence's own page: run modes, status, the mode menu and the manual writing panel. */
import { useEffect, useState, type ReactNode } from "react";
import useSWR from "swr";
import toast from "react-hot-toast";
import { Hand, Loader2, MoreHorizontal, Send, ShieldCheck, Sparkles } from "lucide-react";
import { SectionLoader } from "@/components/ui/loader";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import {
  CAMPAIGN_STATUS_LABEL,
  MODE_LABEL,
  errorMessage,
  outbound,
  type Campaign,
  type CampaignDraft,
  type CampaignMode,
} from "@/lib/outbound";

export const MODES: { mode: CampaignMode; title: string; hint: string; empty: string; icon: ReactNode }[] = [
  {
    mode: "autopilot",
    title: "Auto",
    hint: "Finds, writes and sends on its own",
    empty: "No segment runs on full autopilot yet.",
    icon: <Sparkles className="h-4 w-4" />,
  },
  {
    mode: "review_first",
    title: "Review first",
    hint: "You approve the first batch, then it runs",
    empty: "No segment waits for your review. Switch one here from its menu.",
    icon: <ShieldCheck className="h-4 w-4" />,
  },
  {
    mode: "manual",
    title: "Manual",
    hint: "Scout finds people, you write each email",
    empty: "No manual segment. Switch one here from its menu to write every email yourself.",
    icon: <Hand className="h-4 w-4" />,
  },
];

export const LIVE = new Set(["active", "paused", "draft"]);
export const MAILBOX_REASONS = /mailbox/i;

export function plural(n: number, word: string): string {
  return `${n.toLocaleString()} ${word}${n === 1 ? "" : "s"}`;
}

export type State = "needs_you" | "working" | "mailbox" | "paused" | "idle";

/** What this sequence is doing right now, and whether it needs you. */
export function stateOf(c: Campaign): { state: State; text: string } {
  const waiting = c.stats?.waiting ?? 0;
  const sent = c.stats?.sent ?? 0;
  if (MAILBOX_REASONS.test(c.pause_reason || "") && c.status !== "active") return { state: "mailbox", text: "Waiting for a mailbox" };
  if (c.status === "paused") {
    const byYou = /^paused by (the )?(user|you)/i.test(c.pause_reason || "");
    return { state: "paused", text: byYou ? "Paused by you" : c.pause_reason || "Paused" };
  }
  if (c.status === "draft") return { state: "idle", text: "Draft · finish setting up" };
  if (c.status !== "active") return { state: "idle", text: CAMPAIGN_STATUS_LABEL[c.status] ?? c.status };
  if (c.mode === "manual") {
    return waiting
      ? { state: "needs_you", text: `${plural(waiting, "person")} waiting for your emails` }
      : { state: "working", text: "Scout is finding people" };
  }
  if (c.mode === "review_first" && !c.review_approved) {
    return waiting
      ? { state: "needs_you", text: `${plural(waiting, "email")} to approve` }
      : { state: "working", text: "Quill is drafting the first batch" };
  }
  return { state: "working", text: sent ? `Sending · ${plural(sent, "email")} out` : "Sending in the next window" };
}

export const STATE_ORDER: Record<State, number> = { needs_you: 0, working: 1, mailbox: 2, paused: 3, idle: 4 };

export const STATE_STYLE: Record<State, { dot: string; text: string; pill: string }> = {
  needs_you: { dot: "bg-amber-500", text: "text-amber-800", pill: "bg-amber-50 ring-amber-200/70" },
  working: { dot: "bg-emerald-500 animate-pulse", text: "text-emerald-800", pill: "bg-emerald-50 ring-emerald-200/70" },
  mailbox: { dot: "bg-gray-400", text: "text-gray-600", pill: "bg-gray-50 ring-gray-200" },
  paused: { dot: "bg-gray-400", text: "text-gray-600", pill: "bg-gray-50 ring-gray-200" },
  idle: { dot: "bg-gray-300", text: "text-gray-500", pill: "bg-gray-50 ring-gray-200" },
};

export function StatePill({ c }: { c: Campaign }) {
  const { state, text } = stateOf(c);
  const s = STATE_STYLE[state];
  return (
    <span className={cn("inline-flex max-w-full items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset", s.pill, s.text)}>
      <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", s.dot)} />
      <span className="truncate">{text}</span>
    </span>
  );
}

export function host(url?: string): string {
  if (!url) return "";
  try {
    return new URL(url.includes("://") ? url : `https://${url}`).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/** ··· menu to change how a segment runs. */
export function ModeMenu({ c, busy, onMode, label }: { c: Campaign; busy: boolean; onMode: (m: CampaignMode) => void; label?: ReactNode }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" disabled={busy} aria-label={`Change how ${c.name} runs`}
          className={cn(
            "flex h-8 items-center justify-center gap-1.5 rounded-full text-gray-400 hover:bg-white hover:text-gray-900 hover:shadow-sm disabled:opacity-50 dark:hover:bg-card",
            label ? "border border-gray-200 bg-white px-3 text-xs font-medium text-gray-700 dark:border-border dark:bg-card dark:text-foreground" : "w-8",
          )}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : label ?? <MoreHorizontal className="h-4 w-4" />}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel className="text-xs font-medium text-gray-500">How it runs</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={c.mode} onValueChange={(v) => v !== c.mode && onMode(v as CampaignMode)}>
          {MODES.map((m) => (
            <DropdownMenuRadioItem key={m.mode} value={m.mode} className="items-start py-2">
              <div>
                <p className="text-sm font-medium">{MODE_LABEL[m.mode]}</p>
                <p className="text-[11px] text-gray-500">{m.hint}</p>
              </div>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

type EmailDraft = { step: number; subject: string; body: string };

/** Manual segments: write each waiting person's emails, then send. */
export function ManualDraftsSheet({
  workspaceId,
  campaign,
  onClose,
  onChanged,
}: {
  workspaceId: string;
  campaign: Campaign | null;
  onClose: () => void;
  onChanged: () => void;
}) {
  const { data, isLoading, mutate } = useSWR(
    campaign ? ["outbound-campaign-drafts", workspaceId, campaign.id] : null,
    () => outbound.listCampaignDrafts(workspaceId, campaign!.id),
  );
  const drafts = data?.drafts ?? [];
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [edits, setEdits] = useState<Record<string, EmailDraft[]>>({});
  const [saving, setSaving] = useState<"save" | "send" | null>(null);

  useEffect(() => {
    setSelectedId(null);
    setEdits({});
  }, [campaign?.id]);
  const selected: CampaignDraft | undefined = drafts.find((d) => d.id === selectedId) ?? drafts[0];
  const emails: EmailDraft[] = selected
    ? edits[selected.id] ?? selected.emails.map(({ step, subject, body }) => ({ step, subject, body }))
    : [];
  const complete = emails.length > 0 && emails.every((e) => e.subject.trim() && e.body.trim());

  const update = (i: number, patch: Partial<EmailDraft>) => {
    if (!selected) return;
    setEdits((all) => ({ ...all, [selected.id]: emails.map((e, j) => (j === i ? { ...e, ...patch } : e)) }));
  };

  const save = async (send: boolean) => {
    if (!campaign || !selected) return;
    setSaving(send ? "send" : "save");
    try {
      await outbound.saveCampaignDraft(workspaceId, campaign.id, selected.id, { emails, send });
      toast.success(send ? `Scheduled ${selected.name || "their"} emails` : "Saved");
      if (send) {
        setEdits(({ [selected.id]: _done, ...rest }) => rest);
        setSelectedId(null);
        await mutate();
        onChanged();
      }
    } catch (err) {
      toast.error(errorMessage(err, "That didn't work. Try again."));
    } finally {
      setSaving(null);
    }
  };

  return (
    <Sheet open={!!campaign} onOpenChange={(open) => (!open ? onClose() : undefined)}>
      <SheetContent side="right" className="w-full sm:max-w-3xl">
        <SheetHeader>
          <SheetTitle>Write emails · {campaign?.name}</SheetTitle>
          <SheetDescription>
            Each person waits until you send. Placeholders like {"{lead_first_name}"} and {"{sender_name}"} are filled in when it goes out.
          </SheetDescription>
        </SheetHeader>

        {isLoading ? (
          <div className="py-10"><SectionLoader /></div>
        ) : !drafts.length ? (
          <p className="mt-8 rounded-xl bg-gray-50 px-4 py-6 text-center text-sm text-muted-foreground dark:bg-background/40">
            Nobody is waiting. Scout adds people on its next run.
          </p>
        ) : (
          <div className="mt-5 grid gap-4 sm:grid-cols-[200px_minmax(0,1fr)]">
            <ul className="space-y-1">
              {drafts.map((d) => (
                <li key={d.id}>
                  <button type="button" onClick={() => setSelectedId(d.id)}
                    className={cn("w-full rounded-lg px-2.5 py-2 text-left", selected?.id === d.id ? "bg-gray-950 text-white dark:bg-foreground dark:text-background" : "hover:bg-gray-100 dark:hover:bg-muted")}>
                    <p className="truncate text-[13px] font-medium">{d.name || d.email || "Prospect"}</p>
                    <p className={cn("truncate text-[11px]", selected?.id === d.id ? "opacity-70" : "text-muted-foreground")}>
                      {[d.title, d.company].filter(Boolean).join(" · ")}
                    </p>
                  </button>
                </li>
              ))}
            </ul>

            {selected ? (
              <div className="space-y-3">
                <p className="text-xs text-muted-foreground">To {selected.email}</p>
                {emails.map((e, i) => (
                  <div key={e.step} className="rounded-xl border border-gray-200 p-3 dark:border-border">
                    <p className="text-[11px] font-medium uppercase tracking-[0.06em] text-gray-400">
                      Email {e.step}{selected.emails[i]?.delay_days ? ` · ${selected.emails[i].delay_days} days later` : ""}
                    </p>
                    <Input className="mt-2 h-8 text-sm" value={e.subject} placeholder="Subject" aria-label={`Email ${e.step} subject`}
                      onChange={(ev) => update(i, { subject: ev.target.value })} />
                    <Textarea className="mt-2 min-h-[140px] text-sm" value={e.body} placeholder="Write the email" aria-label={`Email ${e.step} message`}
                      onChange={(ev) => update(i, { body: ev.target.value })} />
                  </div>
                ))}
                <div className="flex items-center justify-end gap-2">
                  <button type="button" disabled={!!saving} onClick={() => void save(false)}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 text-sm font-medium hover:bg-gray-50 disabled:opacity-50 dark:border-border dark:bg-card">
                    {saving === "save" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null} Save
                  </button>
                  <button type="button" disabled={!complete || !!saving} onClick={() => void save(true)}
                    title={complete ? undefined : "Write every email first"}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#c8f04a] px-3 text-sm font-semibold text-[#14331f] hover:bg-[#bde63c] disabled:opacity-50">
                    {saving === "send" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />} Send
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}


