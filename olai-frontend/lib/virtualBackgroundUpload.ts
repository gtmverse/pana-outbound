import apiClient from "@/lib/apiClient";

const GROUP_ID = "virtual-backgrounds";
const MAX_BYTES = 8 * 1024 * 1024;

export async function uploadVirtualBackgroundImage(
  workspaceId: string,
  file: File,
): Promise<string> {
  if (!file.type.startsWith("image/")) {
    throw new Error("Choose an image file");
  }
  if (file.size > MAX_BYTES) {
    throw new Error("Image must be 8 MB or smaller");
  }

  const presigned = (await apiClient.post(
    `/v1/${workspaceId}/attachments/presigned-url/`,
    {
      workspaceId,
      fileName: file.name,
      fileType: file.type,
      groupId: GROUP_ID,
    },
  )) as { url: string; publicUrl: string };

  const uploaded = await fetch(presigned.url, {
    method: "PUT",
    headers: { "Content-Type": file.type },
    body: file,
  });
  if (!uploaded.ok) throw new Error("Upload failed");
  return presigned.publicUrl.split("?")[0];
}
