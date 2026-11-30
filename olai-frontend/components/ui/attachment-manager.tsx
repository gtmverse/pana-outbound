"use client";

import React, { useState, useCallback, useEffect } from "react";
import {
  X,
  FileText,
  Image as ImageIcon,
  Paperclip,
  FileSpreadsheet,
  Trash2,
  UploadCloud,
  Loader2,
  ExternalLink,
} from "lucide-react";
import { cn } from "@/lib/utils"; // Assuming this exists for shadcn
import { toast } from "react-hot-toast";
import apiClient from "@/lib/apiClient";

// ─── Types ────────────────────────────────────────────────────────────────────

interface Attachment {
  id: string;
  file_name: string;
  file_size: number;
  type: string;
  url: string;
  created_at: string;
  mime_type?: string;
  s3_key?: string;
}

interface AttachmentManagerProps {
  workspaceId: string;
  module: string;
  moduleId: string | number;
  extraSources?: Array<{ module: string; moduleId: string | number }>;
  className?: string;
  maxSize?: number;
  readOnly?: boolean;
  onUpload?: (attachment: Attachment) => void;
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function formatSize(bytes: number) {
  if (!bytes) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function FileIcon({ type, mime }: { type: string; mime?: string }) {
  if (type === "image" || mime?.startsWith("image/"))
    return <ImageIcon className="h-5 w-5 text-blue-500" />;
  if (
    type === "sheet" ||
    mime?.includes("spreadsheet") ||
    mime?.includes("csv")
  )
    return <FileSpreadsheet className="h-5 w-5 text-green-600" />;
  if (type === "document" || mime?.includes("pdf") || mime?.includes("word"))
    return <FileText className="h-5 w-5 text-primary" />;
  return <Paperclip className="h-5 w-5 text-gray-400" />;
}

// ─── Component ────────────────────────────────────────────────────────────────

export function AttachmentManager({
  workspaceId,
  module,
  moduleId,
  extraSources = [],
  className,
  maxSize = 10 * 1024 * 1024,
  readOnly = false,
  onUpload,
}: AttachmentManagerProps) {
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [uploading, setUploading] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [fetching, setFetching] = useState(false);

  // ── Fetch attachments from primary + extra sources ──────────────────────────
  // ── Fetch attachments from primary + extra sources ──────────────────────────
  useEffect(() => {
    if (!workspaceId || !module || !moduleId) return;
    if (!workspaceId || !module || !moduleId) return;

    setLoadError(false);
    setFetching(true);

    const sources = [
      { module, moduleId: String(moduleId) },
      ...extraSources.map((s) => ({
        module: s.module,
        moduleId: String(s.moduleId),
      })),
    ].filter(
      (s) => s.moduleId && s.moduleId !== "undefined" && s.moduleId !== "null",
    );

    Promise.all(
      sources.map((s) =>
        apiClient
          .get(`/v1/${workspaceId}/attachments/`, {
            params: { module: s.module, module_id: s.moduleId },
          })
          .then((data: any) =>
            Array.isArray(data) ? data : (data?.results ?? []),
          )
          .catch(() => [] as Attachment[]),
      ),
    )
      .then((results) => {
        // Merge all results, deduplicate by id
        const seen = new Set<string>();
        const merged: Attachment[] = [];
        for (const list of results) {
          for (const att of list) {
            if (!seen.has(att.id)) {
              seen.add(att.id);
              merged.push(att);
            }
          }
        }
        setAttachments(merged);
      })
      .catch(() => setLoadError(true))
      .finally(() => setFetching(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspaceId, module, String(moduleId), JSON.stringify(extraSources)]);

  // ── Upload a single file via presigned URL → register Attachment record ────
  const uploadFile = useCallback(
    async (file: File) => {
      if (file.size > maxSize) {
        toast.error(`File too large — max ${formatSize(maxSize)}`);
        return;
      }

      setUploading(true);
      try {
        // 1. Get presigned PUT URL from the attachment endpoint
        const presigned = (await apiClient.post(
          `/v1/${workspaceId}/attachments/presigned-url/`,
          {
            workspaceId,
            fileName: file.name,
            fileType: file.type,
            groupId: module, // use module as the S3 folder group
          },
        )) as { url: string; s3Key: string; publicUrl: string };

        // 2. PUT file bytes directly to S3
        const s3Res = await fetch(presigned.url, {
          method: "PUT",
          headers: { "Content-Type": file.type },
          body: file,
        });
        if (!s3Res.ok) throw new Error("S3 upload failed");

        // 3. Register the Attachment record in the backend
        const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
        const imgExts = ["jpg", "jpeg", "png", "gif", "svg", "webp", "jfif"];
        const docExts = ["pdf", "doc", "docx", "txt"];
        const sheetExts = ["xls", "xlsx", "csv"];
        const broadType = imgExts.includes(ext)
          ? "image"
          : docExts.includes(ext)
            ? "document"
            : sheetExts.includes(ext)
              ? "sheet"
              : "other";

        const formData = new FormData();
        formData.append("module", module);
        formData.append("module_id", String(moduleId));
        formData.append("file_name", file.name);
        formData.append("file_size", String(file.size));
        formData.append("mime_type", file.type);
        formData.append("s3_key", presigned.s3Key);
        formData.append("type", broadType);
        formData.append("extension_type", ext);

        const attachment = (await apiClient.post(
          `/v1/${workspaceId}/attachments/`,
          formData,
        )) as Attachment;

        setAttachments((prev) => [attachment, ...prev]);
        onUpload?.(attachment);
        toast.success("File uploaded");
      } catch (err: any) {
        toast.error(err?.message || "Upload failed");
      } finally {
        setUploading(false);
      }
    },
    [workspaceId, module, moduleId, maxSize, onUpload],
  );

  // ── Delete ──────────────────────────────────────────────────────────────────
  const handleDelete = async (id: string) => {
    if (!window.confirm("Delete this attachment?")) return;
    try {
      await apiClient.delete(`/v1/${workspaceId}/attachments/${id}/`);
      setAttachments((prev) => prev.filter((a) => a.id !== id));
      toast.success("Attachment deleted");
    } catch {
      toast.error("Could not delete attachment");
    }
  };

  // ── Drag & drop ─────────────────────────────────────────────────────────────
  const handleDrag = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(e.type === "dragenter" || e.type === "dragover");
  }, []);

  const handleDrop = useCallback(
    async (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setDragActive(false);
      const files = Array.from(e.dataTransfer.files ?? []);
      for (const f of files) await uploadFile(f);
    },
    [uploadFile],
  );

  const handleInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    for (const f of files) await uploadFile(f);
    e.target.value = "";
  };

  const inputId = `att-upload-${module}-${moduleId}`;

  return (
    <div className={cn("w-full space-y-3", className)}>
      {/* Upload zone */}
      {!readOnly && (
        <div
          className={cn(
            "border-2 border-dashed rounded-xl p-5 flex flex-col items-center justify-center transition-colors cursor-pointer select-none",
            dragActive
              ? "border-primary/40 bg-primary/10"
              : "border-gray-200 bg-gray-50/50 hover:border-primary/30 hover:bg-primary/5",
            uploading && "opacity-50 pointer-events-none",
          )}
          onDragEnter={handleDrag}
          onDragLeave={handleDrag}
          onDragOver={handleDrag}
          onDrop={handleDrop}
          onClick={() => document.getElementById(inputId)?.click()}
        >
          <input
            id={inputId}
            type="file"
            multiple
            className="hidden"
            onChange={handleInputChange}
          />
          {uploading ? (
            <Loader2 className="h-8 w-8 text-primary animate-spin mb-2" />
          ) : (
            <UploadCloud className="h-8 w-8 text-gray-300 mb-2" />
          )}
          <p className="text-sm font-medium text-gray-600">
            {uploading ? "Uploading…" : "Drop files or click to browse"}
          </p>
          <p className="text-xs text-gray-400 mt-0.5">
            Images, PDFs, documents — max {formatSize(maxSize)}
          </p>
        </div>
      )}

      {/* Attachment list */}
      {fetching && (
        <div className="flex items-center justify-center py-6 gap-2 text-gray-400">
          <Loader2 className="h-4 w-4 animate-spin" />
          <span className="text-xs">Loading attachments…</span>
        </div>
      )}

      {!fetching && loadError && (
        <p className="text-xs text-red-500 text-center py-2">
          Failed to load attachments.
        </p>
      )}

      {!fetching && attachments.length > 0 && (
        <div className="space-y-2">
          {attachments.map((att) => (
            <div
              key={att.id}
              className="flex items-center gap-3 p-3 bg-white border border-gray-100 rounded-lg shadow-sm group hover:border-gray-200 transition-colors"
            >
              <div className="shrink-0">
                <FileIcon type={att.type} mime={att.mime_type} />
              </div>
              <div className="flex-1 min-w-0">
                <p
                  className="text-sm font-medium text-gray-900 truncate"
                  title={att.file_name}
                >
                  {att.file_name}
                </p>
                <p className="text-xs text-gray-400">
                  {formatSize(att.file_size)}
                  {att.created_at
                    ? ` · ${new Date(att.created_at).toLocaleDateString()}`
                    : ""}
                </p>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                {att.url && (
                  <button
                    type="button"
                    title="Open"
                    className="p-1.5 rounded-lg text-gray-400 hover:text-gray-600 hover:bg-gray-100 transition-colors"
                    onClick={() => window.open(att.url, "_blank")}
                  >
                    <ExternalLink className="h-4 w-4" />
                  </button>
                )}
                {!readOnly && (
                  <button
                    type="button"
                    title="Delete"
                    className="p-1.5 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50 transition-colors"
                    onClick={() => handleDelete(att.id)}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {!fetching && !loadError && attachments.length === 0 && (
        <p className="text-xs text-gray-400 text-center py-3">
          No attachments.
        </p>
      )}
    </div>
  );
}
