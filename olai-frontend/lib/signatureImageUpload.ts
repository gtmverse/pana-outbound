import apiClient from "@/lib/apiClient";

const AVATAR_GROUP = "business-card-avatars";
const LOGO_GROUP = "business-card-logos";
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_LOGO_BYTES = 2 * 1024 * 1024;

async function uploadSignatureImage(
  workspaceId: string,
  file: File,
  groupId: string,
): Promise<string> {
  const presigned = (await apiClient.post(
    `/v1/${workspaceId}/attachments/presigned-url/`,
    {
      workspaceId,
      fileName: file.name,
      fileType: file.type,
      groupId,
    },
  )) as { url: string; publicUrl: string };

  const s3Res = await fetch(presigned.url, {
    method: "PUT",
    headers: { "Content-Type": file.type },
    body: file,
  });
  if (!s3Res.ok) throw new Error("Upload failed");
  return presigned.publicUrl.split("?")[0];
}

export async function uploadSignatureProfilePhoto(
  workspaceId: string,
  file: File,
): Promise<string> {
  if (file.size > MAX_IMAGE_BYTES) throw new Error("Image must be 5 MB or smaller");
  return uploadSignatureImage(workspaceId, file, AVATAR_GROUP);
}

export async function uploadSignatureLogo(
  workspaceId: string,
  file: File,
): Promise<string> {
  if (file.size > MAX_LOGO_BYTES) throw new Error("Logo must be 2 MB or smaller");
  return uploadSignatureImage(workspaceId, file, LOGO_GROUP);
}

export async function uploadSignatureQr(
  workspaceId: string,
  file: File,
): Promise<string> {
  if (file.size > MAX_LOGO_BYTES) throw new Error("QR image must be 2 MB or smaller");
  return uploadSignatureImage(workspaceId, file, LOGO_GROUP);
}
