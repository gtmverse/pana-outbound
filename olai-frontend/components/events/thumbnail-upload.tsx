import React, { useState } from "react";
import { UploadCloud, X, Image as ImageIcon, Loader2 } from "lucide-react";
import { toast } from "react-hot-toast";
import assetsService from "@/lib/assetsService";
import { resolveUploadMimeType } from "@/lib/uploadMimeType";
import { cn } from "@/lib/utils";

interface ThumbnailUploadProps {
  value: string;
  onChange: (url: string) => void;
  workspaceId: string;
  eventId: string;
  onFileSelect?: (file: File) => void;
}

export function ThumbnailUpload({
  value,
  onChange,
  workspaceId,
  eventId,
  onFileSelect,
}: ThumbnailUploadProps) {
  const [uploading, setUploading] = useState(false);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Check if it's an image
    if (!file.type.startsWith("image/")) {
      toast.error("Please upload an image file");
      return;
    }

    // If deferred upload is requested
    if (onFileSelect) {
      const localUrl = URL.createObjectURL(file);
      onChange(localUrl);
      onFileSelect(file);
      return;
    }

    try {
      setUploading(true);
      const mimeType = resolveUploadMimeType(file);

      // 1. Get Presigned URL
      const presignedData = await assetsService.getPresignedUrl(
        workspaceId,
        eventId,
        {
          fileName: file.name,
          fileType: mimeType,
          groupId: "thumbnails",
        },
      );

      const uploadUrl = presignedData.url ?? presignedData.upload_url;
      const s3Key = presignedData.s3Key || presignedData.s3_key;
      const publicUrl = (
        presignedData.publicUrl ??
        presignedData.public_url ??
        ""
      ).trim();

      // 2. Upload to S3
      const uploadResponse = await fetch(uploadUrl, {
        method: "PUT",
        headers: {
          "Content-Type": mimeType,
        },
        body: file,
      });

      if (!uploadResponse.ok) throw new Error("S3 Upload failed");

      // 3. Create Attachment Record (module: event_thumbnail)
      const fileExtension =
        file.name.split(".").pop()?.toLowerCase() || "unknown";

      const newAttachment = await assetsService.createAttachment(workspaceId, {
        module: "event_thumbnail",
        module_id: eventId,
        file_name: file.name,
        file_size: file.size,
        mime_type: mimeType,
        type: "image",
        extension_type: fileExtension,
        s3_key: s3Key,
        preview_url: publicUrl || undefined,
      });

      const finalUrl = (
        (newAttachment.url || newAttachment.preview_url || publicUrl || "") as string
      ).trim();
      onChange(
        finalUrl && /^https?:\/\//i.test(finalUrl) ? finalUrl : publicUrl,
      );
      toast.success("Thumbnail uploaded successfully");
    } catch (error) {
      console.error("Thumbnail upload error:", error);
      toast.error("Failed to upload thumbnail");
    } finally {
      setUploading(false);
    }
  };

  const removeThumbnail = () => {
    onChange("");
  };

  return (
    <div>
      {value ? (
        <div className="relative h-20 w-32 rounded-lg overflow-hidden border bg-gray-50 group shrink-0">
          <img
            src={value}
            alt="Event thumbnail"
            className="w-full h-full object-cover"
          />
          <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
            <button
              onClick={removeThumbnail}
              className="p-1.5 bg-white rounded-full text-red-600 hover:bg-red-50 transition-colors"
              type="button"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      ) : (
        <label
          className={cn(
            "inline-flex items-center gap-3 h-10 px-4 rounded-lg border border-dashed cursor-pointer transition-colors text-sm",
            uploading
              ? "bg-gray-50 cursor-not-allowed border-gray-200 text-gray-400"
              : "border-gray-300 hover:bg-gray-50 hover:border-primary text-gray-500",
          )}
        >
          {uploading ? (
            <>
              <Loader2 className="w-4 h-4 text-primary animate-spin shrink-0" />
              <span>Uploading…</span>
            </>
          ) : (
            <>
              <UploadCloud className="w-4 h-4 text-gray-400 shrink-0" />
              <span className="font-medium">Upload thumbnail</span>
              <span className="text-xs text-gray-400">PNG, JPG, WebP</span>
            </>
          )}
          <input
            type="file"
            className="hidden"
            accept="image/*"
            onChange={handleFileChange}
            disabled={uploading}
          />
        </label>
      )}
    </div>
  );
}
