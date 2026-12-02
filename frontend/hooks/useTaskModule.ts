// @ts-nocheck
import { useMemo } from "react";

export type ModuleType = "lead";

interface TaskModuleConfig {
  moduleType: ModuleType;
  moduleId: string;
  workspaceId: string;
  // API endpoints
  endpoints: {
    tasks: string;
    taskGroups: string;
    taskDetail: (taskId: string) => string;
    taskGroupDetail: (groupId: string) => string;
    bulkUpdate: string;
    bulkDelete: string;
  };
  // SWR cache keys
  cacheKeys: {
    tasks: string;
    taskGroups: string;
  };
  /** When true, hide row checkboxes and bulk action bar. */
  hideBulkSelection?: boolean;
}

/**
 * Custom hook to provide module-specific configuration for tasks
 *
 * @param moduleType - Type of module (currently only 'lead')
 * @param moduleId - ID of the module instance
 * @param workspaceId - ID of the workspace
 * @returns Configuration object with endpoints and cache keys
 *
 * @example
 * // For leads
 * const config = useTaskModule('lead', leadId, workspaceId);
 */
export function useTaskModule(
  moduleType: ModuleType,
  moduleId: string,
  workspaceId: string
): TaskModuleConfig {
  const config = useMemo(() => {
    // Determine the base path based on module type
    const basePath = `/v1/${workspaceId}/leads/${moduleId}/tasks`;

    return {
      moduleType,
      moduleId,
      workspaceId,
      endpoints: {
        tasks: `${basePath}/`,
        taskGroups: `${basePath}/groups/`,
        taskDetail: (taskId: string) => `${basePath}/${taskId}/`,
        taskGroupDetail: (groupId: string) => `${basePath}/groups/${groupId}/`,
        bulkUpdate: `${basePath}/bulk_update/`,
        bulkDelete: `${basePath}/bulk_delete/`,
      },
      cacheKeys: {
        tasks: `tasks-${moduleType}-${moduleId}`,
        taskGroups: `task-groups-${moduleType}-${moduleId}`,
      },
    };
  }, [moduleType, moduleId, workspaceId]);

  return config;
}
