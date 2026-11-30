import apiClient from "./apiClient";

/**
 * Generic Task Service
 * Works with any module type (events, leads, etc.)
 */
const genericTaskService = {
  /**
   * List tasks for a module
   */
  getTasks: async (endpoint: string, params = {}) => {
    return apiClient.fetch(endpoint, {
      method: "GET",
      params,
    });
  },

  /**
   * Create a single task or bulk tasks
   */
  createTask: async (endpoint: string, data: any) => {
    return apiClient.fetch(endpoint, {
      method: "POST",
      body: JSON.stringify(data),
    });
  },

  /**
   * Partially update a task
   */
  updateTask: async (endpoint: string, data: any) => {
    return apiClient.fetch(endpoint, {
      method: "PATCH",
      body: JSON.stringify(data),
    });
  },

  /**
   * Delete a task
   */
  deleteTask: async (endpoint: string) => {
    return apiClient.fetch(endpoint, {
      method: "DELETE",
    });
  },

  /**
   * Bulk update tasks
   */
  bulkUpdate: async (endpoint: string, taskIds: string[], updates: any) => {
    return apiClient.fetch(endpoint, {
      method: "PATCH",
      body: JSON.stringify({ task_ids: taskIds, updates }),
    });
  },

  /**
   * Bulk delete tasks
   */
  bulkDelete: async (endpoint: string, taskIds: string[]) => {
    return apiClient.fetch(endpoint, {
      method: "POST",
      body: JSON.stringify({ task_ids: taskIds }),
    });
  },
};

export default genericTaskService;
