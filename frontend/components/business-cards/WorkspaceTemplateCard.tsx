"use client";

import Link from "next/link";
import { useState, useMemo } from "react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { Trash2, MoreHorizontal, Pencil, Star } from "lucide-react";
import toast from "react-hot-toast";
import apiClient from "@/lib/apiClient";
import {
  BusinessCard,
  BusinessCardConfiguration,
  BusinessCardTemplate,
} from "@/components/business-cards/types";
import BusinessCardPreview from "@/components/business-cards/BusinessCardPreview";
import {
  resolveBusinessCardTemplate,
  normalizeBusinessCardLayoutId,
} from "@/components/business-cards/templates-config";
import { DeleteDialog } from "@/components/ui/delete-dialog";
import { workspacePath } from "@/lib/workspacePath";

function buildTemplateListingPreviewForm(
  workspaceName: string,
  workspaceLogoUrl?: string,
): BusinessCard {
  return {
    full_name: "Alex Rivera",
    designation: "Senior Product Designer",
    company_name: workspaceName || "Your company",
    company_logo: workspaceLogoUrl,
    phone_country_code: "+1",
    phone_number: "555-0123",
    work_email: "alex@company.com",
    website: "www.company.com",
    address: "123 Innovation Dr, San Francisco, CA",
    social_links: [
      { type: "linkedin", url: "https://linkedin.com/in/example" },
    ],
    avatar_url:
      "https://api.dicebear.com/7.x/avataaars/png?seed=TemplatePreview&size=90",
  };
}

function layoutLabelForTemplate(layoutId: string) {
  const id = normalizeBusinessCardLayoutId(layoutId);
  return resolveBusinessCardTemplate(id).name;
}

function layoutMetaForTemplate(layoutId: string): BusinessCardTemplate {
  return resolveBusinessCardTemplate(layoutId);
}

