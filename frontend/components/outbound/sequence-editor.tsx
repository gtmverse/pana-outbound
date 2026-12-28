/** Full-screen sequence editor: plan on the left, flow canvas in the middle, step editor on the right. */
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  Clock,
  Eye,
  Linkedin,
  ListOrdered,
  Loader2,
  Mail,
  MessageSquare,
  Minus,
  PenLine,
  Plus,
  Send,
  Sparkles,
  Trash2,
  UserPlus,
  Wand2,
  X,
  Zap,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { AgentAvatar } from "@/components/outbound/agents";
import { GROUP_ICON, VariableField, type VariableFieldHandle } from "@/components/outbound/variable-field";
import { LIME_BTN, MONO_LABEL } from "@/components/outbound/setup-ui";
import { cn } from "@/lib/utils";
import {
  MAX_STEPS,
  MAX_WAIT,
  NOTE_MAX,
  PRESETS,
  WRITE_COST,
  VARIABLES,
  stepVariableProblems,
  carryCopy,
  describePlan,
  mk,
  needsCopy,
  planProblems,
  presetOf,
  renderSample,
  stepProblem,
  withDays,
} from "@/lib/sequencePlan";
import type { ChannelAction, ChannelStep } from "@/lib/outbound";

export const LI_BLUE = "#0a66c2";

export const ACTIONS: Record<ChannelAction, { label: string; short: string; icon: typeof Mail; summary: string; rule?: string }> = {
  email: { label: "Send email", short: "Email", icon: Mail, summary: "Sent from your mailboxes, weekdays 9–5. Quill tailors it to each prospect." },
  view_profile: { label: "View profile", short: "LinkedIn check", icon: Eye, summary: "A light first touch: they see you in “Who viewed my profile”." },
  invite: {
    label: "Connection request",
    short: "Connection request",
    icon: UserPlus,
    summary: "A connection request from your LinkedIn account.",
    rule: "Messages after this only go out if they accept. If they ignore it, those are skipped and the rest continues.",
  },
  message: { label: "LinkedIn message", short: "LinkedIn message", icon: MessageSquare, summary: "A direct message, only once they've accepted your request." },
};

export function StepIcon({ action, size = "md" }: { action: ChannelAction; size?: "xs" | "sm" | "md" }) {
  const I = ACTIONS[action].icon;
  const email = action === "email";
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center justify-center",
        size === "md" && "h-8 w-8 rounded-lg",
        size === "sm" && "h-6 w-6 rounded-md",
        size === "xs" && "h-4 w-4 rounded",
        email ? "border border-gray-200 bg-white text-[#ea4335] dark:border-border dark:bg-card" : "bg-[#0a66c2] text-white",
      )}
    >
      <I className={size === "md" ? "h-4 w-4" : size === "sm" ? "h-3.5 w-3.5" : "h-2.5 w-2.5"} />
    </span>
  );
}

/** "1 · LinkedIn check › 2 · Email · day 1 › …" */
export function SequenceChips({ steps, dimFrom }: { steps: ChannelStep[]; dimFrom?: number }) {
  const timed = withDays(steps);
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {timed.map((s, i) => (
        <span key={i} className={cn("flex items-center gap-1.5", dimFrom !== undefined && i >= dimFrom && "opacity-40")}>
          <span className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-2 py-1 text-[11px] font-medium text-gray-800 dark:border-border dark:bg-card dark:text-foreground">
            <StepIcon action={s.action} size="xs" />
            {i + 1} · {ACTIONS[s.action].short}
            {s.action === "email" && s.day ? ` · day ${s.day}` : ""}
          </span>
          {i < timed.length - 1 ? <span className="text-gray-300">›</span> : null}
        </span>
      ))}
    </div>
  );
}

/* ---------- editing pieces ---------- */

