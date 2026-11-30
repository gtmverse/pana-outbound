// @ts-nocheck
import useSWR from "swr";
import Link from "next/link";
import { AlertTriangle } from "lucide-react";
import { apiClient } from "@/lib/apiClient";
import { workspacePath } from "@/lib/workspacePath";

/**
 * Warns when an active sequence or automation already fires for the same trigger/scope.
 */
export function OutreachOverlapBanner({
  workspaceId,
  trigger,
  scopeType,
  scopeId,
  className,
}) {
  const key =
    workspaceId && trigger
      ? `outreach-overlaps-${workspaceId}-${trigger}-${scopeType || ""}-${scopeId || ""}`
      : null;

  const { data } = useSWR(key, () =>
    apiClient.getOutreachOverlaps(workspaceId, {
      trigger,
      scope_type: scopeType,
      scope_id: scopeId,
    }),
  );

  const overlaps = (data?.results || []).filter((o) => {
    // When editing a sequence, ignore self if id matches — caller can pass excludeId later.
    return true;
  });

  if (!overlaps.length) return null;

  return (
    <div
      className={
        className ||
        "rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-950"
      }
    >
      <div className="flex gap-2">
        <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-700" />
        <div className="space-y-1.5 min-w-0">
          <p className="font-medium">
            Other emails may already send for the same join rule
          </p>
          <p className="text-amber-900/80 text-xs">
            People who match this campaign could also get mail from the items
            below. Pause those, or narrow who joins here, to avoid duplicates.
          </p>
          <ul className="space-y-1 pt-1">
            {overlaps.slice(0, 5).map((o) => (
              <li key={`${o.type}-${o.id}`} className="text-xs">
                <span className="capitalize text-amber-800/70">
                  {o.type}:{" "}
                </span>
                {workspaceId && o.manage_path ? (
                  <Link
                    href={workspacePath(workspaceId, o.manage_path)}
                    className="font-medium underline underline-offset-2 hover:text-amber-950"
                  >
                    {o.name}
                  </Link>
                ) : (
                  <span className="font-medium">{o.name}</span>
                )}
              </li>
            ))}
          </ul>
          {workspaceId ? (
            <Link
              href={workspacePath(workspaceId, "/email-campaigns?tab=sequences")}
              className="inline-block text-xs font-medium underline underline-offset-2 pt-1"
            >
              View sequences
            </Link>
          ) : null}
        </div>
      </div>
    </div>
  );
}
