import apiClient from "./apiClient";

function resolveModuleArgs(moduleOrEventId, moduleIdMaybe) {
  if (moduleOrEventId === "event" || moduleOrEventId === "lead") {
    return { module: moduleOrEventId, moduleId: moduleIdMaybe };
  }
  return { module: "event", moduleId: moduleOrEventId };
}

function assetGroupsPath(workspaceId, module, moduleId) {
  if (module === "lead") {
    return `/v1/${workspaceId}/leads/${moduleId}/asset-groups/`;
  }
  return `/v1/${workspaceId}/events/${moduleId}/asset-groups/`;
}

const assetsService = {
  getAssetGroups: async (workspaceId, moduleOrEventId, moduleIdMaybe) => {
    const { module, moduleId } = resolveModuleArgs(
      moduleOrEventId,
      moduleIdMaybe,
    );
    const response = await apiClient.get(
      assetGroupsPath(workspaceId, module, moduleId),
    );
    return response.data || response;
  },

  createAssetGroup: async (
    workspaceId,
    moduleOrEventId,
    moduleIdOrData,
    dataMaybe,
  ) => {
    const { module, moduleId } = resolveModuleArgs(
      moduleOrEventId,
      typeof moduleIdOrData === "string" ? moduleIdOrData : undefined,
    );
    const data =
      typeof moduleIdOrData === "string" ? dataMaybe : moduleIdOrData;
    const response = await apiClient.post(
      assetGroupsPath(workspaceId, module, moduleId),
      data,
    );
    return response.data || response;
  },

  deleteAssetGroup: async (
    workspaceId,
    moduleOrEventId,
    moduleIdOrGroupId,
    groupIdMaybe,
  ) => {
    const hasExplicitModule =
      moduleOrEventId === "event" || moduleOrEventId === "lead";
    const { module, moduleId } = resolveModuleArgs(
      moduleOrEventId,
      hasExplicitModule ? moduleIdOrGroupId : undefined,
    );
    const groupId = hasExplicitModule ? groupIdMaybe : moduleIdOrGroupId;
    return await apiClient.delete(
      `${assetGroupsPath(workspaceId, module, moduleId)}${groupId}/`,
    );
  },

  getPresignedUrl: async (
    workspaceId,
    moduleOrEventId,
    moduleIdOrData,
    dataMaybe,
  ) => {
    const hasExplicitModule =
      moduleOrEventId === "event" || moduleOrEventId === "lead";
    const { module, moduleId } = resolveModuleArgs(
      moduleOrEventId,
      hasExplicitModule ? moduleIdOrData : undefined,
    );
    const data = hasExplicitModule ? dataMaybe : moduleIdOrData;
    const response = await apiClient.post(
      `/v1/${workspaceId}/attachments/presigned-url/`,
      {
        workspaceId,
        ...(module === "lead"
          ? { leadId: moduleId }
          : moduleId
            ? { eventId: moduleId }
            : {}),
        ...(data || {}),
      },
    );
    return response.data || response;
  },

  createAttachment: async (workspaceId, data) => {
    const response = await apiClient.post(
      `/v1/${workspaceId}/attachments/`,
      data,
    );
    return response.data || response;
  },

  getAttachments: async (
    workspaceId,
    moduleOrEventId,
    moduleIdOrGroupId,
    groupIdMaybe,
  ) => {
    const hasExplicitModule =
      moduleOrEventId === "event" || moduleOrEventId === "lead";
    const { module, moduleId } = resolveModuleArgs(
      moduleOrEventId,
      hasExplicitModule ? moduleIdOrGroupId : undefined,
    );
    const groupId = hasExplicitModule ? groupIdMaybe : moduleIdOrGroupId;
    const params = {
      module,
      module_id: moduleId,
    };
    if (groupId) {
      if (module === "lead") {
        params.lead_asset_group = groupId;
      } else {
        params.asset_group = groupId;
      }
    }
    const response = await apiClient.get(`/v1/${workspaceId}/attachments/`, {
      params,
    });
    return response.data || response;
  },

  getDownloadUrl: async (workspaceId, attachmentId) => {
    const response = await apiClient.get(
      `/v1/${workspaceId}/attachments/${attachmentId}/download/`,
    );
    return response.url;
  },

  updateAttachment: async (workspaceId, attachmentId, data) => {
    const response = await apiClient.patch(
      `/v1/${workspaceId}/attachments/${attachmentId}/`,
      data,
    );
    return response.data || response;
  },

  deleteAttachment: async (workspaceId, attachmentId) => {
    try {
      return await apiClient.delete(
        `/v1/${workspaceId}/attachments/${attachmentId}/`,
      );
    } catch (error) {
      if (error.message && error.message.includes("Not Found")) {
        return { success: true };
      }
      throw error;
    }
  },
};

export function assetGroupId(asset) {
  return asset?.asset_group || asset?.lead_asset_group || null;
}

export default assetsService;
