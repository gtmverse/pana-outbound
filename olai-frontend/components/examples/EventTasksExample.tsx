// @ts-nocheck
/**
 * Example: Using Generic Task Manager for Events
 *
 * This file demonstrates how to use the generic task management
 * components for event-specific task management.
 */

import { useTaskModule } from "@/hooks/useTaskModule";
import GenericTaskManager from "@/components/shared/tasks/GenericTaskManager";

interface EventTasksProps {
  eventId: string;
  workspaceId: string;
}

export default function EventTasks({ eventId, workspaceId }: EventTasksProps) {
  // Configure the task module for events
  const eventTaskConfig = useTaskModule("event", eventId, workspaceId);

  return (
    <div className="p-6">
      <GenericTaskManager moduleConfig={eventTaskConfig} />
    </div>
  );
}

/**
 * Usage in your event detail page:
 *
 * import EventTasks from '@/components/events/EventTasks';
 *
 * function EventDetailPage() {
 *   const { eventId, workspaceId } = useParams();
 *
 *   return (
 *     <div>
 *       <EventTasks eventId={eventId} workspaceId={workspaceId} />
 *     </div>
 *   );
 * }
 */