/** One saved workspace template with live thumbnail and actions */
export function WorkspaceTemplateCard({
  template: t,
  workspaceId,
  isDefault,
  isAdmin,
  onRefresh,
  workspaceName,
  workspaceLogoUrl,
  from,
}: {
  template: BusinessCardConfiguration;
  workspaceId: string;
  isDefault: boolean;
  isAdmin: boolean;
  onRefresh: () => Promise<void>;
  workspaceName: string;
  workspaceLogoUrl?: string;
  /** Page the editor should return to (see business-cards/editor `from`). */
  from?: "brand-kit";
}) {
  const [busy, setBusy] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);

  const editHref = workspacePath(
    workspaceId,
    `/business-cards/editor?id=${t.id}${from ? `&from=${from}` : ""}`,
  );
  const layoutLabel = layoutLabelForTemplate(t.layout_id);
  const layoutMeta = layoutMetaForTemplate(t.layout_id);

  const previewForm = useMemo(
    () => buildTemplateListingPreviewForm(workspaceName, workspaceLogoUrl),
    [workspaceName, workspaceLogoUrl],
  );

  const setDefault = async () => {
    if (isDefault || !isAdmin) return;
    setBusy(true);
    try {
      await apiClient.updateBusinessCardTemplate(workspaceId, t.id, {
        is_active: true,
      });
      await onRefresh();
      toast.success("Default template updated.");
    } catch (err: any) {
      toast.error(err.message || "Failed to set default template");
    } finally {
      setBusy(false);
    }
  };

  const confirmDeleteTemplate = async () => {
    try {
      await apiClient.deleteBusinessCardTemplate(workspaceId, t.id);
      await onRefresh();
      toast.success("Template deleted successfully.");
    } catch (err: any) {
      toast.error(err.message || "Failed to delete template");
      throw err;
    }
  };

  return (
    <>
      <div className="bg-white border border-[#e5e7eb] flex flex-col gap-4 items-start p-4 rounded-lg w-full">
        <div className="flex items-center justify-between w-full gap-2">
          <div className="flex flex-col min-w-0 flex-1">
            <span className="text-[#1a1a1a] text-sm font-medium leading-[1.25] truncate flex items-center gap-2 flex-wrap">
              <Link
                href={editHref}
                className="truncate hover:text-primary transition-colors"
              >
                {t.name}
              </Link>
              {isDefault ? (
                <span className="inline-flex items-center gap-1 shrink-0 rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide leading-3 text-primary">
                  <Star className="h-3 w-3 fill-primary/50 text-primary" />
                  Default
                </span>
              ) : null}
            </span>
            <span className="text-xs text-gray-500 truncate mt-0.5">
              {layoutLabel}
            </span>
          </div>

          <DropdownMenu.Root>
            <DropdownMenu.Trigger asChild>
              <button
                type="button"
                disabled={busy}
                className="flex h-6 w-6 items-center justify-center text-[#9ca3af] hover:text-[#4a4a4a] outline-none transition-colors shrink-0 disabled:opacity-50"
              >
                <MoreHorizontal className="h-5 w-5" />
              </button>
            </DropdownMenu.Trigger>
            <DropdownMenu.Portal>
              <DropdownMenu.Content
                className="z-50 min-w-[180px] overflow-hidden rounded-xl border border-gray-100 bg-white p-1.5 shadow-xl animate-in fade-in zoom-in-95"
                sideOffset={5}
                align="end"
              >
                <DropdownMenu.Item asChild>
                  <Link
                    href={editHref}
                    className="flex cursor-pointer items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-semibold text-gray-700 outline-none hover:bg-primary/10 hover:text-primary focus:bg-primary/10 focus:text-primary transition-colors"
                  >
                    <Pencil className="h-4 w-4" />
                    <span>Edit template</span>
                  </Link>
                </DropdownMenu.Item>
                {isAdmin ? (
                  <>
                    <DropdownMenu.Separator className="my-1.5 h-px bg-gray-100" />
                    {!isDefault ? (
                      <DropdownMenu.Item
                        onClick={setDefault}
                        disabled={busy}
                        className="flex cursor-pointer items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-semibold text-gray-700 outline-none hover:bg-primary/10 hover:text-primary focus:bg-primary/10 focus:text-primary transition-colors disabled:opacity-50"
                      >
                        <Star className="h-4 w-4" />
                        <span>Set as default</span>
                      </DropdownMenu.Item>
                    ) : null}
                    <DropdownMenu.Item
                      onSelect={() => setDeleteDialogOpen(true)}
                      disabled={busy}
                      className="flex cursor-pointer items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-semibold text-red-600 outline-none hover:bg-red-50 focus:bg-red-50 transition-colors disabled:opacity-50"
                    >
                      <Trash2 className="h-4 w-4" />
                      <span>Delete template</span>
                    </DropdownMenu.Item>
                  </>
                ) : null}
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>
        </div>

        <Link
          href={editHref}
          aria-label={`Open ${t.name}`}
          className="block h-[194px] rounded-xl shrink-0 w-full overflow-hidden bg-gray-100 border border-gray-100 cursor-pointer transition-shadow hover:ring-2 hover:ring-primary/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
        >
          <div className="h-full w-full pointer-events-none select-none">
            <BusinessCardPreview
              form={previewForm}
              template={layoutMeta}
              colors={t.colors}
              id={`template-thumb-${t.id}`}
              bannerImageUrl={t.banner_image_url}
              hideQr
            />
          </div>
        </Link>

        <p className="text-[12px] text-[#4a4a4a] w-full">
          {t.enabled_fields?.length ?? 0} fields enabled
          {isDefault
            ? " · default for new cards"
            : " · pick when creating a card if multiple templates exist"}
        </p>
      </div>
      <DeleteDialog
        open={deleteDialogOpen}
        onOpenChange={setDeleteDialogOpen}
        title="Delete this template?"
        description={`Delete "${t.name}"? Business cards that used this template will no longer be linked to it. This action cannot be undone.`}
        confirmText="Delete template"
        onConfirm={confirmDeleteTemplate}
      />
    </>
  );
}
