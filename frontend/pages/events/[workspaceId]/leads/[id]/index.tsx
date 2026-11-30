import { useState, useEffect } from "react";
import { useRouter } from "next/router";
import MainLayout from "@/components/main-layout";
import { Edit } from "lucide-react";
import { SectionLoader } from "@/components/ui/loader";
import { Button } from "@/components/ui/button";
import apiClient from "@/lib/apiClient";
import {
  mergeLeadFieldAliases,
  normalizeLeadApiResponse,
} from "@/lib/normalizeLeadApi";
import useSWR from "swr";
import LeadAttendeePass from "@/components/leads/lead-attendee-pass";
import LeadOverview from "@/components/leads/lead-overview";
import LeadRecordSidebar from "@/components/leads/lead-record-sidebar";
import LeadTasks from "@/components/leads/lead-tasks";
import LeadDemos from "@/components/leads/lead-demos";
import LeadActivityLog from "@/components/leads/lead-activity-log";
import LeadAssets from "@/components/leads/lead-assets";
import LeadDetailTabs, {
  leadDetailTabLabel,
  type LeadDetailTabId,
} from "@/components/leads/lead-detail-tabs";
import { useHeader } from "@/lib/HeaderContext";
import { workspacePath } from "@/lib/workspacePath";
import { resolveListReturnUrl } from "@/lib/listReturnUrl";
import { readSafeReturnTo, withReturnTo } from "@/lib/record-detail-ui";
import { RECORD_DETAIL_BG, recordDetailBgClass, recordDetailTabContentClass } from "@/lib/record-detail-ui";
import { cn } from "@/lib/utils";
import { usePermissions } from "@/lib/permissions";
import { getPlanSegmentFromMe } from "@/lib/authConfig";
import type { AttendeePassInfo } from "@/lib/attendeePass";

const VALID_LEAD_TABS = new Set<LeadDetailTabId>([
  "overview",
  "pass",
  "tasks",
  "demo",
  "assets",
  "activity",
]);

/** Read the ?tab= deep link (the dashboard "My tasks" card links straight to tasks). */
function parseLeadTabQuery(value: unknown): LeadDetailTabId {
  if (typeof value === "string" && VALID_LEAD_TABS.has(value as LeadDetailTabId)) {
    return value as LeadDetailTabId;
  }
  return "overview";
}

