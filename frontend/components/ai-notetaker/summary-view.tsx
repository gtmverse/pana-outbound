import { useState, type ComponentType } from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  Briefcase,
  Building2,
  CalendarClock,
  CheckCircle2,
  Circle,
  Factory,
  Flame,
  Globe,
  Handshake,
  Link2,
  Mail,
  MapPin,
  MessageCircle,
  Phone,
  Snowflake,
  Sparkles,
  Sun,
  Target,
  Timer,
  UserPlus,
  UserRound,
  Users,
  Wallet,
  Wrench,
} from "lucide-react";

import { mutate } from "swr";

import { cn } from "@/lib/utils";
import {
  DEAL_BUDGET_OPTIONS,
  DECISION_ROLE_OPTIONS,
  INTERESTED_IN_OPTIONS,
  MEETING_INTENT_OPTIONS,
  NEXT_ACTION_OPTIONS,
  PURCHASE_TIMELINE_OPTIONS,
} from "@/lib/leadFieldOptions";
import { CreateLeadDialog } from "@/components/ai-notetaker/create-lead-dialog";
import { LinkLeadDialog } from "@/components/ai-notetaker/link-lead-dialog";
import type { CapturedField, Conversation } from "@/lib/aiNotetaker/conversation";

type Icon = ComponentType<{ className?: string }>;
type Detail = { key: string; label: string; icon: Icon; value: string; unsure: boolean; core: boolean };

// Below this the AI wasn't sure it heard the value right: show it, flagged.
const UNSURE_BELOW = 0.6;

// Each interest level tints the summary card: a soft wash and glow, never a loud gradient.
const INTEREST: Record<string, { label: string; icon: Icon; chip: string; wash: string; glow: string }> = {
  hot: {
    label: "Hot lead",
    icon: Flame,
    chip: "bg-rose-50 text-rose-700 ring-rose-200/80 dark:bg-rose-500/10 dark:text-rose-300 dark:ring-rose-500/25",
    wash: "from-rose-50/90 via-orange-50/40 to-transparent dark:from-rose-500/[0.08] dark:via-orange-500/[0.03]",
    glow: "bg-rose-200/50 dark:bg-rose-500/10",
  },
  warm: {
    label: "Warm lead",
    icon: Sun,
    chip: "bg-amber-50 text-amber-700 ring-amber-200/80 dark:bg-amber-500/10 dark:text-amber-300 dark:ring-amber-500/25",
    wash: "from-amber-50/90 via-yellow-50/40 to-transparent dark:from-amber-500/[0.08] dark:via-yellow-500/[0.03]",
    glow: "bg-amber-200/50 dark:bg-amber-500/10",
  },
  cold: {
    label: "Cold lead",
    icon: Snowflake,
    chip: "bg-sky-50 text-sky-700 ring-sky-200/80 dark:bg-sky-500/10 dark:text-sky-300 dark:ring-sky-500/25",
    wash: "from-sky-50/90 via-cyan-50/40 to-transparent dark:from-sky-500/[0.08] dark:via-cyan-500/[0.03]",
    glow: "bg-sky-200/50 dark:bg-sky-500/10",
  },
};
const NEUTRAL = {
  label: "AI summary",
  icon: Sparkles,
  chip: "bg-muted text-foreground/70 ring-border",
  wash: "from-muted/60 via-transparent to-transparent",
  glow: "bg-muted",
};

// Choice fields come as slugs ("1_3_months"): show the same label the lead page uses.
const CHOICE_LABELS: Record<string, readonly { value: string; label: string }[]> = {
  purchase_timeline: PURCHASE_TIMELINE_OPTIONS,
  decision_role: DECISION_ROLE_OPTIONS,
  interested_in: INTERESTED_IN_OPTIONS,
  deal_budget_range: DEAL_BUDGET_OPTIONS,
  meeting_intent: MEETING_INTENT_OPTIONS,
  next_action: NEXT_ACTION_OPTIONS,
};

