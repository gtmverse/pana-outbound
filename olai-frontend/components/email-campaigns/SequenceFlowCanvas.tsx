// @ts-nocheck
import { useEffect, useState } from "react";
import { Clock, Mail, Plus, Trash2, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { getEntryMode } from "@/lib/sequenceEntry";

function Connector() {
  return (
    <div className="flex justify-center py-1" aria-hidden>
      <div className="w-px h-5 bg-border" />
    </div>
  );
}

function WaitNode({ step, index, canManage, onSaveDelay }) {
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
    if (
      nextDays === (Number(step.delay_days) || 0) &&
      nextHours === (Number(step.delay_hours) || 0)
    ) {
      return;
    }
    setSaving(true);
    try {
      await onSaveDelay?.(step, {
        delay_days: nextDays,
        delay_hours: nextHours,
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rounded-lg border bg-muted/40 p-2.5">
      <div className="flex items-start gap-2">
        <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-sky-500/10 text-sky-700 dark:text-sky-400 mt-0.5">
          <Clock className="h-3.5 w-3.5" />
        </div>
        <div className="min-w-0 flex-1 space-y-2">
          <p className="text-[10px] text-muted-foreground">
            {index === 0
              ? "Wait after start"
              : `Wait before email ${step.step_order}`}
          </p>
          {canManage ? (
            <div className="flex items-center gap-1.5">
              <Input
                type="number"
                min={0}
                className="h-7 w-12 px-1.5 text-xs"
                value={days}
                disabled={saving}
                onChange={(e) => setDays(e.target.value)}
                onBlur={commit}
                onKeyDown={(e) => {
                  if (e.key === "Enter") e.currentTarget.blur();
                }}
                aria-label="Wait days"
              />
              <span className="text-[10px] text-muted-foreground">d</span>
              <Input
                type="number"
                min={0}
                className="h-7 w-12 px-1.5 text-xs"
                value={hours}
                disabled={saving}
                onChange={(e) => setHours(e.target.value)}
                onBlur={commit}
                onKeyDown={(e) => {
                  if (e.key === "Enter") e.currentTarget.blur();
                }}
                aria-label="Wait hours"
              />
              <span className="text-[10px] text-muted-foreground">h</span>
            </div>
          ) : (
            <p className="text-xs font-medium">
              {days || hours
                ? `${days ? `${days}d` : ""}${days && hours ? " " : ""}${hours ? `${hours}h` : ""}`
                : "Immediately"}
            </p>
          )}
        </div>
      </div>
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
 * Sequence flow: Start → Wait → Email → …
 * Start is a summary; audience is edited on the Audience tab.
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
}) {
  const sorted = [...steps].sort((a, b) => a.step_order - b.step_order);
  const startSelected = panelMode === "start" && !selectedStepId;

  return (
    <div className="space-y-0">
      <div className="mb-3">
        <h2 className="text-sm font-semibold">Flow</h2>
        <p className="text-xs text-muted-foreground mt-0.5">
          Edit waits and emails here. Change who joins on the Audience tab.
        </p>
      </div>

      <div className="flex flex-col items-stretch">
        <button
          type="button"
          onClick={onSelectStart}
          className={cn(
            "rounded-lg border bg-card p-3 text-left transition-colors",
            "hover:border-primary/40",
            startSelected && "border-primary ring-2 ring-primary/20",
          )}
        >
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
              <Play className="h-3.5 w-3.5" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <p className="text-sm font-medium">Start</p>
                <span className="rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                  {startBadge(triggerType)}
                </span>
              </div>
              <p className="text-[11px] text-muted-foreground truncate">
                {triggerLabel || "Configured on Audience"}
              </p>
            </div>
          </div>
        </button>

        {sorted.map((step, index) => (
          <div key={step.id}>
            <Connector />
            <WaitNode
              step={step}
              index={index}
              canManage={canManage}
              onSaveDelay={onSaveDelay}
            />
            <Connector />
            <div
              className={cn(
                "rounded-lg border bg-card p-3 transition-colors",
                selectedStepId === step.id &&
                  panelMode === "email" &&
                  "border-primary ring-2 ring-primary/20",
                !step.is_enabled && "opacity-60",
              )}
            >
              <button
                type="button"
                className="w-full text-left"
                onClick={() => onSelectStep?.(step)}
              >
                <div className="flex items-start gap-2.5">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
                    <Mail className="h-3.5 w-3.5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-[10px] text-muted-foreground mb-0.5">
                      Email {step.step_order}
                    </p>
                    <p className="text-sm font-medium truncate">
                      {step.subject || "Untitled email"}
                    </p>
                  </div>
                </div>
              </button>
              {canManage && (
                <div className="mt-1.5 flex justify-end">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteStep?.(step);
                    }}
                  >
                    <Trash2 className="h-3.5 w-3.5 text-destructive" />
                  </Button>
                </div>
              )}
            </div>
          </div>
        ))}

        {canManage && (
          <>
            <Connector />
            <Button
              type="button"
              variant="outline"
              className="gap-2 rounded-lg border-dashed"
              onClick={onAddStep}
              disabled={addingStep}
            >
              <Plus className="h-4 w-4" />
              {addingStep ? "Adding…" : "Add email"}
            </Button>
          </>
        )}

        {sorted.length === 0 && !addingStep && (
          <p className="text-center text-[11px] text-muted-foreground pt-3">
            Add your first email after Start.
          </p>
        )}
      </div>
    </div>
  );
}
