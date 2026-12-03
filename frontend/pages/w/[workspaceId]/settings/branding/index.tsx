// @ts-nocheck
import {
  useState,
  useEffect,
  type FormEvent,
} from "react";
import useSWR, { mutate as globalMutate } from "swr";
import Link from "next/link";
import { Check, ImageIcon, Info, Loader2 } from "lucide-react";
import SettingsLayout from "@/components/settings/settings-layout";
import { SectionLoader } from "@/components/ui/loader";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import apiClient from "@/lib/apiClient";
import toast from "react-hot-toast";
import { LogoUpload } from "@/components/settings/logo-upload";
import { AccentColorPicker } from "@/components/settings/accent-color-picker";
import assetsService from "@/lib/assetsService";
import { workspacePath } from "@/lib/workspacePath";
import { cn } from "@/lib/utils";

const ACCENT_PRESETS = [
  { id: "blue", label: "Blue", hex: "#2563eb" },
  { id: "green", label: "Green", hex: "#22c55e" },
  { id: "rose", label: "Rose", hex: "#f43f5e" },
  { id: "indigo", label: "Indigo", hex: "#6454e9" },
  { id: "orange", label: "Orange", hex: "#f97316" },
];

function normalizeHex(h) {
  if (!h || typeof h !== "string") return "";
  const s = h.trim();
  if (/^#[0-9A-Fa-f]{6}$/.test(s)) return s.toLowerCase();
  return "";
}

function presetForHex(hex) {
  const n = normalizeHex(hex);
  if (!n) return null;
  return ACCENT_PRESETS.find((p) => p.hex.toLowerCase() === n) || null;
}

export default function BrandingSettingsPage() {
  const [saving, setSaving] = useState(false);
  const [selectedFile, setSelectedFile] = useState(null);
  const [previewUrl, setPreviewUrl] = useState("");
  const [formLogo, setFormLogo] = useState("");
  const [formLogoUrl, setFormLogoUrl] = useState("");
  const [accentHex, setAccentHex] = useState("#6454e9");

  const { data: userData } = useSWR("user-profile", () => apiClient.getMe());
  const workspaceId = userData?.active_workspace?.id;
  const isAdmin = userData?.permissions?.is_workspace_admin;

  const { data: workspaceData, mutate } = useSWR(
    workspaceId ? `/workspace/${workspaceId}/settings` : null,
    () => (workspaceId ? apiClient.getWorkspaceSettings(workspaceId) : null),
  );

  useEffect(() => {
    if (workspaceData) {
      setFormLogo(workspaceData.logo || "");
      setFormLogoUrl(workspaceData.logo_url || "");
      setAccentHex(
        normalizeHex(workspaceData.accent_color) || "#6454e9",
      );
      setPreviewUrl("");
      setSelectedFile(null);
    }
  }, [workspaceData]);

  useEffect(() => {
    if (!selectedFile) {
      setPreviewUrl("");
      return;
    }
    const objectUrl = URL.createObjectURL(selectedFile);
    setPreviewUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [selectedFile]);

  const handleLogoSelect = (file) => {
    setSelectedFile(file);
    if (!file) {
      setFormLogoUrl("");
      setFormLogo("");
    }
  };

  const handleLogoRemove = () => {
    setSelectedFile(null);
    setFormLogoUrl("");
    setFormLogo("");
  };

  const activePreset = presetForHex(accentHex);
  const isCustom = !!normalizeHex(accentHex) && !activePreset;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!workspaceId) {
      toast.error("Workspace not found");
      return;
    }
    setSaving(true);
    try {
      let finalLogoId = formLogo;

      if (selectedFile) {
        toast.loading("Uploading logo...", { id: "upload" });
        const presignedData = await assetsService.getPresignedUrl(
          workspaceId,
          null,
          {
            fileName: selectedFile.name,
            fileType: selectedFile.type,
            groupId: "branding",
          },
        );
        const uploadUrl = presignedData.url;
        const s3Key = presignedData.s3Key || presignedData.s3_key;
        const publicUrl = presignedData.publicUrl;
        const uploadResponse = await fetch(uploadUrl, {
          method: "PUT",
          headers: { "Content-Type": selectedFile.type },
          body: selectedFile,
        });
        if (!uploadResponse.ok) throw new Error("S3 Upload failed");
        const fileExtension =
          selectedFile.name.split(".").pop()?.toLowerCase() || "unknown";
        const attachment = await assetsService.createAttachment(workspaceId, {
          module: "workspace_logo",
          module_id: workspaceId,
          file_name: selectedFile.name,
          file_size: selectedFile.size,
          mime_type: selectedFile.type,
          type: "image",
          extension_type: fileExtension,
          s3_key: s3Key,
          preview_url: publicUrl,
        });
        finalLogoId = attachment.id;
        toast.success("Logo uploaded", { id: "upload" });
      }

      const hex = normalizeHex(accentHex);
      await apiClient.updateWorkspaceSettings(workspaceId, {
        logo: finalLogoId || null,
        accent_color: hex || null,
      });
      toast.success("Branding saved");
      await mutate();
      await globalMutate("user-profile");
    } catch (error) {
      console.error(error);
      toast.error(
        error instanceof Error ? error.message : "Failed to save branding",
        { id: "upload" },
      );
    } finally {
      setSaving(false);
    }
  };

  if (!workspaceData) {
    return (
      <SettingsLayout activeSection="/settings/branding">
        <div className="flex min-h-[50vh] items-center justify-center bg-slate-50/50">
          <SectionLoader />
        </div>
      </SettingsLayout>
    );
  }

  return (
    <SettingsLayout activeSection="/settings/branding">
      <div className="min-h-full bg-gradient-to-b from-slate-50 via-white to-slate-50/90">
        <div className="mx-auto max-w-6xl px-5 py-8 sm:px-8 sm:py-10">
          <header className="mb-8 max-w-3xl">
            <h1 className="text-2xl font-semibold tracking-tight text-gray-900">
              Branding
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-gray-600">
              Logo and accent color for your workspace. Also see{" "}
              <Link
                href={
                  workspaceId
                    ? workspacePath(workspaceId, "/settings/general")
                    : "#"
                }
                className="font-medium text-primary underline-offset-4 hover:underline"
              >
                General
              </Link>{" "}
              for name and website.
            </p>
          </header>

          {!isAdmin ? (
            <div
              className="mb-6 flex gap-3 rounded-xl border border-amber-200/80 bg-amber-50/80 px-4 py-3 text-sm text-amber-950"
              role="status"
            >
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
              <p className="leading-relaxed">
                <span className="font-medium">View only.</span> Only workspace
                admins can edit branding.
              </p>
            </div>
          ) : null}

          <form onSubmit={handleSubmit} className="space-y-6">
            <Card className="rounded-xl border border-gray-200/90 bg-white p-6 shadow-sm sm:p-8">
              <div className="space-y-6">
                <div className="space-y-1">
                  <h2 className="text-sm font-semibold text-gray-900">Logo</h2>
                  <p className="text-sm text-gray-500">
                    This logo will be displayed in transaction PDFs and email
                    notifications.
                  </p>
                </div>
                <div className="space-y-3">
                  <Label className="flex items-center gap-2 text-gray-700">
                    <ImageIcon className="h-4 w-4 text-gray-500" />
                    Workspace logo
                  </Label>
                  <LogoUpload
                    value={previewUrl || formLogoUrl}
                    onFileSelect={handleLogoSelect}
                    onRemove={handleLogoRemove}
                    disabled={!isAdmin}
                  />
                  <p className="text-xs leading-relaxed text-gray-500">
                    PNG or SVG with transparency works well. Max 2MB.
                  </p>
                </div>
              </div>
            </Card>

            <Card className="rounded-xl border border-gray-200/90 bg-white p-6 shadow-sm sm:p-8">
              <div className="space-y-4">
                <div className="space-y-1">
                  <h2 className="text-sm font-semibold text-gray-900">
                    Accent color
                  </h2>
                  <p className="text-sm text-gray-500">
                    Used for highlights in PDFs and emails.
                  </p>
                </div>
                <Label className="text-sm font-medium text-gray-900">
                  Accent Color
                </Label>
                <div className="flex flex-wrap items-center gap-2">
                  {ACCENT_PRESETS.map((p) => {
                    const selected =
                      activePreset?.id === p.id && !isCustom;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        disabled={!isAdmin}
                        onClick={() => setAccentHex(p.hex)}
                        className={cn(
                          "flex items-center justify-center gap-1.5 rounded-lg border-2 transition-all focus:outline-none focus:ring-2 focus:ring-offset-2",
                          selected
                            ? "min-h-12 border-white px-3 py-2 shadow-md ring-2 ring-offset-1"
                            : "h-12 w-12 border-transparent hover:opacity-90",
                        )}
                        style={{
                          backgroundColor: p.hex,
                          ...(selected
                            ? { boxShadow: `0 0 0 2px ${p.hex}` }
                            : {}),
                        }}
                        aria-pressed={selected}
                        aria-label={p.label}
                      >
                        {selected ? (
                          <>
                            <Check
                              className="h-4 w-4 shrink-0 text-white drop-shadow"
                              strokeWidth={2.5}
                            />
                            <span className="text-sm font-semibold text-white drop-shadow">
                              {p.label}
                            </span>
                          </>
                        ) : null}
                      </button>
                    );
                  })}
                  <AccentColorPicker
                    value={accentHex}
                    onApply={(hex) => setAccentHex(hex)}
                    disabled={!isAdmin}
                    presets={ACCENT_PRESETS}
                    highlightCustom={isCustom}
                  />
                </div>
                {isCustom ? (
                  <p className="text-xs text-gray-500">
                    Custom:{" "}
                    <span className="font-mono font-medium text-gray-800">
                      {normalizeHex(accentHex)}
                    </span>
                  </p>
                ) : null}
              </div>
            </Card>

            {isAdmin ? (
              <div className="flex justify-end">
                <Button
                  type="submit"
                  disabled={saving}
                  className="min-w-[120px] font-medium"
                >
                  {saving ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    "Save changes"
                  )}
                </Button>
              </div>
            ) : null}
          </form>
        </div>
      </div>
    </SettingsLayout>
  );
}