// Lead fields shown as boxes, in this order. Core ones always show, "Not mentioned" when empty.
const FIELDS: { key: string; label: string; icon: Icon; core?: boolean; contact?: string }[] = [
  { key: "name", label: "Name", icon: UserRound, core: true, contact: "name" },
  { key: "company", label: "Company", icon: Building2, core: true, contact: "company" },
  { key: "email", label: "Email", icon: Mail, core: true, contact: "email" },
  { key: "phone", label: "Phone", icon: Phone, core: true, contact: "phone" },
  { key: "job_title", label: "Role", icon: Briefcase, contact: "role" },
  { key: "whatsapp_phone", label: "WhatsApp", icon: MessageCircle },
  { key: "website", label: "Website", icon: Globe },
  { key: "location", label: "Location", icon: MapPin },
  { key: "industry", label: "Industry", icon: Factory },
  { key: "department", label: "Department", icon: Users },
  { key: "employee_count", label: "Company size", icon: Users },
  { key: "interested_in", label: "Interested in", icon: Target },
  { key: "decision_role", label: "Decision role", icon: Handshake },
  { key: "purchase_timeline", label: "Buying timeline", icon: Timer },
  { key: "budget", label: "Budget", icon: Wallet },
  { key: "meeting_intent", label: "Meeting", icon: CalendarClock },
  { key: "next_action", label: "Next action", icon: ArrowUpRight },
  { key: "next_follow_up_date", label: "Follow up on", icon: CalendarClock },
  { key: "tech_stack", label: "Uses today", icon: Wrench },
];

function readable(value: CapturedField["value"], key?: string): string {
  const options = key ? CHOICE_LABELS[key] : undefined;
  if (options) {
    const label = (slug: unknown) => options.find((o) => o.value === slug)?.label;
    const list = Array.isArray(value) ? value : [value];
    if (list.every((item) => label(item))) return list.map(label).join(", ");
  }
  const text = Array.isArray(value) ? value.join(", ") : String(value ?? "");
  // Choice values come as snake_case ("decision_maker"): make them read like words.
  return /^[a-z0-9]+(_[a-z0-9]+)+$/.test(text)
    ? text.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase())
    : text;
}

function followUpDate(text: string): string {
  const [day, time] = text.split(" ");
  const date = new Date(`${day}T${time || "00:00"}`);
  if (isNaN(date.getTime())) return text;
  const dayText = date.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
  return time ? `${dayText}, ${date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}` : dayText;
}

/** What the AI captured about the visitor, one entry per box. */
function capturedDetails(analysis: NonNullable<Conversation["analysis"]>): Detail[] {
  // email / phone / tags come as a list of entries (the main one first): a box shows the main one.
  // Every key is sent, blank when nothing was heard: those are left out, as if absent.
  const fields: Record<string, CapturedField> = Object.fromEntries(
    Object.entries(analysis.lead_fields || {}).flatMap(([key, entry]) => {
      const main = Array.isArray(entry) ? entry[0] : entry;
      const blank = !main || main.value == null || main.value === "" || main.value === false
        || (Array.isArray(main.value) && !main.value.length);
      return blank ? [] : [[key, main]];
    }),
  );
  const contact = analysis.contact_details || {};
  const unsure = (...entries: (CapturedField | undefined)[]) =>
    entries.some((entry) => entry?.confidence != null && entry.confidence < UNSURE_BELOW);

  return FIELDS.map((field) => {
    let value = "";
    let doubtful = false;
    if (field.key === "name") {
      value = [fields.first_name?.value, fields.last_name?.value].filter(Boolean).map(String).join(" ");
      doubtful = unsure(fields.first_name, fields.last_name);
    } else if (field.key === "location") {
      value = [fields.city, fields.state, fields.country].filter(Boolean).map((entry) => readable(entry!.value)).join(", ");
      doubtful = unsure(fields.city, fields.state, fields.country);
    } else if (field.key === "budget") {
      value = analysis.budget_as_said || (fields.deal_budget_range ? readable(fields.deal_budget_range.value, "deal_budget_range") : "");
      doubtful = !analysis.budget_as_said && unsure(fields.deal_budget_range);
    } else if (fields[field.key]) {
      value = readable(fields[field.key].value, field.key);
      if (field.key === "next_follow_up_date") value = followUpDate(value);
      doubtful = unsure(fields[field.key]);
    }
    if (!value && field.contact) value = String(contact[field.contact as keyof typeof contact] || "");
    return { key: field.key, label: field.label, icon: field.icon, value, unsure: doubtful, core: !!field.core };
  }).filter((detail) => detail.core || detail.value);
}

