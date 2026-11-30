import apiClient from "@/lib/apiClient";
import type { BackgroundPhoto } from "@/lib/virtualBackgroundCatalog";

type UnsplashResponse = {
  configured?: boolean;
  results?: BackgroundPhoto[];
  error?: string;
};

export async function searchUnsplashPhotos(query: string): Promise<{
  configured: boolean;
  results: BackgroundPhoto[];
}> {
  const data = (await apiClient.get("/v1/users/unsplash/photos/", {
    params: { query: query.trim() },
  })) as UnsplashResponse;
  return {
    configured: Boolean(data?.configured),
    results: Array.isArray(data?.results) ? data.results : [],
  };
}

export async function trackUnsplashDownload(photoId: string) {
  if (!photoId || photoId.startsWith("photo-")) return;
  try {
    await apiClient.post(`/v1/users/unsplash/photos/${encodeURIComponent(photoId)}/download/`, {});
  } catch {
    /* tracking is best-effort */
  }
}
