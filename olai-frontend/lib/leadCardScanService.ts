/** Client helpers for bulk business-card / badge OCR scan batches. */

export const LEAD_CARD_SCAN_MAX_IMAGES = 50;
export const LEAD_CARD_SCAN_MAX_BYTES = 5 * 1024 * 1024;
export const LEAD_CARD_SCAN_ACCEPT = "image/jpeg,image/jpg,image/png,.jpg,.jpeg,.png";
/** Parallel S3 PUTs — keep modest to avoid browser connection limits. */
export const LEAD_CARD_SCAN_UPLOAD_CONCURRENCY = 6;

export type LeadCardScanItemStatus =
  | "awaiting_upload"
  | "pending"
  | "processing"
  | "completed"
  | "failed"
  | "skipped";

export type LeadCardScanOutcome =
  | "created"
  | "recaptured"
  | "skipped"
  | "failed"
  | "";

export type LeadCardScanBatchStatus =
  | "pending"
  | "processing"
  | "completed"
  | "failed"
  | "partial";

export type LeadCardScanItem = {
  id: string;
  status: LeadCardScanItemStatus;
  outcome: LeadCardScanOutcome;
  original_filename: string;
  content_type?: string;
  file_size?: number | null;
  notes?: string;
  event_interest_level?: "cold" | "warm" | "hot" | null;
  capture_fields?: Record<string, unknown>;
  confidence?: number | null;
  ocr_method?: string;
  extracted?: Record<string, unknown>;
  lead?: string | null;
  attachment?: string | null;
  error_message?: string;
  created_at?: string;
  updated_at?: string;
};

export type LeadCardScanBatch = {
  id: string;
  status: LeadCardScanBatchStatus;
  enrich: boolean;
  event?: string | null;
  stats: {
    total?: number;
    awaiting_upload?: number;
    pending?: number;
    processing?: number;
    completed?: number;
    failed?: number;
    skipped?: number;
    created?: number;
    recaptured?: number;
  };
  error_message?: string;
  created_at?: string;
  updated_at?: string;
  completed_at?: string | null;
  items?: LeadCardScanItem[];
};

export type LeadCardScanPresignUpload = {
  item_id: string;
  filename: string;
  upload_url: string;
  s3_key: string;
  content_type: string;
  public_url?: string;
};

export type LeadCardScanPresignResponse = {
  batch: LeadCardScanBatch;
  uploads: LeadCardScanPresignUpload[];
};

type ApiClientLike = {
  post: (url: string, data?: unknown) => Promise<unknown>;
  get: (url: string) => Promise<unknown>;
};

export function isLeadCardScanImage(file: File): boolean {
  const type = (file.type || "").toLowerCase();
  if (type === "image/jpeg" || type === "image/jpg" || type === "image/png") {
    return true;
  }
  const name = (file.name || "").toLowerCase();
  return name.endsWith(".jpg") || name.endsWith(".jpeg") || name.endsWith(".png");
}

/** Deduplicate by name+size+lastModified and keep only valid images under the cap. */
export function filterLeadCardScanFiles(
  incoming: File[],
  existing: File[] = [],
  max = LEAD_CARD_SCAN_MAX_IMAGES,
): { files: File[]; rejected: { file: File; reason: string }[] } {
  const rejected: { file: File; reason: string }[] = [];
  const keyOf = (f: File) => `${f.name}:${f.size}:${f.lastModified}`;
  const seen = new Set(existing.map(keyOf));
  const files = [...existing];

  for (const file of incoming) {
    if (!isLeadCardScanImage(file)) {
      rejected.push({ file, reason: "Only JPEG or PNG images are supported" });
      continue;
    }
    if (file.size > LEAD_CARD_SCAN_MAX_BYTES) {
      rejected.push({ file, reason: "File exceeds 5 MB" });
      continue;
    }
    const key = keyOf(file);
    if (seen.has(key)) continue;
    if (files.length >= max) {
      rejected.push({
        file,
        reason: `Maximum ${max} images per scan`,
      });
      continue;
    }
    seen.add(key);
    files.push(file);
  }

  return { files, rejected };
}

export function leadCardScanBatchIsTerminal(status: string | undefined): boolean {
  return status === "completed" || status === "failed" || status === "partial";
}

function contentTypeForFile(file: File): string {
  const type = (file.type || "").toLowerCase();
  if (type === "image/png" || type === "image/jpeg" || type === "image/jpg") {
    return type === "image/jpg" ? "image/jpeg" : type;
  }
  const name = (file.name || "").toLowerCase();
  if (name.endsWith(".png")) return "image/png";
  return "image/jpeg";
}