export default function LeadDetailPage() {
  const router = useRouter();
  const { id } = router.query;
  const [activeTab, setActiveTab] = useState<LeadDetailTabId>(() =>
    parseLeadTabQuery(router.query.tab),
  );
  const [lead, setLead] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const { setTitle, setSubtitle, setActions, clearHeader } = useHeader();

  const { data: userData } = useSWR("user-profile", () => apiClient.getMe());
  const workspaceId = userData?.active_workspace?.id;
  const isIndividualPlan = getPlanSegmentFromMe(userData) === "individual";

  const leadsListHref = resolveListReturnUrl(workspaceId, "/leads");

  const { canView, canCreate, canDelete, canEdit, buildScopedPermissions } =
    usePermissions(workspaceId);

  const permissions = {
    canCreate: canCreate("lead"),
    canEdit: canEdit("lead"),
    canDelete: canDelete("lead"),
    canView: canView("lead"),
  };

  const demoPermissions = {
    canCreate: canCreate("demo"),
    canEdit: canEdit("demo"),
    canDelete: canDelete("demo"),
    canView: canView("demo"),
  };

  const eventLeadsPermissions = buildScopedPermissions("leads");
  const leadTasksPermissions = buildScopedPermissions("tasks");
  const leadAssetsPermissions = buildScopedPermissions("assets");

  const canEditLead = eventLeadsPermissions.canEdit && permissions.canEdit;

  const apiLeadId = lead?.id;
  const attendeePass = (lead?.attendee_pass ?? null) as AttendeePassInfo | null;
  // Only show Pass tab when the API returned a real registration pass
  // (hosted event + form registrant) — not merely because the lead has an event.
  const hasAttendeePass = Boolean(attendeePass?.badge_url);

  useEffect(() => {
    if (id && workspaceId) {
      fetchLead();
    }
  }, [id, workspaceId]);

  useEffect(() => {
    if (router.query.tab) {
      setActiveTab(parseLeadTabQuery(router.query.tab));
    }
  }, [router.query.tab]);

  useEffect(() => {
    if (activeTab === "pass" && !hasAttendeePass) {
      setActiveTab("overview");
    }
    if (isIndividualPlan && activeTab === "tasks") {
      setActiveTab("overview");
    }
  }, [activeTab, hasAttendeePass, isIndividualPlan]);

  useEffect(() => {
    if (!loading && lead) {
      const leadName =
        lead.first_name || lead.last_name
          ? `${lead.first_name || ""} ${lead.last_name || ""}`.trim()
          : lead.display_name || lead.email || "Lead Details";
      setTitle(leadName);
      setSubtitle(
        <span className="text-sm font-medium uppercase tracking-wider text-gray-500">
          {isIndividualPlan && activeTab === "demo"
            ? "Meetings"
            : leadDetailTabLabel(activeTab)}
        </span>,
      );
      if (canEditLead) {
        setActions(
          <Button
            variant="outline"
            onClick={() =>
              workspaceId &&
              router.push(
                withReturnTo(
                  workspacePath(workspaceId, `/leads/edit/${id}`),
                  readSafeReturnTo(router.query),
                ),
              )
            }
            className="border-gray-200"
          >
            <Edit className="mr-2 h-4 w-4" />
            Edit Lead
          </Button>,
        );
      } else {
        setActions(null);
      }
    } else if (loading) {
      setTitle("Loading...");
      setSubtitle(null);
      setActions(null);
    }
  }, [loading, lead, activeTab, canEditLead, id, workspaceId, router, isIndividualPlan]);

  useEffect(() => {
    return () => {
      clearHeader();
    };
  }, [clearHeader]);

  const fetchLead = async () => {
    try {
      setLoading(true);
      const response = await apiClient.get(`/v1/${workspaceId}/leads/${id}/`);
      const raw = normalizeLeadApiResponse(response) ?? response;
      const leadData = mergeLeadFieldAliases(
        (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>,
      );
      setLead(leadData);
    } catch (error: any) {
      console.error("Failed to fetch lead:", error?.details || error);
      setLead(null);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-white">
      {loading ? (
        <div
          className={cn(
            "flex flex-1 items-center justify-center p-8",
            recordDetailBgClass,
          )}
          style={{ backgroundColor: RECORD_DETAIL_BG }}
        >
          <SectionLoader />
        </div>
      ) : !lead ? (
        <div
          className={cn(
            "flex flex-1 items-center justify-center p-8",
            recordDetailBgClass,
          )}
          style={{ backgroundColor: RECORD_DETAIL_BG }}
        >
          <div className="text-center">
            <p className="mb-4 text-gray-600">
              Lead not found or failed to load
            </p>
            <button
              onClick={() =>
                workspaceId && router.push(leadsListHref)
              }
              className="rounded-lg bg-primary px-4 py-2 text-primary-foreground hover:bg-primary/90"
            >
              Go Back to Leads
            </button>
          </div>
        </div>
      ) : (
        <>
          <LeadDetailTabs
            activeTab={activeTab}
            onChange={setActiveTab}
            leadId={lead.id}
            workspaceId={workspaceId}
            hasAttendeePass={hasAttendeePass}
            individualPlan={isIndividualPlan}
          />

          <div
            className={cn(
              "flex min-h-0 min-w-0 flex-1 flex-col",
              recordDetailBgClass,
              activeTab === "overview" && "lg:flex-row lg:items-stretch",
            )}
            style={{ backgroundColor: RECORD_DETAIL_BG }}
          >
            {activeTab === "overview" ? (
              <LeadRecordSidebar
                lead={lead}
                workspaceId={workspaceId}
                leadId={apiLeadId}
                canEdit={canEditLead}
                onLeadUpdate={setLead}
              />
            ) : null}

            <div className="flex min-h-0 min-w-0 flex-1 flex-col">
              <div
                className={cn(
                  recordDetailTabContentClass(activeTab),
                  recordDetailBgClass,
                  "min-h-0 flex-1",
                )}
                style={{ backgroundColor: RECORD_DETAIL_BG }}
              >
              {activeTab === "overview" && (
                <LeadOverview
                  lead={lead}
                  workspaceId={workspaceId}
                  leadId={apiLeadId}
                  canEdit={canEditLead}
                  onLeadUpdate={setLead}
                  onViewAllActivity={() => setActiveTab("activity")}
                  onViewAllTasks={() => setActiveTab("tasks")}
                  onAddTask={() => setActiveTab("tasks")}
                  hideTasks={isIndividualPlan}
                />
              )}
              {activeTab === "pass" && (
                <LeadAttendeePass pass={attendeePass} />
              )}
              {activeTab === "tasks" && !isIndividualPlan && (
                <div className="flex min-h-0 flex-1 flex-col">
                  <LeadTasks
                    leadId={lead.id}
                    workspaceId={workspaceId}
                    permissions={leadTasksPermissions}
                  />
                </div>
              )}
              {activeTab === "demo" && (
                <LeadDemos
                  lead={lead}
                  workspaceId={workspaceId}
                  permissions={demoPermissions}
                  meetingsLabel={isIndividualPlan}
                />
              )}
              {activeTab === "assets" && (
                <LeadAssets
                  leadId={lead.id}
                  workspaceId={workspaceId}
                  permissions={leadAssetsPermissions}
                />
              )}
              {activeTab === "activity" && (
                <LeadActivityLog leadId={lead.id} workspaceId={workspaceId} />
              )}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

LeadDetailPage.getLayout = function getLayout(page: React.ReactElement) {
  return <MainLayout>{page}</MainLayout>;
};
