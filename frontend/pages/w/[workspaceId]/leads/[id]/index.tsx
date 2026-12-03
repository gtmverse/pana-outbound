import { useState, useEffect } from "react";
import { useRouter } from "next/router";
import MainLayout from "@/components/main-layout";
import Link from "next/link";
import { ArrowLeft, Edit, Linkedin, Mail, MapPin } from "lucide-react";
import { AgentAvatar, AgentStack } from "@/components/outbound/agents";
import { SectionLoader } from "@/components/ui/loader";
import { Button } from "@/components/ui/button";
import apiClient from "@/lib/apiClient";
import {
  mergeLeadFieldAliases,
  normalizeLeadApiResponse,
} from "@/lib/normalizeLeadApi";
import useSWR from "swr";
import LeadOverview from "@/components/leads/lead-overview";
import LeadRecordSidebar from "@/components/leads/lead-record-sidebar";
import LeadTasks from "@/components/leads/lead-tasks";
import LeadDemos from "@/components/leads/lead-demos";
import LeadActivityLog from "@/components/leads/lead-activity-log";
import { AgentTimeline } from "@/components/outbound/agent-timeline";
import { ProspectEmails } from "@/components/outbound/prospect-emails";
import LeadDetailTabs, { type LeadDetailTabId } from "@/components/leads/lead-detail-tabs";
import { useHeader } from "@/lib/HeaderContext";
import { workspacePath } from "@/lib/workspacePath";
import { resolveListReturnUrl } from "@/lib/listReturnUrl";
import { readSafeReturnTo, withReturnTo } from "@/lib/record-detail-ui";
import { cn } from "@/lib/utils";
import { usePermissions } from "@/lib/permissions";
import { getPlanSegmentFromMe } from "@/lib/authConfig";

