import LeadOverviewHighlights from "@/components/leads/lead-overview-highlights";
import LeadOverviewMoreDetails from "@/components/leads/lead-overview-more-details";
import LeadOverviewEvent from "@/components/leads/lead-overview-event";
import LeadOverviewHistory from "@/components/leads/lead-overview-history";
import LeadOverviewActivityPreview from "@/components/leads/lead-overview-activity-preview";
import LeadOverviewNotesPreview from "@/components/leads/lead-overview-notes-preview";
import LeadOverviewPreEventSignals from "@/components/leads/lead-pre-event-signals";
import LeadOverviewTasksPreview from "@/components/leads/lead-overview-tasks-preview";

interface LeadOverviewProps {
  lead: any;
  workspaceId: string;
  leadId: string;
  canEdit?: boolean;
  onViewAllActivity?: () => void;
  onViewAllTasks?: () => void;
  onAddTask?: () => void;
  onLeadUpdate?: (lead: any) => void;
  hideTasks?: boolean;
}

export default function LeadOverview({
  lead,
  workspaceId,
  leadId,
  canEdit = false,
  onViewAllActivity,
  onViewAllTasks,
  onAddTask,
  onLeadUpdate,
  hideTasks = false,
}: LeadOverviewProps) {
  if (!lead) return null;

  const hasEvent = !!(lead.event?.id || lead.event?.name || lead.event_name);

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <LeadOverviewHighlights
        lead={lead}
        workspaceId={workspaceId}
        leadId={leadId}
        canEdit={canEdit}
        onLeadUpdate={onLeadUpdate}
      />

      {hasEvent ? (
        <LeadOverviewEvent lead={lead} workspaceId={workspaceId} />
      ) : null}

      <LeadOverviewPreEventSignals
        workspaceId={workspaceId}
        leadId={leadId}
      />

      <LeadOverviewHistory
        lead={lead}
        workspaceId={workspaceId}
        leadId={leadId}
      />

      <LeadOverviewMoreDetails
        lead={lead}
        workspaceId={workspaceId}
        leadId={leadId}
        canEdit={canEdit}
        onLeadUpdate={onLeadUpdate}
      />

      <LeadOverviewActivityPreview
        leadId={lead.id}
        workspaceId={workspaceId}
        onViewAll={onViewAllActivity}
      />
      <LeadOverviewNotesPreview
        workspaceId={workspaceId}
        leadId={leadId}
        canEdit={canEdit}
      />
      {hideTasks ? null : (
        <LeadOverviewTasksPreview
          leadId={lead.id}
          workspaceId={workspaceId}
          onViewAll={onViewAllTasks}
          onAdd={onAddTask}
        />
      )}
    </div>
  );
}