async function mapPool<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;

  async function run() {
    while (next < items.length) {
      const index = next++;
      results[index] = await worker(items[index], index);
    }
  }

  const runners = Array.from(
    { length: Math.min(concurrency, items.length) || 1 },
    () => run(),
  );
  await Promise.all(runners);
  return results;
}

export async function presignLeadCardScanBatch(
  apiClient: ApiClientLike,
  workspaceId: string,
  {
    files,
    eventId,
    enrich = false,
  }: {
    files: File[];
    eventId?: string | null;
    enrich?: boolean;
  },
): Promise<LeadCardScanPresignResponse> {
  const path = eventId
    ? `/v1/${workspaceId}/leads/events/${eventId}/leads/bulk-ocr/presign/`
    : `/v1/${workspaceId}/leads/bulk-ocr/presign/`;

  const body = {
    files: files.map((file) => ({
      filename: file.name,
      content_type: contentTypeForFile(file),
      file_size: file.size,
    })),
    enrich,
    ...(eventId ? { event_id: eventId } : {}),
  };

  return (await apiClient.post(path, body)) as LeadCardScanPresignResponse;
}

export async function uploadLeadCardScanFiles(
  files: File[],
  uploads: LeadCardScanPresignUpload[],
  {
    concurrency = LEAD_CARD_SCAN_UPLOAD_CONCURRENCY,
    onProgress,
  }: {
    concurrency?: number;
    onProgress?: (done: number, total: number) => void;
  } = {},
): Promise<{ uploaded: number; failed: { filename: string; error: string }[] }> {
  if (files.length !== uploads.length) {
    throw new Error("Upload list does not match selected files");
  }

  let done = 0;
  const failed: { filename: string; error: string }[] = [];

  await mapPool(uploads, concurrency, async (upload, index) => {
    const file = files[index];
    try {
      const res = await fetch(upload.upload_url, {
        method: "PUT",
        headers: {
          "Content-Type": upload.content_type || contentTypeForFile(file),
        },
        body: file,
      });
      if (!res.ok) {
        throw new Error(`S3 upload failed (${res.status})`);
      }
    } catch (error: unknown) {
      failed.push({
        filename: file?.name || upload.filename,
        error: error instanceof Error ? error.message : "Upload failed",
      });
    } finally {
      done += 1;
      onProgress?.(done, files.length);
    }
  });

  return { uploaded: files.length - failed.length, failed };
}

export async function startLeadCardScanBatch(
  apiClient: ApiClientLike,
  workspaceId: string,
  batchId: string,
): Promise<LeadCardScanBatch> {
  return (await apiClient.post(
    `/v1/${workspaceId}/leads/bulk-ocr/${batchId}/start/`,
    {},
  )) as LeadCardScanBatch;
}

/**
 * Presign → parallel S3 PUT → start OCR. Prefer this over multipart create.
 */
export async function runLeadCardScanViaPresign(
  apiClient: ApiClientLike,
  workspaceId: string,
  {
    files,
    eventId,
    enrich = false,
    onUploadProgress,
  }: {
    files: File[];
    eventId?: string | null;
    enrich?: boolean;
    onUploadProgress?: (done: number, total: number) => void;
  },
): Promise<LeadCardScanBatch> {
  const { batch, uploads } = await presignLeadCardScanBatch(
    apiClient,
    workspaceId,
    { files, eventId, enrich },
  );

  const { failed } = await uploadLeadCardScanFiles(files, uploads, {
    onProgress: onUploadProgress,
  });

  if (failed.length === files.length) {
    throw new Error(
      failed[0]?.error || "All image uploads failed. Check S3 / network.",
    );
  }

  return startLeadCardScanBatch(apiClient, workspaceId, batch.id);
}

/** Legacy multipart path (small batches / fallback). */
export async function createLeadCardScanBatch(
  apiClient: ApiClientLike,
  workspaceId: string,
  {
    files,
    eventId,
    enrich = false,
  }: {
    files: File[];
    eventId?: string | null;
    enrich?: boolean;
  },
): Promise<LeadCardScanBatch> {
  const formData = new FormData();
  for (const file of files) {
    formData.append("images", file);
  }
  if (eventId) formData.append("event_id", String(eventId));
  formData.append("enrich", enrich ? "true" : "false");

  const path = eventId
    ? `/v1/${workspaceId}/leads/events/${eventId}/leads/bulk-ocr/`
    : `/v1/${workspaceId}/leads/bulk-ocr/`;

  return (await apiClient.post(path, formData)) as LeadCardScanBatch;
}

export async function getLeadCardScanBatch(
  apiClient: ApiClientLike,
  workspaceId: string,
  batchId: string,
): Promise<LeadCardScanBatch> {
  return (await apiClient.get(
    `/v1/${workspaceId}/leads/bulk-ocr/${batchId}/`,
  )) as LeadCardScanBatch;
}
