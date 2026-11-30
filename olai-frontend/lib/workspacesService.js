import apiClient from "./apiClient";

const workspacesService = {
  /**
   * List all members of a workspace
   */
  getMembers: async (workspaceId) => {
    return apiClient.fetch(`/v1/workspaces/${workspaceId}/members/`, {
      method: "GET",
    });
  },
};

export default workspacesService;
