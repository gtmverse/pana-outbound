// @ts-nocheck
import { Plus, Pencil, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

function formatDelay(step) {
  if (!step.delay_days && !step.delay_hours) return "Immediate";
  const parts = [];
  if (step.delay_days) parts.push(`${step.delay_days}d`);
  if (step.delay_hours) parts.push(`${step.delay_hours}h`);
  return `+${parts.join(" ")}`;
}

export function SequenceStepTimeline({
  steps = [],
  onAdd,
  onEdit,
  onDelete,
  canManage = true,
}) {
  const sorted = [...steps].sort((a, b) => a.step_order - b.step_order);

  return (
    <div className="space-y-3">
      {sorted.map((step, index) => (
        <div
          key={step.id}
          className={cn(
            "flex items-center gap-3 rounded-lg border bg-card p-4",
            !step.is_enabled && "opacity-60",
          )}
        >
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-semibold text-primary">
            {step.step_order}
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium truncate">
              {step.subject || "Untitled step"}
            </p>
            <p className="text-xs text-muted-foreground">
              {index === 0 ? formatDelay(step) : `After previous · ${formatDelay(step)}`}
            </p>
          </div>
          {canManage && (
            <div className="flex gap-1">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => onEdit(step)}
              >
                <Pencil className="h-4 w-4" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => onDelete(step)}
              >
                <Trash2 className="h-4 w-4 text-destructive" />
              </Button>
            </div>
          )}
        </div>
      ))}
      {canManage && (
        <Button type="button" variant="outline" className="w-full gap-2" onClick={onAdd}>
          <Plus className="h-4 w-4" />
          Add step
        </Button>
      )}
      {sorted.length === 0 && (
        <p className="text-sm text-muted-foreground text-center py-4">
          No steps yet. Add your first email in the sequence.
        </p>
      )}
    </div>
  );
}
