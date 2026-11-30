// @ts-nocheck
import { useEffect, useState } from "react";
import { Check, Mail, Pencil, Play, Plus, Trash2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { getEntryMode } from "@/lib/sequenceEntry";

const LINE = "w-px bg-slate-300 dark:bg-slate-700";

function Connector() {
  return <div className={cn("mx-auto h-5", LINE)} aria-hidden />;
}

function waitText(days, hours) {
  const parts = [];
  if (days) parts.push(`${days} ${days === 1 ? "day" : "days"}`);
  if (hours) parts.push(`${hours} ${hours === 1 ? "hour" : "hours"}`);
  return parts.join(" ");
}

/** Card header: "Send immediately" / "Wait for 2 days", editable in place. */
function WaitHeader({ step, canManage, onSaveDelay }) {
  const [editing, setEditing] = useState(false);
  const [days, setDays] = useState(Number(step.delay_days) || 0);
  const [hours, setHours] = useState(Number(step.delay_hours) || 0);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setDays(Number(step.delay_days) || 0);
    setHours(Number(step.delay_hours) || 0);
  }, [step.id, step.delay_days, step.delay_hours]);

  const commit = async () => {
    const nextDays = Math.max(0, parseInt(days, 10) || 0);
    const nextHours = Math.max(0, parseInt(hours, 10) || 0);
    setDays(nextDays);
    setHours(nextHours);
    setEditing(false);
    if (nextDays === (Number(step.delay_days) || 0) && nextHours === (Number(step.delay_hours) || 0)) return;
    setSaving(true);
    try {
      await onSaveDelay?.(step, { delay_days: nextDays, delay_hours: nextHours });
    } finally {
      setSaving(false);
    }
  };

  const label = waitText(Number(step.delay_days) || 0, Number(step.delay_hours) || 0);

  if (editing) {
    return (
      <div className="flex items-center gap-1.5 border-b border-slate-100 px-4 py-1.5 text-xs text-slate-500 dark:border-slate-800">
        Wait
        <Input
          type="number"
          min={0}
          autoFocus
          className="h-7 w-14 px-1.5 text-xs"
          value={days}
          onChange={(e) => setDays(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && commit()}
          aria-label="Wait days"
        />
        days
        <Input
          type="number"
          min={0}
          className="h-7 w-14 px-1.5 text-xs"
          value={hours}
          onChange={(e) => setHours(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && commit()}
          aria-label="Wait hours"
        />
        hours
        <button
          type="button"
          onClick={commit}
          className="ml-auto rounded-md p-1 text-emerald-600 hover:bg-emerald-50 cursor-pointer"
          aria-label="Save wait"
        >
          <Check className="h-3.5 w-3.5" />
        </button>
      </div>
    );
  }

  return (
    <div className="group/wait flex items-center border-b border-slate-100 px-4 py-2 text-xs text-slate-500 dark:border-slate-800">
      {label ? (
        <span>
          Wait for <span className="font-semibold text-orange-600">{label}</span>
        </span>
      ) : (
        <span className="font-semibold text-orange-600">Send immediately</span>
      )}
      {saving && <span className="ml-2 text-[10px] text-muted-foreground">Saving…</span>}
      {canManage && (
        <button
          type="button"
          onClick={() => setEditing(true)}
          className="ml-auto rounded-md p-1 text-slate-400 opacity-0 transition hover:bg-slate-100 hover:text-foreground group-hover/wait:opacity-100 cursor-pointer dark:hover:bg-slate-800"
          aria-label="Edit wait"
        >
          <Pencil className="h-3 w-3" />
        </button>
      )}
    </div>
  );
}

function startBadge(triggerType) {
  const mode = getEntryMode(triggerType);
  if (mode === "list") return "Audience";
  if (mode === "manual") return "Add people yourself";
  return "Auto";
}

/**
 * Email sequence, lemlist-style: Start card, then one card per email with its
 * wait in the header. Clicking a card opens it in the side panel.
 */
export function SequenceFlowCanvas({
  triggerType,
  triggerLabel,
  steps = [],
  selectedStepId,
  panelMode,
  onSelectStart,
  onSelectStep,
  onSaveDelay,
  onAddStep,
  onDeleteStep,
  canManage = true,
  addingStep = false,
  mailboxCount,
  scheduleLabel,
}) {
  const sorted = [...steps].sort((a, b) => a.step_order - b.step_order);
  const startSelected = panelMode === "start" && !selectedStepId;

  return (
    <div className="flex flex-col items-center px-6 py-8">
      <button
        type="button"
        onClick={onSelectStart}
        className={cn(
          "grid w-[340px] grid-cols-[1fr_auto] divide-x divide-slate-100 rounded-xl border bg-white text-left shadow-sm transition-all cursor-pointer dark:divide-slate-800 dark:bg-card",
          startSelected ? "border-orange-400 ring-2 ring-orange-100 dark:ring-orange-950/60" : "border-slate-200 hover:shadow-md dark:border-slate-800"
        )}
      >
        <div className="min-w-0 px-4 py-3">
          <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
            <Play className="h-3 w-3" /> Start · {startBadge(triggerType)}
          </div>
          <div className="mt-1 truncate text-[13px] font-medium text-foreground">{triggerLabel || "Configured on Leads"}</div>
        </div>
        <div className="px-4 py-3">
          <div className="text-[11px] text-slate-400">Mailboxes</div>
          <div className={cn("mt-1 text-[13px] font-medium", mailboxCount ? "text-foreground" : "text-rose-600")}>
            {mailboxCount ? `${mailboxCount} selected` : "None"}
          </div>
          {scheduleLabel && <div className="text-[11px] text-muted-foreground">{scheduleLabel}</div>}
        </div>
      </button>

      {sorted.map((step) => {
        const selected = selectedStepId === step.id && panelMode === "email";
        return (
          <div key={step.id} className="flex flex-col items-center">
            <Connector />
            <div
              className={cn(
                "group w-[340px] overflow-hidden rounded-xl border bg-white shadow-sm transition-all dark:bg-card",
                selected ? "border-orange-400 ring-2 ring-orange-100 dark:ring-orange-950/60" : "border-slate-200 hover:shadow-md dark:border-slate-800",
                !step.is_enabled && "opacity-60"
              )}
            >
              <WaitHeader step={step} canManage={canManage} onSaveDelay={onSaveDelay} />
              <div className="flex items-center gap-3 px-4 py-3">
                <button type="button" onClick={() => onSelectStep?.(step)} className="flex min-w-0 flex-1 items-center gap-3 text-left cursor-pointer">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-600 dark:bg-blue-950/50">
                    <Mail className="h-4 w-4" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[13px] font-semibold text-foreground">
                      <span className="font-normal text-slate-400">{step.step_order}.</span> Email
                    </span>
                    <span className="block truncate text-[11px] text-muted-foreground">{step.subject || "Untitled email"}</span>
                  </span>
                </button>
                {canManage && (
                  <button
                    type="button"
                    onClick={() => onDeleteStep?.(step)}
                    className="rounded-md p-1.5 text-slate-400 opacity-0 transition hover:bg-red-50 hover:text-red-600 group-hover:opacity-100 cursor-pointer"
                    aria-label="Delete email"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
          </div>
        );
      })}

      {canManage && (
        <>
          <Connector />
          <button
            type="button"
            onClick={onAddStep}
            disabled={addingStep}
            className="flex h-7 items-center gap-1 rounded-full border border-slate-300 bg-white px-3 text-[11px] font-semibold text-slate-600 shadow-sm transition-colors hover:border-orange-400 hover:text-orange-600 disabled:opacity-60 cursor-pointer dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
          >
            <Plus className="h-3 w-3" />
            {addingStep ? "Adding…" : "Add email"}
          </button>
        </>
      )}

      {sorted.length === 0 && !addingStep && (
        <p className="pt-3 text-center text-[11px] text-muted-foreground">Add your first email after Start.</p>
      )}
    </div>
  );
}