function DetailBox({ detail }: { detail: Detail }) {
  const Icon = detail.icon;
  const empty = !detail.value;
  const href =
    detail.key === "email" && !empty ? `mailto:${detail.value}`
      : (detail.key === "phone" || detail.key === "whatsapp_phone") && !empty ? `tel:${detail.value.replace(/\s/g, "")}`
        : detail.key === "website" && !empty ? (/^https?:/i.test(detail.value) ? detail.value : `https://${detail.value}`)
          : "";
  return (
    <div
      className={cn(
        "flex items-start gap-3 rounded-xl border px-3.5 py-3 transition-colors",
        empty ? "border-dashed border-border/70" : "border-border/60 bg-card hover:border-border",
      )}
    >
      <span
        className={cn(
          "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg",
          empty ? "bg-muted/50 text-muted-foreground/40" : "bg-muted text-foreground/70",
        )}
      >
        <Icon className="h-3.5 w-3.5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
          {detail.label}
          {detail.unsure && (
            <span className="inline-flex items-center gap-1 text-amber-600" title="The AI wasn't sure it heard this right. Check it.">
              <span className="h-1 w-1 rounded-full bg-amber-500" />
              check
            </span>
          )}
        </span>
        {empty ? (
          <span className="mt-0.5 block text-[13px] text-muted-foreground/50">Not mentioned</span>
        ) : href ? (
          <a href={href} target={detail.key === "website" ? "_blank" : undefined} rel="noreferrer" className="mt-0.5 block break-words text-[13px] font-medium text-foreground underline-offset-2 hover:underline">
            {detail.value}
          </a>
        ) : (
          <span className="mt-0.5 block break-words text-[13px] font-medium text-foreground">{detail.value}</span>
        )}
      </span>
    </div>
  );
}

function LeadLinkCard({ conversation, workspaceId }: { conversation: Conversation; workspaceId: string | undefined }) {
  const [open, setOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);

  if (conversation.lead) {
    return (
      <div className="flex items-center gap-3 rounded-lg border border-border/60 px-4 py-3">
        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
        <span className="min-w-0 flex-1">
          <span className="block text-[11px] text-muted-foreground">Linked to lead</span>
          <span className="block truncate text-[13px] font-medium text-foreground">
            {[conversation.lead_name, conversation.lead_company].filter(Boolean).join(" · ")}
          </span>
          {conversation.event_mismatch && (
            <span className="block text-xs text-amber-600">This lead belongs to a different event than the recording.</span>
          )}
        </span>
        {workspaceId && (
          <Link
            href={`/events/${workspaceId}/leads/${conversation.lead}`}
            className="inline-flex shrink-0 items-center gap-0.5 rounded-md px-2 py-1.5 text-xs font-medium text-muted-foreground transition hover:bg-muted hover:text-foreground"
          >
            Open lead <ArrowUpRight className="h-3 w-3" />
          </Link>
        )}
      </div>
    );
  }

  if (!conversation.can_link_lead || !workspaceId) return null;
  return (
    <>
      <div className="flex flex-wrap items-center gap-3 rounded-lg border border-border/60 px-4 py-3.5">
        <span className="min-w-0 flex-1">
          <span className="block text-[13px] font-medium text-foreground">Not linked to a lead yet</span>
          <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">
            Link it to save the summary and fill the lead's empty fields with what was captured.
          </span>
        </span>
        <div className="flex shrink-0 flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="inline-flex h-8 items-center gap-1.5 rounded-md bg-foreground px-3 text-xs font-medium text-background transition hover:bg-foreground/90"
          >
            <Link2 className="h-3.5 w-3.5" />
            Link to lead
          </button>
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border px-3 text-xs font-medium text-foreground transition hover:bg-muted"
          >
            <UserPlus className="h-3.5 w-3.5" />
            Create lead
          </button>
        </div>
      </div>
      <LinkLeadDialog open={open} onOpenChange={setOpen} workspaceId={workspaceId} conversation={conversation} />
      <CreateLeadDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        workspaceId={workspaceId}
        conversationId={conversation.id}
        onDone={() =>
          mutate(
            (key) =>
              typeof key === "string" &&
              (key === `/v1/${workspaceId}/conversations/${conversation.id}/` || key.includes(`/v1/${workspaceId}/conversations/?`)),
            undefined,
            { revalidate: true },
          )
        }
      />
    </>
  );
}

