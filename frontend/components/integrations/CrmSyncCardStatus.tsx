import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatActiveSyncLabel, type CrmSyncRunStatus } from "@/lib/integrations/crmSync";

type CrmSyncCardStatusProps = {
  run?: CrmSyncRunStatus | null;
  className?: string;
};

export function CrmSyncCardStatus({ run, className }: CrmSyncCardStatusProps) {
  if (!run?.is_active && run?.status !== "queued" && run?.status !== "running") {
    return null;
  }

  const status = (run.status || "").toLowerCase();
  const isQueued = status === "queued";

  return (
    <div
      className={cn(
        "flex items-start gap-2 rounded-lg border px-3 py-2 text-xs",
        isQueued
          ? "border-amber-200 bg-amber-50 text-amber-900"
          : "border-blue-200 bg-blue-50 text-blue-900",
        className,
      )}
    >
      {!isQueued ? (
        <Loader2 className="mt-0.5 h-3.5 w-3.5 shrink-0 animate-spin" />
      ) : null}
      <div className="min-w-0 space-y-0.5">
        <p className="font-medium leading-snug">{formatActiveSyncLabel(run)}</p>
        {run.event_name ? (
          <p className="text-[11px] opacity-80">Event: {run.event_name}</p>
        ) : null}
        {isQueued && run.queue_position && run.queue_position > 1 ? (
          <p className="text-[11px] opacity-80">
            Waiting for the current {run.provider_key} job to finish. Other CRMs can sync in
            parallel.
          </p>
        ) : null}
        {!isQueued && run.max_records ? (
          <p className="text-[11px] opacity-80">
            Importing up to {run.max_records.toLocaleString()} records
          </p>
        ) : null}
      </div>
    </div>
  );
}
