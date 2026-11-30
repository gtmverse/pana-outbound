import EventAgenda from "@/components/events/event-agenda";
import { EventTabEmptyState } from "@/components/events/event-tab-ui";

type EventAgendaFormSectionProps = {
  workspaceId?: string;
  eventId?: string;
  canEdit?: boolean;
  preparing?: boolean;
};

export function EventAgendaFormSection({
  workspaceId,
  eventId,
  canEdit = true,
  preparing = false,
}: EventAgendaFormSectionProps) {
  if (workspaceId && eventId) {
    return (
      <EventAgenda
        workspaceId={workspaceId}
        eventId={eventId}
        canEdit={canEdit}
      />
    );
  }

  if (preparing) {
    return (
      <EventTabEmptyState
        title="Loading agenda…"
        description="Preparing speaker and schedule editor."
      />
    );
  }

  return null;
}
