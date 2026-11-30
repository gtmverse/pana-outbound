import apiClient from "@/lib/apiClient";

const GROUP_ID = "individual-qr";
const MAX_BYTES = 20 * 1024 * 1024;

export async function uploadIndividualQrFile(workspaceId: string, file: File): Promise<string> {
  if (file.size > MAX_BYTES) {
    throw new Error("File must be 20 MB or smaller");
  }
  const presigned = (await apiClient.post(`/v1/${workspaceId}/attachments/presigned-url/`, {
    workspaceId,
    fileName: file.name,
    fileType: file.type || "application/octet-stream",
    groupId: GROUP_ID,
  })) as { url: string; publicUrl: string };

  const uploaded = await fetch(presigned.url, {
    method: "PUT",
    headers: { "Content-Type": file.type || "application/octet-stream" },
    body: file,
  });
  if (!uploaded.ok) throw new Error("Upload failed");
  return presigned.publicUrl.split("?")[0];
}
