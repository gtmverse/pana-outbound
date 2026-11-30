import apiClient from "@/lib/apiClient";
import type {
  SocialCardAiStatus,
  SocialCardExportSize,
  SocialCardRecord,
} from "@/lib/social-cards/types";

export async function fetchSocialCardAiStatus(
  workspaceId: string,
): Promise<SocialCardAiStatus> {
  return apiClient.get(`/v1/${workspaceId}/social-cards/ai-status/`);
}

export async function listEventSocialCards(
  workspaceId: string,
  eventId: string,
): Promise<SocialCardRecord[]> {
  const data = await apiClient.get(
    `/v1/${workspaceId}/events/${eventId}/social-cards/`,
  );
  return Array.isArray(data) ? data : data?.results ?? [];
}

export async function fetchSocialCardStatus(
  workspaceId: string,
  eventId: string,
  cardId: string,
): Promise<{
  status: string;
  card?: SocialCardRecord;
  error_message?: string;
  assets_ready?: number;
  assets_total?: number;
}> {
  return apiClient.get(
    `/v1/${workspaceId}/events/${eventId}/social-cards/${cardId}/status/`,
  );
}

export function pollSocialCardStatus(
  workspaceId: string,
  eventId: string,
  cardId: string,
  options: {
    intervalMs?: number;
    maxAttempts?: number;
    onProgress?: (ready: number, total: number) => void;
  } = {},
): Promise<SocialCardRecord> {
  const { intervalMs = 3000, maxAttempts = 40, onProgress } = options;
  return new Promise((resolve, reject) => {
    let attempts = 0;
    const poll = async () => {
      try {
        attempts += 1;
        const result = await fetchSocialCardStatus(workspaceId, eventId, cardId);
        if (result.status === "generating_images") {
          onProgress?.(result.assets_ready ?? 0, result.assets_total ?? 0);
        }
        if (result.status === "ready" && result.card) {
          resolve(result.card);
          return;
        }
        if (result.status === "error") {
          reject(new Error(result.error_message || "Image generation failed"));
          return;
        }
        if (attempts >= maxAttempts) {
          reject(new Error("Image generation timed out. Try again."));
          return;
        }
        setTimeout(poll, intervalMs);
      } catch (err) {
        reject(err);
      }
    };
    setTimeout(poll, intervalMs);
  });
}

export async function generateSocialCard(
  workspaceId: string,
  eventId: string,
  payload: {
    prompt: string;
    provider?: string;
    export_size?: SocialCardExportSize;
  },
): Promise<SocialCardRecord> {
  return apiClient.post(
    `/v1/${workspaceId}/events/${eventId}/social-cards/generate/`,
    payload,
  );
}

export async function refineSocialCard(
  workspaceId: string,
  eventId: string,
  cardId: string,
  payload: { prompt: string; provider?: string },
): Promise<SocialCardRecord> {
  return apiClient.post(
    `/v1/${workspaceId}/events/${eventId}/social-cards/${cardId}/refine/`,
    payload,
  );
}

export async function updateSocialCard(
  workspaceId: string,
  eventId: string,
  cardId: string,
  payload: Partial<SocialCardRecord>,
): Promise<SocialCardRecord> {
  return apiClient.patch(
    `/v1/${workspaceId}/events/${eventId}/social-cards/${cardId}/`,
    payload,
  );
}

export async function deleteSocialCard(
  workspaceId: string,
  eventId: string,
  cardId: string,
): Promise<void> {
  await apiClient.delete(
    `/v1/${workspaceId}/events/${eventId}/social-cards/${cardId}/`,
  );
}
