import apiClient from "./apiClient";

const tasksService = {
  /**
   * List tasks for an event
   */
  getTasks: async (workspaceId, eventId, params = {}) => {
    return apiClient.fetch(`/v1/${workspaceId}/events/${eventId}/tasks/`, {
      method: "GET",
      params,
    });
  },

  /**
   * Create a single task or bulk tasks
   */
  createTasks: async (workspaceId, eventId, data) => {
    return apiClient.fetch(`/v1/${workspaceId}/events/${eventId}/tasks/`, {
      method: "POST",
      body: JSON.stringify(data),
    });
  },

  /**
   * Partially update a task
   */
  updateTask: async (workspaceId, eventId, taskId, data) => {
    return apiClient.fetch(
      `/v1/${workspaceId}/events/${eventId}/tasks/${taskId}/`,
      {
        method: "PATCH",
        body: JSON.stringify(data),
      }
    );
  },

  /**
   * Delete a task
   */
  deleteTask: async (workspaceId, eventId, taskId) => {
    return apiClient.fetch(
      `/v1/${workspaceId}/events/${eventId}/tasks/${taskId}/`,
      {
        method: "DELETE",
      }
    );
  },
  /**
   * Bulk update tasks
   */
  bulkUpdate: async (workspaceId, eventId, taskIds, updates) => {
    return apiClient.fetch(
      `/v1/${workspaceId}/events/${eventId}/tasks/bulk_update/`,
      {
        method: "PATCH",
        body: JSON.stringify({ task_ids: taskIds, updates }),
      }
    );
  },

  /**
   * Bulk delete tasks
   */
  bulkDelete: async (workspaceId, eventId, taskIds) => {
    return apiClient.fetch(
      `/v1/${workspaceId}/events/${eventId}/tasks/bulk_delete/`,
      {
        method: "POST",
        body: JSON.stringify({ task_ids: taskIds }),
      }
    );
  },
};

export default tasksService;
