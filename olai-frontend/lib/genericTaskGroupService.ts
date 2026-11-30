import apiClient from "./apiClient";

/**
 * Generic Task Group Service
 * Works with any module type (events, leads, etc.)
 */
const genericTaskGroupService = {
  /**
   * List task groups for a module
   */
  getGroups: async (endpoint: string, params = {}) => {
    return apiClient.fetch(endpoint, {
      method: "GET",
      params,
    });
  },

  /**
   * Create a task group
   */
  createGroup: async (endpoint: string, data: any) => {
    return apiClient.fetch(endpoint, {
      method: "POST",
      body: JSON.stringify(data),
    });
  },

  /**
   * Update a task group
   */
  updateGroup: async (endpoint: string, data: any) => {
    return apiClient.fetch(endpoint, {
      method: "PATCH",
      body: JSON.stringify(data),
    });
  },

  /**
   * Delete a task group
   */
  deleteGroup: async (endpoint: string) => {
    return apiClient.fetch(endpoint, {
      method: "DELETE",
    });
  },
};

export default genericTaskGroupService;