const VALID_LEAD_TABS = new Set<LeadDetailTabId>([
  "overview",
  "tasks",
  "demo",
  "emails",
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

  const leadsPermissions = buildScopedPermissions("leads");
  const leadTasksPermissions = buildScopedPermissions("tasks");

  const canEditLead = leadsPermissions.canEdit && permissions.canEdit;

  const apiLeadId = lead?.id;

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
    if (isIndividualPlan && activeTab === "tasks") {
      setActiveTab("overview");
    }
  }, [activeTab, isIndividualPlan]);

  useEffect(() => {
    if (!loading && lead) {
      const leadName =
        lead.first_name || lead.last_name
          ? `${lead.first_name || ""} ${lead.last_name || ""}`.trim()
          : lead.display_name || lead.email || "Lead Details";
      setTitle(leadName);
      setSubtitle(null);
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
            Edit prospect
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

  const fullName = lead
    ? lead.first_name || lead.last_name
      ? `${lead.first_name || ""} ${lead.last_name || ""}`.trim()
      : lead.display_name || lead.email || "Prospect"
    : "";
  const initials = fullName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p: string) => p[0]?.toUpperCase())
    .join("");
  const foundByScout = String(lead?.source || "").toLowerCase() === "autopilot";
  const segmentName: string = lead?.icp_match_breakdown?.icp_profile_name || "";
  const location = [lead?.city, lead?.country].filter(Boolean).join(", ");

  return (
    <div className="min-h-full bg-[#fbfbfc] dark:bg-background">
      {loading ? (
        <div className="flex min-h-[60vh] items-center justify-center p-8">
          <SectionLoader />
        </div>
      ) : !lead ? (
        <div className="flex min-h-[60vh] items-center justify-center p-8">
          <div className="text-center">
            <p className="mb-4 text-muted-foreground">This prospect couldn&apos;t be found or failed to load.</p>
            <Button onClick={() => workspaceId && router.push(leadsListHref)}>Back to prospects</Button>
          </div>
        </div>
      ) : (
        <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-8">
          <Link
            href={leadsListHref || "#"}
            className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-gray-950 dark:hover:text-foreground"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Prospects
          </Link>

          {/* Who this is */}
          <div className="relative mt-3 overflow-hidden rounded-3xl border border-gray-200/80 bg-white p-5 shadow-sm dark:border-border dark:bg-card sm:p-6">
            <div className="pointer-events-none absolute -right-20 -top-24 h-56 w-56 rounded-full bg-gradient-to-br from-violet-400/15 via-sky-300/10 to-transparent blur-3xl" />
            <div className="relative flex flex-wrap items-start gap-4">
              <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-500 via-violet-500 to-fuchsia-500 text-lg font-semibold text-white shadow-sm">
                {initials || "?"}
              </span>
              <div className="min-w-0 flex-1">
                <h1 className="truncate text-xl font-semibold tracking-tight text-gray-950 dark:text-foreground sm:text-2xl">
                  {fullName}
                </h1>
                <p className="mt-0.5 text-sm text-muted-foreground">
                  {[lead.job_title, lead.company].filter(Boolean).join(" at ") || lead.email}
                </p>
                <div className="mt-3 flex flex-wrap items-center gap-1.5 text-xs">
                  {lead.email ? (
                    <a
                      href={`mailto:${lead.email}`}
                      className="inline-flex items-center gap-1.5 rounded-full border border-gray-200 bg-white px-2.5 py-1 font-medium text-gray-700 hover:text-gray-950 dark:border-border dark:bg-card dark:text-foreground"
                    >
                      <Mail className="h-3.5 w-3.5 text-gray-400" /> {lead.email}
                    </a>
                  ) : null}
                  {lead.linkedin_url ? (
                    <a
                      href={/^https?:/i.test(lead.linkedin_url) ? lead.linkedin_url : `https://${lead.linkedin_url}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-full border border-gray-200 bg-white px-2.5 py-1 font-medium text-gray-700 hover:text-gray-950 dark:border-border dark:bg-card dark:text-foreground"
                    >
                      <Linkedin className="h-3.5 w-3.5 text-gray-400" /> LinkedIn
                    </a>
                  ) : null}
                  {location ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-gray-200 bg-white px-2.5 py-1 font-medium text-gray-700 dark:border-border dark:bg-card dark:text-foreground">
                      <MapPin className="h-3.5 w-3.5 text-gray-400" /> {location}
                    </span>
                  ) : null}
                  {foundByScout ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-sky-50 py-0.5 pl-0.5 pr-2.5 font-medium text-sky-700 dark:bg-sky-950/30 dark:text-sky-300">
                      <AgentAvatar id="scout" size="xs" />
                      Found by Scout{segmentName ? ` for “${segmentName}”` : ""}
                    </span>
                  ) : null}
                </div>
              </div>
              {foundByScout ? (
                <div className="hidden shrink-0 flex-col items-end gap-1 sm:flex">
                  <AgentStack ids={["scout", "quill", "relay", "echo"]} size="sm" />
                  <span className="text-[11px] text-muted-foreground">Handled by your team</span>
                </div>
              ) : null}
            </div>
          </div>

          <div className="mt-6">
            <LeadDetailTabs
              activeTab={activeTab}
              onChange={setActiveTab}
              leadId={lead.id}
              workspaceId={workspaceId}
              individualPlan={isIndividualPlan}
            />
          </div>

          <div className={cn("mt-4 flex min-w-0 flex-col gap-6", activeTab === "overview" && "lg:flex-row lg:items-start")}>
            {activeTab === "overview" ? (
              <LeadRecordSidebar
                lead={lead}
                workspaceId={workspaceId}
                leadId={apiLeadId}
                canEdit={canEditLead}
                onLeadUpdate={setLead}
              />
            ) : null}

            <div className="min-w-0 flex-1">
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
              {activeTab === "tasks" && !isIndividualPlan && (
                <div className="rounded-2xl border border-gray-200/80 bg-white p-4 dark:border-border dark:bg-card">
                  <LeadTasks leadId={lead.id} workspaceId={workspaceId} permissions={leadTasksPermissions} />
                </div>
              )}
              {activeTab === "demo" && (
                <div className="rounded-2xl border border-gray-200/80 bg-white p-4 dark:border-border dark:bg-card">
                  <LeadDemos lead={lead} workspaceId={workspaceId} permissions={demoPermissions} meetingsLabel={isIndividualPlan} />
                </div>
              )}
              {activeTab === "emails" && (
                <ProspectEmails
                  workspaceId={workspaceId}
                  leadId={lead.id}
                  prospectName={lead.first_name || fullName || "this prospect"}
                />
              )}
              {activeTab === "activity" && (
                <div className="space-y-4">
                  <div className="rounded-2xl border border-gray-200/80 bg-[#fbfbfc] p-5 dark:border-border dark:bg-background">
                    <div className="mb-4">
                      <h2 className="text-sm font-semibold text-gray-950 dark:text-foreground">What the team did</h2>
                      <p className="text-xs text-muted-foreground">
                        Every step the agents took with {lead.first_name || "this prospect"}, newest first.
                      </p>
                    </div>
                    <AgentTimeline
                      workspaceId={workspaceId}
                      lead={lead.id}
                      emptyText="The agents haven't worked on this prospect yet."
                    />
                  </div>
                  <details className="group rounded-2xl border border-gray-200/80 bg-white dark:border-border dark:bg-card">
                    <summary className="flex cursor-pointer list-none items-center justify-between px-5 py-3.5 text-sm font-medium text-gray-700 dark:text-foreground">
                      Record history
                      <span className="text-xs font-normal text-muted-foreground group-open:hidden">Field changes and notes</span>
                    </summary>
                    <div className="border-t border-gray-100 p-4 dark:border-border">
                      <LeadActivityLog leadId={lead.id} workspaceId={workspaceId} />
                    </div>
                  </details>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

LeadDetailPage.getLayout = function getLayout(page: React.ReactElement) {
  return <MainLayout>{page}</MainLayout>;
};
