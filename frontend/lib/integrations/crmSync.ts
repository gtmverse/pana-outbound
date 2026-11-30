import { integrationsClient } from "./client";

const TERMINAL_STATUSES = new Set(["completed", "failed", "partial"]);

export type CrmSyncPreview = {
  total_contacts?: number | null;
  contacts_with_email?: number | null;
  estimate?: boolean;
  message?: string;
  breakdown?: Record<string, number>;
};

export type CrmSyncRunStatus = {
  id?: string;
  status?: string;
  provider_key?: string;
  connection_id?: string;
  event_name?: string;
  created?: number;
  updated?: number;
  skipped?: number;
  failed?: number;
  processed?: number;
  max_records?: number | null;
  total_target?: number | null;
  queue_position?: number | null;
  is_active?: boolean;
  message?: string;
  errors?: string[];
};

export type SyncLimitOption = "all" | "100" | "200" | "custom";

export function resolveMaxRecords(
  limitOption: SyncLimitOption,
  customLimit: string,
): number | undefined {
  if (limitOption === "all") return undefined;
  if (limitOption === "100") return 100;
  if (limitOption === "200") return 200;
  const n = parseInt(customLimit, 10);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function pollSyncRun(
  syncRunId: string,
  {
    intervalMs = 2000,
    timeoutMs = 30 * 60 * 1000,
    onProgress,
  }: {
    intervalMs?: number;
    timeoutMs?: number;
    onProgress?: (run: CrmSyncRunStatus) => void;
  } = {},
): Promise<CrmSyncRunStatus> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const run = (await integrationsClient.getSyncRun(syncRunId)) as CrmSyncRunStatus;
    onProgress?.(run);
    const status = (run?.status || "").toLowerCase();
    if (TERMINAL_STATUSES.has(status)) {
      return run;
    }
    await sleep(intervalMs);
  }
  throw new Error("Sync is taking longer than expected. Check the integration card for status.");
}

/**
 * Start a background CRM contact sync and wait for completion.
 */
export async function runCrmContactSync(
  connectionId: string,
  body: Record<string, unknown>,
  options?: {
    onProgress?: (run: CrmSyncRunStatus) => void;
  },
): Promise<CrmSyncRunStatus> {
  const response = await integrationsClient.syncConnection(connectionId, body, {
    background: true,
  });

  const syncRunId = response?.sync_run_id || response?.id;
  if (syncRunId) {
    return pollSyncRun(syncRunId, { onProgress: options?.onProgress });
  }

  return response as CrmSyncRunStatus;
}

export function formatCrmSyncSummary(
  run: CrmSyncRunStatus,
  providerKey?: string,
): string {
  const created = run?.created ?? 0;
  const updated = run?.updated ?? 0;
  const skipped = run?.skipped ?? 0;
  const failed = run?.failed ?? 0;
  const status = (run?.status || "").toLowerCase();
  let message = `Synced: ${created} created, ${updated} updated`;
  if (skipped) {
    const skipNote =
      providerKey === "hubspot" || providerKey === "pipedrive"
        ? " (no email)"
        : "";
    message += `, ${skipped} skipped${skipNote}`;
  }
  if (failed) message += `, ${failed} failed`;
  if (status === "partial") message += " (partial — some records may remain)";
  if (run?.errors?.length) {
    message += `. ${run.errors.length} error(s).`;
  }
  return `${message}.`;
}

export function formatActiveSyncLabel(run: CrmSyncRunStatus): string {
  const status = (run?.status || "").toLowerCase();
  const processed = run?.processed ?? 0;
  const target = run?.max_records ?? run?.total_target;
  const provider = (run?.provider_key || "CRM").replace(/-/g, " ");

  if (status === "queued") {
    const pos = run?.queue_position;
    if (pos && pos > 1) {
      return `${capitalize(provider)} sync queued (#${pos} in line)`;
    }
    return `${capitalize(provider)} sync queued — starting soon`;
  }

  if (target && target > 0) {
    return `${capitalize(provider)} syncing ${processed.toLocaleString()} / ${target.toLocaleString()}`;
  }
  return `${capitalize(provider)} syncing — ${processed.toLocaleString()} processed`;
}

function capitalize(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}
