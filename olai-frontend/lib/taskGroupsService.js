import apiClient from "./apiClient";

const taskGroupsService = {
  /**
   * List task groups for an event
   */
  getGroups: async (workspaceId, eventId, params = {}) => {
    return apiClient.fetch(
      `/v1/${workspaceId}/events/${eventId}/tasks/groups/`,
      {
        method: "GET",
        params,
      }
    );
  },

  /**
   * Create a task group
   */
  createGroup: async (workspaceId, eventId, data) => {
    return apiClient.fetch(
      `/v1/${workspaceId}/events/${eventId}/tasks/groups/`,
      {
        method: "POST",
        body: JSON.stringify(data),
      }
    );
  },

  /**
   * Update a task group
   */
  updateGroup: async (workspaceId, eventId, groupId, data) => {
    return apiClient.fetch(
      `/v1/${workspaceId}/events/${eventId}/tasks/groups/${groupId}/`,
      {
        method: "PATCH",
        body: JSON.stringify(data),
      }
    );
  },

  /**
   * Delete a task group
   */
  deleteGroup: async (workspaceId, eventId, groupId) => {
    return apiClient.fetch(
      `/v1/${workspaceId}/events/${eventId}/tasks/groups/${groupId}/`,
      {
        method: "DELETE",
      }
    );
  },
};

export default taskGroupsService;
