import { useEffect, useMemo, useState } from "react";
import toast from "react-hot-toast";
import { Copy, MicOff, Search, Sparkles } from "lucide-react";

import { cn } from "@/lib/utils";
import { ProcessingSteps } from "@/components/ai-notetaker/processing-steps";
import { SpeakerBar, SpeakerMenu, useRenameSpeakers } from "@/components/ai-notetaker/speaker-menu";
import { SummaryView } from "@/components/ai-notetaker/summary-view";
import {
  clock,
  initials,
  speakerColour,
  type Conversation,
  type TranscriptLine,
} from "@/lib/aiNotetaker/conversation";

export type NotetakerTab = "transcript" | "summary";
export type ProcessingStage = "finishing" | "processing" | null;

export function PillTabs<T extends string>({
  tabs,
  value,
  onChange,
}: {
  tabs: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div className="flex items-center gap-5 border-b border-border/60">
      {tabs.map((tab) => (
        <button
          key={tab.value}
          type="button"
          onClick={() => onChange(tab.value)}
          className={cn(
            "relative pb-2.5 text-[13px] font-medium transition-colors",
            value === tab.value
              ? "text-foreground after:absolute after:inset-x-0 after:-bottom-px after:h-px after:bg-foreground"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}

export function SearchField({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
}) {
  return (
    <div className="relative mb-2">
      <Search className="pointer-events-none absolute left-0 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="h-9 w-full bg-transparent pl-6 pr-2 text-[13px] text-foreground outline-none placeholder:text-muted-foreground/70"
      />
    </div>
  );
}

function Highlight({ text, query }: { text: string; query: string }) {
  if (!query) return <>{text}</>;
  const parts = text.split(new RegExp(`(${query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})`, "gi"));
  return (
    <>
      {parts.map((part, i) =>
        part.toLowerCase() === query.toLowerCase() ? (
          <mark key={i} className="rounded-sm bg-amber-200/70 px-0.5 text-foreground dark:bg-amber-500/30">
            {part}
          </mark>
        ) : (
          <span key={i}>{part}</span>
        ),
      )}
    </>
  );
}

function TranscriptLines({
  lines,
  speakers,
  emptyText,
  processing,
  conversation,
  workspaceId,
}: {
  lines: TranscriptLine[];
  speakers: string[];
  emptyText: string;
  processing: boolean;
  conversation: Conversation | null;
  workspaceId: string | undefined;
}) {
  const [query, setQuery] = useState("");
  // Live preview lines aren't saved yet: only the final transcript's speakers can be fixed.
  const editor = useRenameSpeakers(processing ? null : conversation, workspaceId);
  const q = query.trim();
  const visible = q ? lines.filter((line) => line.text.toLowerCase().includes(q.toLowerCase())) : lines;

  const copy = async (line: TranscriptLine) => {
    try {
      await navigator.clipboard.writeText(`${line.speaker}: ${line.text}`);
      toast.success("Copied");
    } catch {
      toast.error("Could not copy");
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <SearchField value={query} onChange={setQuery} placeholder="Search transcript" />
      <SpeakerBar speakers={speakers} editor={editor} />
      <div className="-mx-3 min-h-0 flex-1 overflow-y-auto px-3 pb-4">
        {processing && lines.length > 0 && (
          <p className="mb-2 flex items-center gap-2 py-2 text-xs text-muted-foreground">
            <Sparkles className="h-3 w-3 animate-pulse" />
            Live preview. The final transcript with speaker names replaces it in a moment.
          </p>
        )}
        {visible.length === 0 &&
          (processing && !q ? (
            <Shimmer label="Writing the final transcript…" />
          ) : (
            <p className="py-16 text-center text-[13px] text-muted-foreground">{q ? "No line matches your search." : emptyText}</p>
          ))}
        {visible.map((line) => (
          <div key={line.key} className="group relative flex gap-3 rounded-lg px-3 py-3 transition-colors hover:bg-muted/50">
            <span
              className={cn(
                "flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold",
                speakerColour(line.speaker, speakers),
              )}
            >
              {initials(line.speaker)}
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline gap-2">
                <SpeakerMenu speaker={line.speaker} editor={editor}>
                  <span className="text-[13px] font-medium text-foreground">{line.speaker}</span>
                </SpeakerMenu>
                <span className="text-[11px] tabular-nums text-muted-foreground">{clock(line.atSeconds)}</span>
              </div>
              <p className={cn("mt-0.5 text-sm leading-relaxed", line.final ? "text-foreground/85" : "text-muted-foreground")}>
                <Highlight text={line.text} query={q} />
              </p>
            </div>
            <button
              type="button"
              onClick={() => copy(line)}
              title="Copy line"
              className="absolute right-2 top-2.5 rounded-md p-1.5 text-muted-foreground opacity-0 transition hover:bg-muted hover:text-foreground focus:opacity-100 group-hover:opacity-100"
            >
              <Copy className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Shimmering placeholder lines while the AI pass runs. */
function Shimmer({ label, rows = 5 }: { label: string; rows?: number }) {
  return (
    <div className="space-y-5 px-3 py-3 animate-in fade-in duration-500">
      <p className="flex items-center gap-2 text-xs text-muted-foreground">
        <Sparkles className="h-3 w-3 animate-pulse" />
        {label}
      </p>
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-start gap-3">
          <span className="h-7 w-7 shrink-0 animate-pulse rounded-full bg-muted" />
          <span className="flex-1 space-y-2 pt-1">
            <span className="block h-2.5 w-20 animate-pulse rounded bg-muted" />
            <span className="block h-2.5 animate-pulse rounded bg-muted/60" style={{ width: `${90 - (i % 3) * 18}%` }} />
          </span>
        </div>
      ))}
    </div>
  );
}

function SummaryTab({
  conversation,
  stage,
  workspaceId,
}: {
  conversation: Conversation | null;
  stage: ProcessingStage;
  workspaceId: string | undefined;
}) {
  const analysis = conversation?.analysis;
  if (stage) return <ProcessingSteps saved={stage === "processing"} />;
  if (!analysis?.summary) {
    return <p className="py-16 text-center text-[13px] text-muted-foreground">No summary yet. Record a conversation to get one.</p>;
  }
  if (analysis.nothing_to_summarise) {
    return (
      <div className="flex flex-col items-center gap-2 py-16 text-center animate-in fade-in duration-500">
        <MicOff className="mb-2 h-5 w-5 text-muted-foreground/60" strokeWidth={1.5} />
        <p className="text-sm font-medium text-foreground">Nothing to summarise</p>
        <p className="max-w-xs text-xs leading-relaxed text-muted-foreground">
          The recording has too little clear speech. Check the mic is close to the speakers and try again.
        </p>
      </div>
    );
  }
  return <SummaryView conversation={conversation!} workspaceId={workspaceId} />;
}

export function TranscriptPanel({
  conversation,
  lines,
  emptyText,
  workspaceId,
  stage,
  summaryReadyKey,
  recording,
  tab,
  onTabChange: setTab,
}: {
  conversation: Conversation | null;
  lines: TranscriptLine[];
  emptyText: string;
  workspaceId: string | undefined;
  stage: ProcessingStage;
  summaryReadyKey: number; // bumps when a just-recorded conversation becomes ready
  recording: boolean;
  // Owned by the page, which resets it when another recording opens.
  tab: NotetakerTab;
  onTabChange: (tab: NotetakerTab) => void;
}) {
  const processing = !!stage;

  // Record → live transcript; Stop → the summarising steps; then the summary when it lands.
  useEffect(() => {
    if (recording) setTab("transcript");
  }, [recording]);
  useEffect(() => {
    if (processing) setTab("summary");
  }, [processing]);
  useEffect(() => {
    if (summaryReadyKey) setTab("summary");
  }, [summaryReadyKey]);
  const speakers = useMemo(() => Array.from(new Set(lines.map((l) => l.speaker))), [lines]);
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="mb-3">
        <PillTabs
          value={tab}
          onChange={(value) => setTab(value as NotetakerTab)}
          tabs={[
            { value: "transcript", label: "Transcript" },
            { value: "summary", label: "Summary" },
          ]}
        />
      </div>
      {tab === "transcript" && (
        <TranscriptLines
          lines={lines}
          speakers={speakers}
          emptyText={emptyText}
          processing={processing}
          conversation={recording ? null : conversation}
          workspaceId={workspaceId}
        />
      )}
      {tab === "summary" && <SummaryTab conversation={conversation} stage={stage} workspaceId={workspaceId} />}
    </div>
  );
}
