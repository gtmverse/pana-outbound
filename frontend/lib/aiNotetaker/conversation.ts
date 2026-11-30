/** Shapes from GET /v1/{workspace_id}/conversations/{id}/ and the helpers the page uses. */

export type Segment = {
  id: string;
  order: number;
  speaker: string;
  speaker_label: string;
  text: string;
  start_ms: number | null;
  end_ms: number | null;
};

/** One lead field the AI heard the visitor say (analysis.lead_fields); a blank value when nothing was heard. */
export type CapturedField = {
  value: string | number | boolean | string[] | null;
  confidence: number | null;
  said_by: string | null;
};

export type Conversation = {
  id: string;
  mode: "conversation" | "note";
  title: string;
  status: "live" | "processing" | "ready" | "failed";
  recorded_at: string | null;
  started_at: string | null;
  ended_at: string | null;
  duration_seconds: number | null;
  lead: string | null;
  lead_name: string | null;
  lead_company: string | null;
  // Who it was with: the linked lead, else the name / company the visitor said ("" when unknown).
  contact_name: string;
  contact_company: string;
  can_link_lead: boolean;
  event_mismatch: boolean;
  event_name: string | null;
  summary: string;
  interest_level: "hot" | "warm" | "cold" | null;
  error_message: string;
  created_by_name: string;
  // Speaker label ("A") → the name shown on its lines; PATCH speakers/ renames or swaps them.
  speaker_names: Record<string, string>;
  analysis: {
    summary?: string;
    key_points?: string[];
    action_items?: string[];
    interest_level?: { level: string | null; reason: string };
    products_or_topics?: string[];
    contact_details?: Partial<Record<"name" | "company" | "phone" | "email" | "role" | "said_by", string | null>>;
    // Every lead field, always; email, phone and tags as a list of entries.
    lead_fields?: Record<string, CapturedField | CapturedField[]>;
    budget_as_said?: string | null;
    nothing_to_summarise?: boolean;
  } | null;
  segments: Segment[];
};

/** "Vicky · Mathiverse", for History and headers; "" when nobody was identified. */
export function contactLine(conversation: Pick<Conversation, "contact_name" | "contact_company">): string {
  return [conversation.contact_name, conversation.contact_company].filter(Boolean).join(" · ");
}

/** First line of the summary, for a one-line preview. */
export function summaryPreview(summary: string | null | undefined): string {
  return (summary || "").split("\n").map((line) => line.trim()).find(Boolean) || "";
}

export type TranscriptLine = {
  key: string;
  speaker: string;
  text: string;
  atSeconds: number | null;
  final: boolean;
};

export type SpeakerShare = {
  speaker: string;
  seconds: number;
  share: number; // 0..1 of all talk time
  spans: { start: number; end: number }[]; // 0..1 of the recording
};

export function clock(seconds: number | null | undefined): string {
  if (seconds == null || !isFinite(seconds)) return "--:--";
  const total = Math.max(0, Math.floor(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${String(m).padStart(2, "0")}:${s}`;
}

export function shortDuration(seconds: number | null | undefined): string {
  if (!seconds) return "0 min";
  if (seconds < 60) return `${Math.round(seconds)} s`;
  const minutes = seconds / 60;
  return minutes < 10 ? `${minutes.toFixed(1).replace(/\.0$/, "")} min` : `${Math.round(minutes)} min`;
}

const SPEAKER_COLOURS = [
  "bg-orange-100 text-orange-700",
  "bg-sky-100 text-sky-700",
  "bg-emerald-100 text-emerald-700",
  "bg-violet-100 text-violet-700",
  "bg-rose-100 text-rose-700",
  "bg-amber-100 text-amber-800",
];

export function speakerColour(speaker: string, speakers: string[]): string {
  const index = Math.max(0, speakers.indexOf(speaker));
  return SPEAKER_COLOURS[index % SPEAKER_COLOURS.length];
}

export function initials(name: string): string {
  const words = (name || "?").replace(/[()[\].,'"-]/g, " ").trim().split(/\s+/);
  const letters = words.length > 1 ? words[0][0] + words[words.length - 1][0] : words[0].slice(0, 2);
  return (letters || "?").toUpperCase();
}

export function linesFromSegments(segments: Segment[]): TranscriptLine[] {
  return [...segments]
    .sort((a, b) => a.order - b.order)
    .map((segment) => ({
      key: segment.id,
      speaker: segment.speaker || "Speaker",
      text: segment.text,
      atSeconds: segment.start_ms != null ? segment.start_ms / 1000 : null,
      final: true,
    }));
}

/** Talk time per speaker from segment timings, largest first. */
export function speakerShares(segments: Segment[], durationSeconds: number | null): SpeakerShare[] {
  const timed = segments.filter((s) => s.start_ms != null && s.end_ms != null && s.end_ms > s.start_ms);
  const lastEnd = Math.max(0, ...timed.map((s) => s.end_ms as number));
  const lengthMs = Math.max(lastEnd, (durationSeconds || 0) * 1000) || 1;
  const bySpeaker = new Map<string, SpeakerShare>();
  for (const segment of timed) {
    const speaker = segment.speaker || "Speaker";
    const entry = bySpeaker.get(speaker) || { speaker, seconds: 0, share: 0, spans: [] };
    entry.seconds += ((segment.end_ms as number) - (segment.start_ms as number)) / 1000;
    entry.spans.push({ start: (segment.start_ms as number) / lengthMs, end: (segment.end_ms as number) / lengthMs });
    bySpeaker.set(speaker, entry);
  }
  const talk = [...bySpeaker.values()].reduce((sum, s) => sum + s.seconds, 0) || 1;
  return [...bySpeaker.values()]
    .map((s) => ({ ...s, share: s.seconds / talk }))
    .sort((a, b) => b.seconds - a.seconds);
}