/** The summary tab once the AI pass is done: hero summary, captured details, link to lead, then the rest. */
export function SummaryView({ conversation, workspaceId }: { conversation: Conversation; workspaceId: string | undefined }) {
  const analysis = conversation.analysis!;
  const level = analysis.interest_level?.level || "";
  const interest = INTEREST[level];
  const tone = interest || NEUTRAL;
  const InterestIcon = tone.icon;
  const details = capturedDetails(analysis);
  const filled = details.filter((detail) => detail.value).length;
  const heading = conversation.title || [conversation.contact_name, conversation.contact_company].filter(Boolean).join(" · ") || "Conversation summary";
  const lines = (analysis.summary || "").split("\n").map((line) => line.trim()).filter(Boolean);
  const who = conversation.contact_name
    ? `You spoke with ${conversation.contact_name}${conversation.contact_company ? ` from ${conversation.contact_company}` : ""}`
    : "";

  return (
    <div className="-mx-3 min-h-0 flex-1 space-y-8 overflow-y-auto px-3 pb-6 pt-2 text-sm text-foreground/85 animate-in fade-in slide-in-from-bottom-1 duration-500">
      {/* Summary */}
      <section className="relative overflow-hidden rounded-2xl border border-border/60 bg-card shadow-[0_1px_2px_rgba(15,23,42,0.04),0_12px_32px_-16px_rgba(15,23,42,0.12)]">
        <div aria-hidden className={cn("pointer-events-none absolute inset-0 bg-gradient-to-br", tone.wash)} />
        <div aria-hidden className={cn("pointer-events-none absolute -right-20 -top-24 h-64 w-64 rounded-full blur-3xl", tone.glow)} />
        <div className="relative px-6 pb-5 pt-5">
          <div className="flex flex-wrap items-center gap-2">
            <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold ring-1 ring-inset", tone.chip)}>
              <InterestIcon className="h-3 w-3" />
              {tone.label}
            </span>
            {who && <span className="text-xs text-muted-foreground">{who}</span>}
          </div>
          <h2 className="mt-4 text-[21px] font-semibold leading-tight tracking-[-0.015em] text-foreground">{heading}</h2>
          {lines.length > 0 && (
            <div className="mt-3 space-y-1.5 text-[14px] leading-relaxed text-foreground/75">
              {lines.map((line, i) => (
                <p key={i} className={cn(i === 0 && "text-foreground/90")}>{line}</p>
              ))}
            </div>
          )}
          {interest && analysis.interest_level?.reason && (
            <p className="mt-5 flex gap-2 border-t border-border/50 pt-4 text-[12.5px] leading-relaxed text-muted-foreground">
              <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground/70" />
              <span>
                <span className="font-medium text-foreground/80">Why {interest.label.toLowerCase()}: </span>
                {analysis.interest_level.reason}
              </span>
            </p>
          )}
        </div>
      </section>

      {/* Captured details */}
      <section>
        <div className="mb-3 flex items-baseline justify-between">
          <h3 className="text-[11px] font-medium uppercase tracking-[0.08em] text-muted-foreground">What we captured</h3>
          <span className="text-[11px] text-muted-foreground">{filled ? `${filled} detail${filled === 1 ? "" : "s"}` : "Nothing about the visitor"}</span>
        </div>
        <div className="grid gap-2.5 sm:grid-cols-2">
          {details.map((detail) => <DetailBox key={detail.key} detail={detail} />)}
        </div>
      </section>

      <LeadLinkCard conversation={conversation} workspaceId={workspaceId} />

      {!!analysis.key_points?.length && (
        <section>
          <h3 className="mb-3 text-[11px] font-medium uppercase tracking-[0.08em] text-muted-foreground">Key points</h3>
          <ul className="space-y-2">
            {analysis.key_points.map((point, i) => (
              <li key={i} className="flex gap-3 leading-relaxed">
                <span className="mt-[9px] h-1 w-1 shrink-0 rounded-full bg-muted-foreground/60" />
                {point}
              </li>
            ))}
          </ul>
        </section>
      )}
      {!!analysis.action_items?.length && (
        <section>
          <h3 className="mb-3 text-[11px] font-medium uppercase tracking-[0.08em] text-muted-foreground">Next steps</h3>
          <ul className="divide-y divide-border/60">
            {analysis.action_items.map((item, i) => (
              <li key={i} className="flex items-start gap-3 py-2.5 leading-relaxed">
                <Circle className="mt-1 h-3.5 w-3.5 shrink-0 text-muted-foreground/50" />
                {item}
              </li>
            ))}
          </ul>
        </section>
      )}
      {!!analysis.products_or_topics?.length && (
        <div className="flex flex-wrap gap-1.5">
          {analysis.products_or_topics.map((topic) => (
            <span key={topic} className="rounded-md bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">{topic}</span>
          ))}
        </div>
      )}
    </div>
  );
}
