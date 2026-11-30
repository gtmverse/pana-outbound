// @ts-nocheck
/**
 * Lead Tasks Component
 *
 * Uses the generic task management system for lead-specific task management.
 * This is a thin wrapper around GenericTaskManager configured for leads.
 */

import { useMemo } from "react";
import { useTaskModule } from "@/hooks/useTaskModule";
import GenericTaskManager from "@/components/shared/tasks/GenericTaskManager";

interface LeadTasksProps {
  leadId: string;
  workspaceId: string;
  permissions?: {
    canCreate: boolean;
    canView: boolean;
    canEdit: boolean;
    canDelete: boolean;
  };
}

/**
 * LeadTasks Component
 *
 * Provides complete task management functionality for leads including:
 * - Task creation, editing, deletion
 * - Task groups
 * - Filtering, sorting, search
 * - Bulk operations
 * - Statistics dashboard
 */
export default function LeadTasks({
  leadId,
  workspaceId,
  permissions,
}: LeadTasksProps) {
  const base = useTaskModule("lead", leadId, workspaceId);
  const moduleConfig = useMemo(
    () => ({ ...base, hideBulkSelection: true }),
    [base],
  );

  return (
    <GenericTaskManager moduleConfig={moduleConfig} permissions={permissions} />
  );
}
