// @ts-nocheck
import Link from "next/link";
import useSWR from "swr";
import apiClient from "@/lib/apiClient";
import { workspacePath } from "@/lib/workspacePath";
import { AlertCircle, ChevronRight } from "lucide-react";
import { usePermissions } from "@/lib/permissions";
import {
  IndividualContactsLimitDialog,
  useIndividualContactsLimit,
} from "@/components/leads/IndividualContactsLimitDialog";

function leadName(lead) {
  if (lead.display_name?.trim()) return lead.display_name.trim();
  const parts = [lead.first_name, lead.last_name].filter(Boolean);
  if (parts.length) return parts.join(" ");
  return lead.email || "Lead";
}

function formatWhen(iso) {
  if (!iso) return "";
  try {
    return new Date(iso).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
    });
  } catch {
    return "";
  }
}

export default function DashboardRecentLeads({ workspaceId }) {
  const { canView, isLoading: permissionsLoading } = usePermissions(workspaceId);
  const contactsLimit = useIndividualContactsLimit(workspaceId);
  const canViewLeads = canView("lead");

  const { data, error, isLoading } = useSWR(
    workspaceId && !permissionsLoading && canViewLeads
      ? `dashboard-recent-leads-${workspaceId}`
      : null,
    async () => {
      const res = await apiClient.get(`/v1/${workspaceId}/leads/`, {
        params: { page: 1, page_size: 5 },
        silent403: true,
      });
      return Array.isArray(res?.results) ? res.results : [];
    },
    {
      revalidateOnFocus: true,
      shouldRetryOnError: false,
      errorRetryCount: 0,
    },
  );

  const leads = Array.isArray(data) ? data : [];
  const showAccessDenied =
    (!permissionsLoading && !canViewLeads) || error?.status === 403;

  return (
    <div className="w-full min-w-0 max-w-full rounded-2xl border border-gray-200/80 bg-white p-5 shadow-sm">
      <div className="flex items-center justify-between gap-2 mb-3">
        <h3 className="text-base font-semibold text-[#1a1a1a]">
          Recent leads
        </h3>
        {canViewLeads && !showAccessDenied ? (
          <Link
            href={workspacePath(workspaceId, "/leads")}
            className="text-xs font-medium text-[#4f46e5] hover:underline shrink-0"
          >
            View all
          </Link>
        ) : null}
      </div>

      {(permissionsLoading || (isLoading && canViewLeads)) && !showAccessDenied && (
        <div className="space-y-2">
          {[1, 2, 3, 4, 5].map((i) => (
            <div
              key={i}
              className="h-12 rounded-lg bg-gray-100 animate-pulse"
            />
          ))}
        </div>
      )}

      {showAccessDenied && (
        <div className="flex flex-col items-center px-2 py-8 text-center">
          <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-full border border-amber-200 bg-amber-50">
            <AlertCircle className="h-5 w-5 text-amber-600" aria-hidden />
          </div>
          <p className="text-sm font-medium text-gray-900">
            You don&apos;t have permission to view leads!
          </p>
          <p className="mt-1 max-w-xs text-xs text-gray-500">
            Contact a workspace admin if you need access to leads in this
            workspace.
          </p>
        </div>
      )}

      {!showAccessDenied && !permissionsLoading && !isLoading && error && (
        <p className="text-sm text-red-600">Could not load leads.</p>
      )}

      {!showAccessDenied &&
        !permissionsLoading &&
        !isLoading &&
        !error &&
        leads.length === 0 && (
          <p className="text-sm text-[#6b7280] py-4 text-center">
            No leads yet.{" "}
            {contactsLimit.blocked ? (
              <button
                type="button"
                className="font-medium text-[#4f46e5]"
                onClick={contactsLimit.showLimit}
              >
                Capture one
              </button>
            ) : (
              <Link
                href={workspacePath(workspaceId, "/leads/create")}
                className="text-[#4f46e5] font-medium"
              >
                Capture one
              </Link>
            )}
          </p>
        )}

      {!showAccessDenied &&
        !permissionsLoading &&
        !isLoading &&
        !error &&
        leads.length > 0 && (
          <ul className="flex flex-col gap-1">
            {leads.map((lead) => (
              <li key={lead.id}>
                <Link
                  href={workspacePath(workspaceId, `/leads/${lead.id}`)}
                  className="flex items-center gap-2 rounded-lg px-2 py-2 hover:bg-gray-50 transition-colors group"
                >
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-[#1a1a1a] truncate">
                      {leadName(lead)}
                    </p>
                    <p className="text-xs text-[#6b7280] truncate">
                      {lead.company || lead.email || "—"}
                      {lead.captured_at ? (
                        <span className="text-[#9ca3af]">
                          {" "}
                          · {formatWhen(lead.captured_at)}
                        </span>
                      ) : null}
                    </p>
                  </div>
                  <ChevronRight className="h-4 w-4 text-gray-300 group-hover:text-primary shrink-0" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      <IndividualContactsLimitDialog
        open={contactsLimit.open}
        onOpenChange={contactsLimit.setOpen}
        limit={contactsLimit.limit}
      />
    </div>
  );
}
