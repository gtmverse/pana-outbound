import { CheckCircle2, Circle, Loader2, Sparkles } from "lucide-react";

import { cn } from "@/lib/utils";

/** Shown after Stop. The steps follow the real status: finishing = saving, processing = the AI pass. */
export function ProcessingSteps({ saved }: { saved: boolean }) {
  const steps = [
    { label: "Recording saved", state: saved ? "done" : "active" },
    { label: "Writing transcript and summary", state: saved ? "active" : "waiting" },
    { label: "Done", state: "waiting" },
  ];
  return (
    <div className="flex flex-col items-center gap-6 py-16 animate-in fade-in duration-500">
      <Sparkles className="h-5 w-5 animate-pulse text-muted-foreground" strokeWidth={1.5} />
      <div className="text-center">
        <p className="text-sm font-medium text-foreground">Summarising your conversation</p>
        <p className="mt-1 text-xs text-muted-foreground">Usually under a minute. You can keep this page open.</p>
      </div>
      <ul className="space-y-2.5">
        {steps.map((step) => (
          <li
            key={step.label}
            className={cn(
              "flex items-center gap-2.5 text-[13px] transition-colors duration-500",
              step.state === "done" && "text-muted-foreground",
              step.state === "active" && "font-medium text-foreground",
              step.state === "waiting" && "text-muted-foreground/50",
            )}
          >
            {step.state === "done" ? (
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 animate-in zoom-in duration-300" />
            ) : step.state === "active" ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-foreground" />
            ) : (
              <Circle className="h-3.5 w-3.5" />
            )}
            {step.label}
          </li>
        ))}
      </ul>
    </div>
  );
}
