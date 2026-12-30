/**
 * The segment page's left panel: the team's work on this segment as a log,
 * anything waiting on you, and a box to steer the segment in plain language.
 */
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ArrowUp, Loader2, MessageSquare, PanelLeftClose, PanelRightOpen } from "lucide-react";
import { AgentTimeline } from "@/components/outbound/agent-timeline";
import { AgentAvatar } from "@/components/outbound/agents";
import { useAccess } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import { errorMessage, outbound, type Campaign } from "@/lib/outbound";

type Exchange = { id: number; text: string; reply?: string; error?: string };

function SteerBox({ workspaceId, campaign, onChanged }: { workspaceId: string; campaign: Campaign; onChanged: () => void }) {
  const [text, setText] = useState("");
  const [last, setLast] = useState<Exchange | null>(null);
  const busy = Boolean(last && !last.reply && !last.error);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 140)}px`;
  }, [text]);

  const send = async (e?: FormEvent) => {
    e?.preventDefault();
    const value = text.trim();
    if (!value || busy) return;
    const id = Date.now();
    setLast({ id, text: value });
    setText("");
    try {
      // The agent sees every segment; say which one this is about.
      const result = await outbound.agentCommand(workspaceId, `About the segment "${campaign.name}" (id ${campaign.id}): ${value}`);
      setLast({ id, text: value, reply: result.reply || "Done." });
      if (result.actions?.some((a) => a.type !== "none" && a.ok)) onChanged();
    } catch (err) {
      setLast({ id, text: value, error: errorMessage(err, "The agent couldn't do that. Try again.") });
    } finally {
      inputRef.current?.focus();
    }
  };

  return (
    <div className="space-y-2">
      {last ? (
        <div className="space-y-1.5 text-[13px]">
          <p className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-md bg-gray-900 px-3 py-2 text-white dark:bg-white dark:text-gray-900">
            {last.text}
          </p>
          <div className="flex items-start gap-2">
            <AgentAvatar id="atlas" size="xs" className="mt-1" />
            {last.error ? (
              <p className="text-red-600">{last.error}</p>
            ) : last.reply ? (
              <p className="whitespace-pre-line text-gray-800 dark:text-foreground">{last.reply}</p>
            ) : (
              <p className="inline-flex items-center gap-1.5 text-muted-foreground">
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> Thinking…
              </p>
            )}
          </div>
        </div>
      ) : null}
      <form
        onSubmit={send}
        className="flex items-end gap-2 rounded-2xl border border-gray-200 bg-white px-3 py-2 shadow-sm transition-shadow focus-within:border-primary/40 focus-within:ring-4 focus-within:ring-primary/10 dark:border-border dark:bg-card"
      >
        <textarea
          ref={inputRef}
          rows={1}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void send();
            }
          }}
          placeholder="Steer this segment… e.g. pause it, or only target founders"
          aria-label="Tell the team what to change in this segment"
          className="max-h-[140px] min-h-[24px] flex-1 resize-none bg-transparent py-1 text-sm outline-none placeholder:text-gray-400"
        />
        <button
          type="submit"
          disabled={!text.trim() || busy}
          aria-label="Send"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gray-900 text-white transition-opacity disabled:opacity-30 dark:bg-white dark:text-gray-900"
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowUp className="h-4 w-4" />}
        </button>
      </form>
    </div>
  );
}

export function SegmentChat({
  workspaceId,
  campaign,
  notices,
  onChanged,
  onCollapse,
  onShowDetails,
}: {
  workspaceId: string;
  campaign: Campaign;
  /** Cards that need you (approve, paused by Atlas…), pinned above the input. */
  notices?: ReactNode;
  onChanged: () => void;
  onCollapse?: () => void;
  /** Shown when the right panel is hidden: brings it back. */
  onShowDetails?: () => void;
}) {
  const canSteer = useAccess().can("segments", "edit");
  const live = campaign.status === "active";
  return (
    <div className="flex h-full min-h-[480px] flex-col">
      <div className="flex items-center justify-between gap-2 border-b border-gray-100 px-4 py-3 dark:border-border">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-gray-950 dark:text-foreground">
          <MessageSquare className="h-4 w-4 text-gray-500" /> Chat
          {live ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" /> Working
            </span>
          ) : null}
        </h2>
        {onShowDetails ? (
          <button
            type="button"
            onClick={onShowDetails}
            className="hidden items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-medium text-gray-600 hover:bg-gray-100 hover:text-gray-900 lg:inline-flex dark:text-muted-foreground dark:hover:bg-muted dark:hover:text-foreground"
          >
            <PanelRightOpen className="h-4 w-4" /> Show campaign, leads and progress
          </button>
        ) : null}
        {onCollapse ? (
          <button
            type="button"
            onClick={onCollapse}
            title="Hide chat"
            aria-label="Hide chat"
            className="hidden h-7 w-7 items-center justify-center rounded-lg text-gray-500 hover:bg-gray-100 hover:text-gray-900 lg:flex dark:hover:bg-muted"
          >
            <PanelLeftClose className="h-4 w-4" />
          </button>
        ) : null}
      </div>

      <div className="relative min-h-0 flex-1">
        <div className="absolute inset-0 mx-auto w-full max-w-3xl px-3 py-2">
          <AgentTimeline
            workspaceId={workspaceId}
            campaign={campaign.id}
            fill
            compact
            live={live}
            pageSize={25}
            refreshMs={live ? 10000 : 30000}
            emptyText="Nothing yet. What the team does for this segment shows up here."
          />
        </div>
      </div>

      <div className={cn("border-t border-gray-100 px-4 py-3 dark:border-border", !notices && !canSteer && "hidden")}>
        <div className="mx-auto w-full max-w-3xl space-y-2">
          {notices}
          {canSteer ? <SteerBox workspaceId={workspaceId} campaign={campaign} onChanged={onChanged} /> : null}
        </div>
      </div>
    </div>
  );
}
