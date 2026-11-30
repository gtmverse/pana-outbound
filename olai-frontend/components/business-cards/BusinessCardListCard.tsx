"use client";

import { useState, useMemo } from "react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import {
  Trash2,
  MoreHorizontal,
  Pencil,
  Share2,
  AlertTriangle,
} from "lucide-react";
import apiClient from "@/lib/apiClient";
import { BusinessCard } from "@/components/business-cards/types";
import BusinessCardPreview from "@/components/business-cards/BusinessCardPreview";
import { resolveBusinessCardTemplate } from "@/components/business-cards/templates-config";
import { DEFAULT_COLORS } from "@/components/business-cards/color-palettes";
import { DeleteDialog } from "@/components/ui/delete-dialog";
import { UserAvatar } from "@/components/ui/user-avatar";
import toast from "react-hot-toast";
import { clearDraftForCard } from "./CreateCardModal";

/** Member identity photo for list rows — not the card-only avatar override. */
function memberAvatarForListRow(card: BusinessCard): string | undefined {
  if (card.user_profile_avatar_url) return card.user_profile_avatar_url;
  const hasCardOnly =
    card.card_avatar_url != null && String(card.card_avatar_url).trim() !== "";
  if (!hasCardOnly && card.avatar_url) return card.avatar_url;
  return undefined;
}

function cardFacePhotoForPreview(card: BusinessCard): string {
  const custom = card.card_avatar_url?.trim();
  if (custom) return custom;
  return (
    card.user_profile_avatar_url?.trim() ||
    card.avatar_url?.trim() ||
    ""
  );
}

export function BusinessCardListCard({
  card,
  onDelete,
  onEdit,
  onShare,
}: {
  card: BusinessCard;
  onDelete: () => void;
  onEdit: () => void;
  onShare: () => void;
}) {
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const listMemberAvatar = memberAvatarForListRow(card);

  const layoutMeta = useMemo(
    () => resolveBusinessCardTemplate(card.layout_id || ""),
    [card.layout_id],
  );

  const previewColors = card.colors || DEFAULT_COLORS;
  const previewForm = useMemo(
    () => ({
      ...card,
      avatar_url: cardFacePhotoForPreview(card),
    }),
    [card],
  );
  const displayName =
    card.full_name?.trim() || card.user_name?.trim() || "Untitled card";
  const subtitle =
    card.designation?.trim() ||
    card.work_email?.trim() ||
    "";

  const confirmDeleteCard = async () => {
    const userProfile = await apiClient.getMe();
    const wsId = userProfile?.active_workspace?.id;
    if (!wsId) {
      toast.error("No active workspace.");
      throw new Error("No workspace");
    }
    try {
      await apiClient.batchDeleteBusinessCards(wsId, [card.id as string]);
      if (card.id) {
        clearDraftForCard(String(card.id));
      }
      onDelete();
      toast.success("Business card deleted successfully.");
    } catch (err: any) {
      toast.error(err.message || "Failed to delete business card");
      throw err;
    }
  };

  return (
    <>
      <div className="flex w-full flex-col gap-3 rounded-lg border border-gray-200 bg-white p-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <UserAvatar
              name={displayName}
              email={card.work_email}
              toneSeed={`${card.user_name}|${card.work_email}`}
              src={listMemberAvatar}
              size="sm"
              className="shrink-0"
            />
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-gray-900">
                {displayName}
              </p>
              {subtitle ? (
                <p className="truncate text-xs text-gray-500">{subtitle}</p>
              ) : null}
            </div>
          </div>

          <DropdownMenu.Root>
            <DropdownMenu.Trigger asChild>
              <button
                type="button"
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-gray-400 outline-none transition-colors hover:bg-gray-100 hover:text-gray-600"
                aria-label="Card actions"
              >
                <MoreHorizontal className="h-4 w-4" />
              </button>
            </DropdownMenu.Trigger>
            <DropdownMenu.Portal>
              <DropdownMenu.Content
                className="z-50 min-w-[160px] overflow-hidden rounded-xl border border-gray-100 bg-white p-1.5 shadow-xl animate-in fade-in zoom-in-95"
                sideOffset={5}
                align="end"
              >
                <DropdownMenu.Item
                  onClick={onEdit}
                  className="flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-gray-700 outline-none transition-colors hover:bg-gray-50 focus:bg-gray-50"
                >
                  <Pencil className="h-4 w-4" />
                  <span>Edit details</span>
                </DropdownMenu.Item>
                <DropdownMenu.Item
                  onClick={onShare}
                  className="flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-gray-700 outline-none transition-colors hover:bg-gray-50 focus:bg-gray-50"
                >
                  <Share2 className="h-4 w-4" />
                  <span>Share card</span>
                </DropdownMenu.Item>
                <DropdownMenu.Separator className="my-1 h-px bg-gray-100" />
                <DropdownMenu.Item
                  onSelect={() => setDeleteDialogOpen(true)}
                  className="flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-red-600 outline-none transition-colors hover:bg-red-50 focus:bg-red-50"
                >
                  <Trash2 className="h-4 w-4" />
                  <span>Delete card</span>
                </DropdownMenu.Item>
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>
        </div>

        {card.template_config_outdated ? (
          <div
            className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-left"
            role="status"
          >
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
            <p className="text-[11px] leading-snug text-amber-950">
              Template updated — edit and save to refresh this card.
            </p>
          </div>
        ) : null}

        <div className="h-[194px] w-full shrink-0 overflow-hidden rounded-xl border border-gray-100 bg-gray-100 pointer-events-none select-none">
          <BusinessCardPreview
            form={previewForm}
            template={layoutMeta}
            colors={previewColors}
            id={card.id ? String(card.id) : "list-card-preview"}
            bannerImageUrl={card.banner_image_url ?? undefined}
            contentAlignment={card.content_alignment}
            hideQr
            suppressCardQr
          />
        </div>
      </div>

      <DeleteDialog
        open={deleteDialogOpen}
        onOpenChange={setDeleteDialogOpen}
        title="Delete this business card?"
        description={`This will permanently remove "${card.full_name || "Untitled Card"}" from your workspace. This action cannot be undone.`}
        confirmText="Delete card"
        onConfirm={confirmDeleteCard}
      />
    </>
  );
}
