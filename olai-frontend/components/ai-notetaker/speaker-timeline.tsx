import { useMemo, useState } from "react";

import { cn } from "@/lib/utils";
import { PillTabs } from "@/components/ai-notetaker/transcript-panel";
import {
  initials,
  shortDuration,
  speakerColour,
  speakerShares,
  type Conversation,
} from "@/lib/aiNotetaker/conversation";

const BAR_COLOURS = ["bg-foreground/70", "bg-orange-400", "bg-sky-400", "bg-violet-400", "bg-rose-400", "bg-amber-400"];

export function SpeakerTimeline({ conversation }: { conversation: Conversation | null }) {
  const [tab, setTab] = useState<"timeline" | "metrics">("timeline");
  const segments = conversation?.segments || [];
  const shares = useMemo(
    () => speakerShares(segments, conversation?.duration_seconds ?? null),
    [segments, conversation?.duration_seconds],
  );
  const speakers = shares.map((s) => s.speaker);
  const turns = segments.length;
  const words = segments.reduce((sum, s) => sum + s.text.split(/\s+/).filter(Boolean).length, 0);
  const minutes = (conversation?.duration_seconds || 0) / 60;

  return (
    <div>
      <PillTabs
        value={tab}
        onChange={(value) => setTab(value as "timeline" | "metrics")}
        tabs={[
          { value: "timeline", label: "Timeline" },
          { value: "metrics", label: "Metrics" },
        ]}
      />

      {!shares.length ? (
        <p className="py-10 text-center text-[13px] text-muted-foreground">
          Who spoke when shows here once the recording is processed.
        </p>
      ) : tab === "timeline" ? (
        <div className="mt-5 space-y-4">
          {shares.map((share, i) => (
            <div key={share.speaker}>
              <div className="mb-1.5 flex items-center justify-between text-[13px]">
                <span className="flex items-center gap-2 font-medium text-foreground">
                  <span
                    className={cn(
                      "flex h-5 w-5 items-center justify-center rounded-full text-[9px] font-semibold",
                      speakerColour(share.speaker, speakers),
                    )}
                  >
                    {initials(share.speaker)}
                  </span>
                  {share.speaker}
                </span>
                <span className="text-[11px] tabular-nums text-muted-foreground">
                  {Math.round(share.share * 100)}% · {shortDuration(share.seconds)}
                </span>
              </div>
              <div className="relative h-1 w-full overflow-hidden rounded-full bg-muted">
                {share.spans.map((span, j) => (
                  <span
                    key={j}
                    className={cn("absolute inset-y-0 rounded-full", BAR_COLOURS[i % BAR_COLOURS.length])}
                    style={{ left: `${span.start * 100}%`, width: `${Math.max(0.6, (span.end - span.start) * 100)}%` }}
                  />
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="mt-5 grid grid-cols-2 gap-y-5 sm:grid-cols-4">
          {[
            { label: "Duration", value: shortDuration(conversation?.duration_seconds) },
            { label: "Speakers", value: String(shares.length) },
            { label: "Turns", value: String(turns) },
            { label: "Words / min", value: minutes ? String(Math.round(words / minutes)) : "–" },
          ].map((metric) => (
            <div key={metric.label}>
              <p className="text-[11px] uppercase tracking-[0.08em] text-muted-foreground">{metric.label}</p>
              <p className="mt-1 text-xl font-light tabular-nums text-foreground">{metric.value}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
