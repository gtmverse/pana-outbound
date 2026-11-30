// @ts-nocheck
/**
 * Example: Using Generic Task Manager for Leads
 * 
 * This file demonstrates how to use the generic task management
 * components for lead-specific task management.
 */

import { useTaskModule } from "@/hooks/useTaskModule";
import GenericTaskManager from "@/components/shared/tasks/GenericTaskManager";

interface LeadTasksProps {
  leadId: string;
  workspaceId: string;
}

export default function LeadTasks({ leadId, workspaceId }: LeadTasksProps) {
  // Configure the task module for leads
  const leadTaskConfig = useTaskModule('lead', leadId, workspaceId);

  return (
    <div className="p-6">
      <GenericTaskManager moduleConfig={leadTaskConfig} />
    </div>
  );
}

/**
 * Usage in your lead detail page:
 * 
 * import LeadTasks from '@/components/leads/LeadTasks';
 * 
 * function LeadDetailPage() {
 *   const { leadId, workspaceId } = useParams();
 *   
 *   return (
 *     <div>
 *       <h1>Lead Details</h1>
 *       
 *       <div className="mt-8">
 *         <h2>Tasks</h2>
 *         <LeadTasks leadId={leadId} workspaceId={workspaceId} />
 *       </div>
 *     </div>
 *   );
 * }
 */
