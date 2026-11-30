// @ts-nocheck
import { useRef, useState } from "react";
import { Loader2, UploadCloud, X } from "lucide-react";
import { toast } from "react-hot-toast";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import assetsService from "@/lib/assetsService";
import { resolveUploadMimeType } from "@/lib/uploadMimeType";
import { cn } from "@/lib/utils";

const DEFAULT_MAX_MB = 5;

export function SpeakerImageField({
  value,
  onChange,
  workspaceId,
  eventId,
  label = "Photo",
  urlPlaceholder = "https://… or upload from your computer",
  maxSizeMb = DEFAULT_MAX_MB,
}: {
  value: string;
  onChange: (url: string) => void;
  workspaceId?: string;
  eventId?: string;
  label?: string;
  urlPlaceholder?: string;
  maxSizeMb?: number;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);

  const canUpload = Boolean(workspaceId && eventId);

  const handleFile = async (file: File | null | undefined) => {
    if (!file) return;

    if (!file.type.startsWith("image/")) {
      toast.error("Please choose an image file (PNG, JPG, WebP, etc.)");
      return;
    }

    const maxBytes = maxSizeMb * 1024 * 1024;
    if (file.size > maxBytes) {
      toast.error(`Image must be ${maxSizeMb}MB or smaller`);
      return;
    }

    if (!canUpload) {
      toast.error("Event must be saved before uploading a speaker photo.");
      return;
    }

    try {
      setUploading(true);
      const mimeType = resolveUploadMimeType(file);

      const presignedData = await assetsService.getPresignedUrl(
        workspaceId,
        eventId,
        {
          fileName: file.name,
          fileType: mimeType,
          groupId: "speakers",
        },
      );

      const uploadUrl = presignedData.url ?? presignedData.upload_url;
      const s3Key = presignedData.s3Key || presignedData.s3_key;
      const publicUrl = (
        presignedData.publicUrl ??
        presignedData.public_url ??
        ""
      ).trim();

      const uploadResponse = await fetch(uploadUrl, {
        method: "PUT",
        headers: { "Content-Type": mimeType },
        body: file,
      });

      if (!uploadResponse.ok) throw new Error("Upload failed");

      const fileExtension =
        file.name.split(".").pop()?.toLowerCase() || "unknown";

      const attachment = await assetsService.createAttachment(workspaceId, {
        module: "event",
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
        (attachment.url || attachment.preview_url || publicUrl || "") as string
      ).trim();

      onChange(
        finalUrl && /^https?:\/\//i.test(finalUrl) ? finalUrl : publicUrl,
      );
      toast.success("Photo uploaded");
    } catch (error) {
      console.error("Speaker photo upload failed:", error);
      toast.error("Could not upload photo. Try again or paste a URL.");
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  return (
    <div className="space-y-2">
      {label ? (
        <Label className="text-xs font-medium text-gray-600">{label}</Label>
      ) : null}

      {value ? (
        <div className="group relative h-24 w-24 overflow-hidden rounded-full border border-gray-200 bg-gray-50">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={value} alt="" className="h-full w-full object-cover" />
          <div className="absolute inset-0 flex items-center justify-center gap-1.5 bg-black/40 opacity-0 transition-opacity group-hover:opacity-100">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              className="h-7 px-2 text-xs"
              disabled={uploading || !canUpload}
              onClick={() => inputRef.current?.click()}
            >
              Replace
            </Button>
            <button
              type="button"
              onClick={() => onChange("")}
              className="rounded-full bg-white p-1 text-red-600 hover:bg-red-50"
              aria-label="Remove photo"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      ) : (
        <div
          role="button"
          tabIndex={0}
          onClick={() => !uploading && canUpload && inputRef.current?.click()}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              if (!uploading && canUpload) inputRef.current?.click();
            }
          }}
          className={cn(
            "flex cursor-pointer items-center gap-2 rounded-lg border border-dashed px-3 py-2.5 text-sm transition-colors",
            uploading || !canUpload
              ? "cursor-not-allowed border-gray-200 bg-gray-50 text-gray-400"
              : "border-gray-300 text-gray-600 hover:border-gray-400 hover:bg-gray-50",
          )}
        >
          {uploading ? (
            <>
              <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
              <span>Uploading…</span>
            </>
          ) : (
            <>
              <UploadCloud className="h-4 w-4 shrink-0 text-gray-400" />
              <span className="font-medium">Upload photo</span>
              <span className="text-xs text-gray-400">
                PNG, JPG, WebP · max {maxSizeMb}MB
              </span>
            </>
          )}
        </div>
      )}

      <input
        ref={inputRef}
        type="file"
        className="hidden"
        accept="image/*"
        disabled={uploading || !canUpload}
        onChange={(e) => void handleFile(e.target.files?.[0])}
      />

      <Input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={urlPlaceholder}
        className="h-9 text-sm"
      />
    </div>
  );
}
