// @ts-nocheck
/**
 * Event Tasks Component
 *
 * Uses the generic task management system for event-specific task management.
 * This is a thin wrapper around GenericTaskManager configured for events.
 */

import { useMemo } from "react";
import { useTaskModule } from "@/hooks/useTaskModule";
import GenericTaskManager from "@/components/shared/tasks/GenericTaskManager";

interface EventTasksProps {
  eventId: string;
  workspaceId: string;
  permissions?: {
    canCreate: boolean;
    canView: boolean;
    canEdit: boolean;
    canDelete: boolean;
  }
}

export default function EventTasks({ eventId, workspaceId, permissions }: EventTasksProps) {
  const base = useTaskModule("event", eventId, workspaceId);
  const moduleConfig = useMemo(
    () => ({ ...base, hideBulkSelection: true }),
    [base],
  );

  return <GenericTaskManager moduleConfig={moduleConfig} permissions={permissions}/>;
}
