// @ts-nocheck
"use client";

import { useRef, useState } from "react";
import { ImageIcon, Loader2, UploadCloud, X } from "lucide-react";
import { toast } from "react-hot-toast";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import assetsService from "@/lib/assetsService";
import { cn } from "@/lib/utils";

const DEFAULT_MAX_MB = 5;

export function LandingImageField({
  value,
  onChange,
  workspaceId,
  landingPageId,
  label = "Image",
  urlPlaceholder = "https://…",
  /** square = logo/favicon; wide = hero/media */
  preview = "wide",
  compact = false,
  maxSizeMb = DEFAULT_MAX_MB,
}: {
  value: string;
  onChange: (url: string) => void;
  workspaceId: string;
  landingPageId: string;
  label?: string;
  urlPlaceholder?: string;
  preview?: "wide" | "square";
  compact?: boolean;
  maxSizeMb?: number;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);

  const canUpload = Boolean(workspaceId && landingPageId);
  const isSquare = preview === "square" || compact;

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
      toast.error("Save the landing page first, then upload images.");
      return;
    }

    try {
      setUploading(true);

      const presignedData = await assetsService.getPresignedUrl(workspaceId, null, {
        fileName: file.name,
        fileType: file.type,
        groupId: "landing-pages",
      });

      const uploadUrl = presignedData.url ?? presignedData.upload_url;
      const s3Key = presignedData.s3Key || presignedData.s3_key;
      const publicUrl = (presignedData.publicUrl ?? presignedData.public_url ?? "").trim();

      const uploadResponse = await fetch(uploadUrl, {
        method: "PUT",
        headers: { "Content-Type": file.type },
        body: file,
      });

      if (!uploadResponse.ok) throw new Error("Upload failed");

      const fileExtension = file.name.split(".").pop()?.toLowerCase() || "unknown";

      const attachment = await assetsService.createAttachment(workspaceId, {
        module: "landing_page",
        module_id: landingPageId,
        file_name: file.name,
        file_size: file.size,
        mime_type: file.type,
        type: "image",
        extension_type: fileExtension,
        s3_key: s3Key,
        preview_url: publicUrl || undefined,
      });

      const finalUrl = (
        (attachment.url || attachment.preview_url || publicUrl || "") as string
      ).trim();

      onChange(finalUrl && /^https?:\/\//i.test(finalUrl) ? finalUrl : publicUrl);
      toast.success("Image uploaded");
    } catch (error) {
      console.error("Landing image upload failed:", error);
      toast.error("Could not upload image. Try again or paste a URL.");
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  return (
    <div className="space-y-2">
      {label ? <Label className="text-xs text-zinc-500">{label}</Label> : null}

      <div className="flex items-center gap-3">
        <div
          className={cn(
            "relative flex shrink-0 items-center justify-center overflow-hidden rounded-lg border border-zinc-200 bg-zinc-50",
            isSquare ? "h-12 w-12" : "h-16 w-28",
          )}
        >
          {value ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={value}
              alt=""
              className={cn("h-full w-full", isSquare ? "object-contain p-1" : "object-cover")}
            />
          ) : (
            <ImageIcon className="h-4 w-4 text-zinc-400" aria-hidden />
          )}
        </div>

        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8 gap-1.5 border-zinc-200 px-2.5 text-xs"
              disabled={uploading || !canUpload}
              onClick={() => inputRef.current?.click()}
            >
              {uploading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
              ) : (
                <UploadCloud className="h-3.5 w-3.5" aria-hidden />
              )}
              {uploading ? "Uploading…" : value ? "Replace" : "Upload"}
            </Button>
            {value ? (
              <button
                type="button"
                className="inline-flex h-8 items-center rounded-md px-2 text-xs text-zinc-500 transition-colors hover:bg-zinc-100 hover:text-red-600"
                disabled={uploading}
                onClick={() => onChange("")}
              >
                <X className="mr-1 h-3.5 w-3.5" aria-hidden />
                Remove
              </button>
            ) : null}
          </div>
          <p className="text-[10px] text-zinc-400">
            {canUpload ? `Max ${maxSizeMb}MB` : "Save page to enable upload"}
          </p>
        </div>
      </div>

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
        className="h-8 text-xs"
      />
    </div>
  );
}