function DayStepper({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  return (
    <div className="inline-flex items-center rounded-lg border border-gray-200 bg-white dark:border-border dark:bg-background">
      <button type="button" aria-label="Fewer days" disabled={value <= 0} onClick={() => onChange(Math.max(0, value - 1))}
        className="flex h-7 w-7 items-center justify-center text-gray-500 hover:bg-gray-100 disabled:opacity-30 dark:hover:bg-muted">
        <Minus className="h-3 w-3" />
      </button>
      <span className="min-w-[3.5rem] text-center text-xs font-semibold tabular-nums">{value} {value === 1 ? "day" : "days"}</span>
      <button type="button" aria-label="More days" disabled={value >= MAX_WAIT} onClick={() => onChange(Math.min(MAX_WAIT, value + 1))}
        className="flex h-7 w-7 items-center justify-center text-gray-500 hover:bg-gray-100 disabled:opacity-30 dark:hover:bg-muted">
        <Plus className="h-3 w-3" />
      </button>
    </div>
  );
}

function AddMenu({ steps, at, onAdd, trigger }: { steps: ChannelStep[]; at: number; onAdd: (a: ChannelAction, at: number) => void; trigger: ReactNode }) {
  const invitesBefore = steps.slice(0, at).some((s) => s.action === "invite");
  const hasInvite = steps.some((s) => s.action === "invite");
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild disabled={steps.length >= MAX_STEPS}>{trigger}</DropdownMenuTrigger>
      <DropdownMenuContent align="center" className="w-60">
        {(["email", "linkedin"] as const).map((ch, gi) => (
          <div key={ch}>
            {gi ? <DropdownMenuSeparator /> : null}
            <DropdownMenuLabel className="text-[11px] uppercase tracking-wide text-gray-400">{ch === "email" ? "Email" : "LinkedIn"}</DropdownMenuLabel>
            {(Object.keys(ACTIONS) as ChannelAction[])
              .filter((a) => (a === "email") === (ch === "email"))
              .map((a) => {
                const off = (a === "invite" && hasInvite) || (a === "message" && !invitesBefore);
                return (
                  <DropdownMenuItem key={a} disabled={off} onSelect={() => onAdd(a, at)} className="gap-2.5 py-2">
                    <StepIcon action={a} size="sm" />
                    <span className="flex-1">
                      <span className="block text-sm">{ACTIONS[a].label}</span>
                      {off ? (
                        <span className="block text-[11px] text-gray-400">
                          {a === "invite" ? "Already in the sequence" : "Needs a connection request above"}
                        </span>
                      ) : null}
                    </span>
                  </DropdownMenuItem>
                );
              })}
          </div>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function StepEditor({
  steps,
  index,
  writing,
  senderLabel,
  onChange,
  onRewrite,
  locked = false,
  noAi = false,
}: {
  steps: ChannelStep[];
  index: number;
  writing: boolean;
  senderLabel: string;
  onChange: (s: ChannelStep[], select?: number) => void;
  onRewrite: (i: number) => void;
  /** People are in the sequence: steps can't move or go. */
  locked?: boolean;
  /** Manual: you write everything, Quill offers nothing. */
  noAi?: boolean;
}) {
  const [view, setView] = useState<"edit" | "preview">("edit");
  const subjectRef = useRef<VariableFieldHandle>(null);
  const bodyRef = useRef<VariableFieldHandle>(null);
  const focused = useRef<"subject" | "body">("body");
  useEffect(() => setView("edit"), [index]);
  const timed = withDays(steps);
  const s = timed[index];
  if (!s) return null;
  const meta = ACTIONS[s.action];
  const problem = stepProblem(steps, index);
  const set = (patch: Partial<ChannelStep>) => onChange(steps.map((x, j) => (j === index ? { ...x, ...patch } : x)), index);
  const hasOtherInvite = steps.some((x, j) => j !== index && x.action === "invite");
  const inviteBefore = steps.slice(0, index).some((x) => x.action === "invite");
  const writes = s.action !== "view_profile";
  const missing = needsCopy(s);
  const li = s.action !== "email";

  const insert = (key: string) => {
    const target = s.action === "email" && focused.current === "subject" ? subjectRef : bodyRef;
    target.current?.insert(key);
  };
  const varProblems = stepVariableProblems(s);

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between gap-2 border-b border-gray-100 px-5 py-3 dark:border-border">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" className="flex min-w-0 items-center gap-2 whitespace-nowrap text-sm font-semibold text-gray-950 hover:opacity-80 dark:text-foreground">
              <StepIcon action={s.action} size="sm" />
              Step {index + 1} · {meta.short}
              <ChevronDown className="h-3.5 w-3.5 text-gray-400" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-56">
            <DropdownMenuLabel className="text-[11px] uppercase tracking-wide text-gray-400">Change step type</DropdownMenuLabel>
            {(Object.keys(ACTIONS) as ChannelAction[]).map((a) => {
              const off = a !== s.action && ((a === "invite" && hasOtherInvite) || (a === "message" && !inviteBefore));
              return (
                <DropdownMenuItem key={a} disabled={off} className="gap-2.5"
                  onSelect={() => a !== s.action && onChange(steps.map((x, j) => (j === index ? mk(a, x.wait_days) : x)), index)}>
                  <StepIcon action={a} size="sm" />
                  <span className="flex-1 text-sm">{ACTIONS[a].label}</span>
                  {a === s.action ? <Check className="h-3.5 w-3.5" /> : null}
                </DropdownMenuItem>
              );
            })}
          </DropdownMenuContent>
        </DropdownMenu>
        {writes ? (
          <div className="flex rounded-lg border border-gray-200 p-0.5 dark:border-border">
            {(["edit", "preview"] as const).map((v) => (
              <button key={v} type="button" onClick={() => setView(v)}
                className={cn("flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium capitalize", view === v ? "bg-gray-950 text-white dark:bg-foreground dark:text-background" : "text-gray-500")}>
                {v === "edit" ? <PenLine className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                {v}
              </button>
            ))}
          </div>
        ) : null}
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <p className="mb-1.5 text-xs font-medium text-gray-700 dark:text-foreground">Sender</p>
            <div className="flex h-9 items-center gap-2 truncate rounded-lg border border-gray-200 bg-gray-50 px-2.5 text-xs text-gray-700 dark:border-border dark:bg-background/40 dark:text-foreground">
              {li ? <Linkedin className="h-3.5 w-3.5 shrink-0" style={{ color: LI_BLUE }} /> : <Mail className="h-3.5 w-3.5 shrink-0 text-[#ea4335]" />}
              <span className="truncate">{senderLabel}</span>
            </div>
          </div>
          <div>
            <p className="mb-1.5 text-xs font-medium text-gray-700 dark:text-foreground">{index === 0 ? "Start after" : "Wait after previous"}</p>
            <DayStepper value={s.wait_days} onChange={(n) => set({ wait_days: n })} />
          </div>
        </div>

        {!writes ? (
          <div className="rounded-xl border border-dashed border-gray-200 px-4 py-8 text-center dark:border-border">
            <Eye className="mx-auto h-5 w-5" style={{ color: LI_BLUE }} />
            <p className="mt-2 text-sm font-medium text-gray-900 dark:text-foreground">Nothing to write</p>
            <p className="mt-1 text-xs text-gray-500">{meta.summary}</p>
          </div>
        ) : missing && writing ? (
          <div className="space-y-3 rounded-xl border border-gray-200 p-4 dark:border-border">
            <p className="flex items-center gap-2 text-xs font-medium text-[#3f6d12]"><Sparkles className="h-3.5 w-3.5 animate-pulse" /> Quill is writing this step…</p>
            {[90, 70, 84, 55].map((w) => <div key={w} className="h-3 animate-pulse rounded bg-gray-200 dark:bg-muted" style={{ width: `${w}%` }} />)}
          </div>
        ) : view === "preview" ? (
          <Preview step={s} senderLabel={senderLabel} />
        ) : (
          <>
            {s.action === "email" ? (
              <div>
                <p className="mb-1.5 text-xs font-medium text-gray-700 dark:text-foreground">Subject line</p>
                <VariableField
                  ref={subjectRef}
                  channel="email"
                  value={s.subject ?? ""}
                  placeholder="A short, specific subject. Type { for variables"
                  onChange={(v) => set({ subject: v })}
                  onFocus={() => (focused.current = "subject")}
                  className="h-9 w-full rounded-lg border border-gray-200 bg-white px-3 text-sm outline-none focus:border-gray-400 dark:border-border dark:bg-background"
                />
              </div>
            ) : null}
            {s.action === "invite" ? (
              <label className="flex items-center justify-between rounded-lg bg-gray-50 px-3 py-2 text-xs dark:bg-background/40">
                <span className="text-gray-700 dark:text-foreground">Add a personal note</span>
                <input type="checkbox" className="h-4 w-4 accent-[#0a66c2]" checked={s.text !== ""} onChange={(e) => set({ text: e.target.checked ? "Hi {first_name}, " : "" })} />
              </label>
            ) : null}
            {s.action === "invite" && s.text === "" ? (
              <p className="py-4 text-center text-xs text-gray-500">The request goes out without a note. Notes often get more accepts.</p>
            ) : (
              <div>
                <p className="mb-1.5 text-xs font-medium text-gray-700 dark:text-foreground">{s.action === "invite" ? "Note" : "Message"}</p>
                <div className="rounded-lg border border-gray-200 bg-white px-3 py-2.5 focus-within:border-gray-400 dark:border-border dark:bg-background">
                  <VariableField
                    multiline
                    ref={bodyRef}
                    channel={s.channel}
                    value={s.action === "email" ? s.body ?? "" : s.text ?? ""}
                    onChange={(v) => set(s.action === "email" ? { body: v } : { text: v })}
                    onFocus={() => (focused.current = "body")}
                    placeholder={s.action === "email" ? "Hi {lead_first_name},\n\n… Type { to add a variable." : "Hi {first_name}, … Type { to add a variable."}
                    className="block w-full resize-none bg-transparent text-sm leading-relaxed outline-none [field-sizing:content]"
                    style={{ minHeight: s.action === "email" ? "13rem" : "7rem" }}
                  />
                  {s.action === "invite" ? (
                    <p className={cn("text-right text-[11px] tabular-nums", (s.text?.length ?? 0) > NOTE_MAX ? "font-semibold text-red-600" : "text-gray-400")}>
                      {s.text?.length ?? 0} / {NOTE_MAX}
                    </p>
                  ) : null}
                </div>
              </div>
            )}
            {varProblems.length ? (
              <ul className="space-y-1 rounded-lg bg-red-50 px-3 py-2 text-[11px] text-red-800 dark:bg-red-950/30 dark:text-red-200">
                {varProblems.map((m) => <li key={m}>{m}. It would reach the prospect exactly as typed.</li>)}
              </ul>
            ) : null}
            <div className="flex flex-wrap items-center gap-2">
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button type="button" onMouseDown={(e) => e.preventDefault()}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 text-xs font-medium hover:bg-gray-50 dark:border-border dark:bg-card">
                    <Plus className="h-3.5 w-3.5" /> Insert variable
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="max-h-80 w-64 overflow-y-auto">
                  {(["Prospect", "Company", "Quill", "You"] as const).map((g) => {
                    const items = VARIABLES[s.channel].filter((v) => v.group === g);
                    if (!items.length) return null;
                    const Icon = GROUP_ICON[g];
                    return (
                      <div key={g}>
                        <DropdownMenuLabel className="text-[10px] uppercase tracking-wide text-gray-400">{g === "Quill" ? "Written by Quill" : g}</DropdownMenuLabel>
                        {items.map((v) => (
                          <DropdownMenuItem key={v.key} onSelect={() => insert(v.key)} className="gap-2">
                            <Icon className="h-3.5 w-3.5 text-gray-500" />
                            <span className="flex-1 text-[13px]">{v.label}</span>
                            <span className="font-mono text-[10px] text-gray-400">{`{${v.key}}`}</span>
                          </DropdownMenuItem>
                        ))}
                      </div>
                    );
                  })}
                  <p className="px-2 pb-1.5 pt-2 text-[11px] text-gray-400">Tip: type {"{"} in the text to pick one.</p>
                </DropdownMenuContent>
              </DropdownMenu>
              {noAi ? null : <button type="button" disabled={writing} onClick={() => onRewrite(index)}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#eef8d0] px-3 text-xs font-medium text-[#14331f] hover:bg-[#e3f3b5] disabled:opacity-50">
                {writing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <AgentAvatar id="quill" size="xs" />}
                {missing ? "Write" : "Rewrite"} with Quill · {WRITE_COST} credits
              </button>}
            </div>
          </>
        )}

        {writes || problem ? (
          <p className={cn("rounded-lg px-3 py-2 text-[11px]", problem ? "bg-amber-50 text-amber-800" : "bg-gray-50 text-gray-500 dark:bg-background/40")}>
            {problem || (s.action === "email" ? (noAi ? "Your template. You still check and send each person's email yourself." : "Quill uses this as the brief and tailors it to each prospect.") : meta.rule ?? meta.summary)}
          </p>
        ) : null}
      </div>

      <div className={cn("flex items-center justify-between border-t border-gray-100 px-5 py-2.5 dark:border-border", locked && "hidden")}>
        <div className="flex gap-1">
          <button type="button" aria-label="Move up" disabled={index === 0}
            onClick={() => { const n = [...steps]; [n[index - 1], n[index]] = [n[index], n[index - 1]]; onChange(n, index - 1); }}
            className="rounded-md p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-900 disabled:opacity-30 dark:hover:bg-muted"><ArrowUp className="h-3.5 w-3.5" /></button>
          <button type="button" aria-label="Move down" disabled={index === steps.length - 1}
            onClick={() => { const n = [...steps]; [n[index + 1], n[index]] = [n[index], n[index + 1]]; onChange(n, index + 1); }}
            className="rounded-md p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-900 disabled:opacity-30 dark:hover:bg-muted"><ArrowDown className="h-3.5 w-3.5" /></button>
        </div>
        <button type="button" disabled={steps.length <= 1} onClick={() => onChange(steps.filter((_, j) => j !== index), Math.max(0, index - 1))}
          className="inline-flex items-center gap-1 text-xs font-medium text-gray-400 hover:text-red-600 disabled:opacity-30">
          <Trash2 className="h-3.5 w-3.5" /> Remove step
        </button>
      </div>
    </div>
  );
}

function Preview({ step, senderLabel }: { step: ChannelStep; senderLabel: string }) {
  if (step.action === "email") {
    return (
      <div className="overflow-hidden rounded-xl border border-gray-200 shadow-sm dark:border-border">
        <div className="space-y-1 border-b border-gray-100 bg-gray-50 px-4 py-3 text-xs dark:border-border dark:bg-background/40">
          <p><span className="inline-block w-10 text-gray-400">From</span>{senderLabel}</p>
          <p><span className="inline-block w-10 text-gray-400">To</span>Alex Rivera · Head of Sales, Northwind</p>
          <p className="pt-1 text-sm font-semibold">{renderSample(step.subject ?? "") || "(no subject)"}</p>
        </div>
        <p className="whitespace-pre-wrap px-4 py-4 text-sm leading-relaxed">{renderSample(step.body ?? "")}</p>
      </div>
    );
  }
  return (
    <div className="rounded-xl bg-[#f4f2ee] p-4 dark:bg-background/40">
      <div className="mb-3 flex items-center gap-2">
        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-gray-300 text-[11px] font-semibold text-gray-700">AR</span>
        <div>
          <p className="text-xs font-semibold">Alex Rivera</p>
          <p className="text-[11px] text-gray-500">Head of Sales at Northwind</p>
        </div>
      </div>
      <div className="rounded-2xl rounded-tl-md bg-white p-3 text-sm leading-relaxed shadow-sm dark:bg-card">
        {step.action === "invite" ? <p className="mb-1 text-[11px] font-semibold" style={{ color: LI_BLUE }}>Invitation note</p> : null}
        <p className="whitespace-pre-wrap">{step.action === "invite" && step.text === "" ? "Connection request, no note." : renderSample(step.text ?? "")}</p>
      </div>
    </div>
  );
}

/* ---------- canvas ---------- */

function Node({ step, index, selected, writing, onClick, accepted }: {
  step: ChannelStep & { day: number };
  index: number;
  selected: boolean;
  writing: boolean;
  onClick: () => void;
  accepted?: boolean;
}) {
  const missing = needsCopy(step);
  const text =
    step.action === "email" ? step.subject : step.action === "view_profile" ? "Visits their profile" : step.action === "invite" && step.text === "" ? "No note" : step.text;
  return (
    <div className="relative w-[300px]">
      <div className={cn("rounded-2xl border p-1.5 transition", selected ? "border-[#9bc53d] bg-[#eef8d0] ring-1 ring-[#c8f04a]" : "border-gray-200 bg-gray-50 dark:border-border dark:bg-background/40")}>
        <p className="flex items-center gap-1.5 px-2 pb-1.5 pt-0.5 text-[11px] text-gray-500">
          <Clock className="h-3 w-3" />
          {index === 0 && !step.wait_days ? "Send right away" : step.wait_days ? `Wait ${step.wait_days} day${step.wait_days === 1 ? "" : "s"}` : "Same day"}
          <span className="ml-auto font-mono text-[10px] text-gray-400">D{step.day}</span>
          {accepted ? <span className="rounded-full bg-white px-1.5 text-[10px] font-medium text-emerald-700 ring-1 ring-emerald-200">If accepted</span> : null}
        </p>
        <button type="button" onClick={onClick}
          className="flex w-full items-center gap-3 rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-left shadow-sm hover:border-gray-300 dark:border-border dark:bg-card">
          <StepIcon action={step.action} />
          <div className="min-w-0 flex-1">
            <p className="text-[13px] font-medium text-gray-950 dark:text-foreground">{index + 1}. {ACTIONS[step.action].label}</p>
            {missing && writing ? (
              <div className="mt-1 h-2.5 w-2/3 animate-pulse rounded bg-gray-200 dark:bg-muted" />
            ) : (
              <p className={cn("truncate text-[11px]", missing ? "italic text-gray-400" : "text-gray-500")}>
                {missing ? "Not written yet" : renderSample(text ?? "")}
              </p>
            )}
          </div>
          <span className={cn("flex h-5 w-5 shrink-0 items-center justify-center rounded-full border", missing ? "border-dashed border-gray-300" : "border-emerald-500 text-emerald-600")}>
            {missing ? null : <Check className="h-3 w-3" strokeWidth={3} />}
          </span>
        </button>
      </div>
    </div>
  );
}

function Connector({ steps, at, onAdd, label }: { steps: ChannelStep[]; at: number; onAdd: (a: ChannelAction, at: number) => void; label?: ReactNode }) {
  return (
    <div className="flex flex-col items-center">
      <span className="h-3 w-px bg-gray-300 dark:bg-border" />
      <AddMenu
        steps={steps}
        at={at}
        onAdd={onAdd}
        trigger={
          <button type="button" aria-label="Insert a step here"
            className="flex h-5 w-5 items-center justify-center rounded-full border border-gray-300 bg-white text-gray-400 hover:border-gray-500 hover:text-gray-900 dark:border-border dark:bg-card">
            <Plus className="h-3 w-3" />
          </button>
        }
      />
      {label}
      <span className="h-3 w-px bg-gray-300 dark:bg-border" />
    </div>
  );
}

/* ---------- overlay ---------- */

export function SequenceEditor({
  open,
  onClose,
  title,
  steps,
  onChange,
  selected,
  onSelect,
  writing,
  onWriteMissing,
  onRewrite,
  mailboxLabel,
  linkedinLabel,
  statusLabel = "Draft",
  onDone,
  doneLabel = "Done",
  saving = false,
  locked = false,
  saved = false,
  stepBadge,
  noAi = false,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  steps: ChannelStep[];
  onChange: (s: ChannelStep[], select?: number) => void;
  selected: number;
  onSelect: (i: number) => void;
  writing: boolean;
  onWriteMissing: () => void;
  onRewrite: (i: number) => void;
  mailboxLabel: string;
  linkedinLabel: string;
  /** Pill next to the title ("Draft", "Live"...). */
  statusLabel?: string;
  /** Saved segment: Done saves (onDone); without it Done just closes. */
  onDone?: () => void;
  doneLabel?: string;
  saving?: boolean;
  /** People are in the sequence: words and waits only, no adding or removing steps. */
  locked?: boolean;
  /** Editing a segment that exists: no presets, LinkedIn steps are fixed. */
  saved?: boolean;
  /** Extra line under a step on the canvas (e.g. its analytics). */
  stepBadge?: (index: number) => ReactNode;
  /** Manual: no Quill writing anywhere in the builder. */
  noAi?: boolean;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  if (!open) return null;

  const timed = withDays(steps);
  const usesLi = steps.some((s) => s.channel === "linkedin");
  const preset = presetOf(steps);
  const problems = planProblems(steps);
  const unwritten = steps.filter(needsCopy).length;
  const inviteAt = steps.findIndex((s) => s.action === "invite");
  const add = (a: ChannelAction, at: number) => {
    const next = [...steps];
    next.splice(at, 0, mk(a, at === 0 ? 0 : 2));
    onChange(next, at);
  };
  const cur = timed[selected];

  return (
    <div className="fixed inset-0 z-[60] flex flex-col bg-white dark:bg-background">
      {/* top bar */}
      <header className="flex h-14 shrink-0 items-center gap-3 border-b border-gray-200 px-4 dark:border-border">
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#eef8d0] text-[#14331f]"><Send className="h-4 w-4" /></span>
        <p className="truncate text-sm font-semibold text-gray-950 dark:text-foreground">{title}</p>
        <span className="rounded-full border border-gray-200 px-2 py-0.5 text-[11px] text-gray-500 dark:border-border">{statusLabel}</span>
        <span className="ml-4 hidden items-center gap-1.5 rounded-lg bg-[#eef8d0] px-2.5 py-1 text-xs font-medium text-[#14331f] md:inline-flex">
          <ListOrdered className="h-3.5 w-3.5" /> Sequence
          <span className="rounded bg-white/70 px-1 text-[10px]">{steps.length}</span>
        </span>
        <div className="ml-auto flex items-center gap-2">
          {problems.length ? <span className="hidden text-xs text-amber-700 sm:inline">{problems[0]}</span> : null}
          <button type="button" onClick={onDone ?? onClose} disabled={saving || (!!onDone && !!problems.length)} className={LIME_BTN}>
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />} {doneLabel}
          </button>
          <button type="button" aria-label="Close" onClick={onClose} className="flex h-8 w-8 items-center justify-center rounded-full border border-gray-200 text-gray-500 hover:text-gray-900 dark:border-border">
            <X className="h-4 w-4" />
          </button>
        </div>
      </header>

      <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-[minmax(0,1fr)_400px] lg:grid-cols-[280px_minmax(0,1fr)_420px]">
        {/* left: plan */}
        <aside className="hidden min-h-0 flex-col overflow-y-auto border-r border-gray-200 p-4 lg:flex dark:border-border">
          <p className="flex items-center gap-2 text-[13px] font-semibold text-gray-950 dark:text-foreground">
            <AgentAvatar id="atlas" size="xs" /> Build the sequence
          </p>
          <div className="mt-4 rounded-xl bg-[#eef8d0] p-3 text-xs leading-relaxed text-[#14331f]">{describePlan(steps)}</div>
          {saved ? (
            <p className="mt-6 rounded-xl border border-gray-200 p-3 text-[11px] leading-relaxed text-gray-500 dark:border-border">
              {locked
                ? "People are already in this sequence. You can change the words and the waits; new people get the new version."
                : "Nobody is in this sequence yet, so you can still add, remove and reorder emails."}{" "}
              People Quill already wrote for keep their own emails.
            </p>
          ) : null}
          <p className={cn(MONO_LABEL, "mt-6", saved && "hidden")}>Start from</p>
          <div className={cn("mt-2 space-y-2", saved && "hidden")}>
            {PRESETS.map((p) => (
              <button key={p.id} type="button" onClick={() => onChange(carryCopy(steps, p.steps), 0)}
                className={cn("w-full rounded-xl border p-3 text-left transition", preset === p.id ? "border-[#9bc53d] bg-[#f6fbe6] ring-1 ring-[#c8f04a]" : "border-gray-200 hover:border-gray-300 dark:border-border")}>
                <p className="flex items-center justify-between text-[13px] font-medium text-gray-950 dark:text-foreground">
                  {p.title}
                  {preset === p.id ? <Check className="h-3.5 w-3.5 text-[#3f6d12]" /> : null}
                </p>
                <p className="mt-0.5 text-[11px] text-gray-500">{p.desc}</p>
                <div className="mt-2 flex gap-1">{p.steps.map((s, i) => <StepIcon key={i} action={s.action} size="xs" />)}</div>
              </button>
            ))}
          </div>
          {noAi ? (
            <p className="mt-6 text-xs text-gray-500">{steps.length ? "You write every step. Leave a message empty to write it per person later." : "Start empty: add the steps you want, in order."}</p>
          ) : unwritten ? (
            <button type="button" disabled={writing || !!problems.length} onClick={onWriteMissing}
              className="mt-6 inline-flex items-center justify-center gap-1.5 rounded-xl border border-dashed border-[#9bc53d] px-3 py-2.5 text-xs font-medium text-[#3f6d12] hover:bg-[#f6fbe6] disabled:opacity-50">
              {writing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Wand2 className="h-3.5 w-3.5" />}
              Write {unwritten} missing message{unwritten === 1 ? "" : "s"} · {WRITE_COST} credits
            </button>
          ) : (
            <p className="mt-6 flex items-center gap-1.5 text-xs text-emerald-700"><Check className="h-3.5 w-3.5" /> Every step has a message</p>
          )}
          <p className="mt-auto pt-6 text-[11px] text-gray-400">
            <Zap className="mr-1 inline h-3 w-3" />A reply on any channel stops the rest for that person.
          </p>
        </aside>

        {/* middle: canvas */}
        <main className="min-h-0 overflow-auto bg-[#f5f6f2] [background-image:radial-gradient(#d9dccf_1px,transparent_1px)] [background-size:18px_18px] dark:bg-background">
          <div className="flex min-w-fit flex-col items-center px-6 py-6">
            <span className="mb-4 inline-flex items-center gap-1.5 rounded-full border border-gray-200 bg-white px-3 py-1 text-[11px] font-medium text-gray-700 dark:border-border dark:bg-card">
              <ListOrdered className="h-3 w-3" /> {steps.length} steps · {usesLi ? "email & LinkedIn" : "email"}
            </span>
            <div className="grid w-[320px] grid-cols-3 gap-3 rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-[11px] dark:border-border dark:bg-card">
              <div className="min-w-0">
                <p className="text-gray-400">LinkedIn</p>
                <p className="mt-0.5 flex items-center gap-1 truncate font-medium text-gray-800 dark:text-foreground">
                  <Linkedin className="h-3 w-3 shrink-0" style={{ color: LI_BLUE }} />
                  <span className="truncate">{usesLi ? linkedinLabel : "Not used"}</span>
                </p>
              </div>
              <div className="min-w-0">
                <p className="text-gray-400">Mailbox</p>
                <p className="mt-0.5 flex items-center gap-1 truncate font-medium text-gray-800 dark:text-foreground">
                  <Mail className="h-3 w-3 shrink-0 text-[#ea4335]" />
                  <span className="truncate">{mailboxLabel}</span>
                </p>
              </div>
              <div>
                <p className="text-gray-400">Schedule</p>
                <p className="mt-0.5 font-medium text-gray-800 dark:text-foreground">Mon–Fri, 9–5</p>
              </div>
            </div>
            {locked ? <span className="h-6 w-px bg-gray-300 dark:bg-border" /> : <Connector steps={steps} at={0} onAdd={add} />}
            {timed.map((s, i) => (
              <div key={i} className="flex flex-col items-center">
                <Node step={s} index={i} selected={i === selected} writing={writing} onClick={() => onSelect(i)} accepted={s.action === "message" && inviteAt >= 0 && inviteAt < i} />
                {stepBadge ? <div className="mt-1.5">{stepBadge(i)}</div> : null}
                {i === inviteAt && steps.slice(i + 1).some((x) => x.action === "message") ? (
                  <div className="mt-2 flex gap-2 text-[11px]">
                    <span className="rounded-full bg-white px-2 py-0.5 font-medium text-emerald-700 ring-1 ring-emerald-200">● Accepted → messages go out</span>
                    <span className="rounded-full bg-white px-2 py-0.5 font-medium text-pink-600 ring-1 ring-pink-200">● Ignored → messages skipped</span>
                  </div>
                ) : null}
                {locked ? (i < timed.length - 1 ? <span className="h-6 w-px bg-gray-300 dark:bg-border" /> : null) : <Connector steps={steps} at={i + 1} onAdd={add} />}
              </div>
            ))}
            {locked ? null : <AddMenu
              steps={steps}
              at={steps.length}
              onAdd={add}
              trigger={
                <button type="button" className="inline-flex items-center gap-1.5 rounded-full border border-gray-200 bg-white px-4 py-2 text-xs font-medium shadow-sm hover:bg-gray-50 disabled:opacity-40 dark:border-border dark:bg-card">
                  <Plus className="h-3.5 w-3.5" /> Add step
                </button>
              }
            />}
          </div>
        </main>

        {/* right: step */}
        <aside className="min-h-0 border-l border-gray-200 dark:border-border">
          {cur && saved && cur.channel === "linkedin" ? (
            <div className="p-5">
              <p className="flex items-center gap-2 text-sm font-semibold text-gray-950 dark:text-foreground">
                <StepIcon action={cur.action} size="sm" /> Step {selected + 1} · {ACTIONS[cur.action].label}
              </p>
              {cur.text ? <p className="mt-4 whitespace-pre-line rounded-xl bg-gray-50 p-3 text-[13px] text-gray-700 dark:bg-background/40 dark:text-foreground">{cur.text}</p> : null}
              <p className="mt-3 text-xs text-gray-500">LinkedIn steps are fixed once the segment is created. You can edit the emails.</p>
            </div>
          ) : cur ? (
            <StepEditor
              steps={steps}
              index={selected}
              writing={writing}
              senderLabel={cur.channel === "linkedin" ? linkedinLabel : mailboxLabel}
              onChange={onChange}
              onRewrite={onRewrite}
              locked={locked}
              noAi={noAi}
            />
          ) : (
            <div className="flex h-full flex-col items-center justify-center px-8 text-center">
              <Plus className="h-5 w-5 text-gray-300" />
              <p className="mt-2 text-sm font-medium text-gray-900 dark:text-foreground">No steps yet</p>
              <p className="mt-1 text-xs text-gray-500">Add an email or LinkedIn step from the canvas. You decide what goes in each one.</p>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
