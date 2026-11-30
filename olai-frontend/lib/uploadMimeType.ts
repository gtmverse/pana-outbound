const EXTENSION_MIME: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  gif: "image/gif",
  webp: "image/webp",
  heic: "image/heic",
  heif: "image/heif",
  avif: "image/avif",
  bmp: "image/bmp",
  tif: "image/tiff",
  tiff: "image/tiff",
  pdf: "application/pdf",
  csv: "text/csv",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};

/** Normalize browser MIME for presigned uploads (extension fallback). */
export function resolveUploadMimeType(file: File): string {
  const fromBrowser = (file.type || "").toLowerCase().trim();
  if (
    fromBrowser &&
    fromBrowser !== "application/octet-stream" &&
    fromBrowser !== "binary/octet-stream"
  ) {
    return fromBrowser;
  }

  const ext = file.name.split(".").pop()?.toLowerCase() || "";
  return EXTENSION_MIME[ext] || fromBrowser;
}
