import { useState, type ReactElement } from "react";
import { useRouter } from "next/router";
import useSWR from "swr";
import { CreditCard, Eye, MoreHorizontal, Plus, Trash2 } from "lucide-react";
import toast from "react-hot-toast";
import BrandKitLayout from "@/components/brand-kit-layout";
import {
  IndividualEmptyState,
  IndividualPageLoading,
  IndividualWorkspacePage,
} from "@/components/individual/IndividualWorkspacePage";
import { IndividualBusinessCardTemplates } from "@/components/individual/IndividualBusinessCardTemplates";
import { IndividualCardShareDialog } from "@/components/individual/IndividualCardUtilityPanels";
import BusinessCardPreview from "@/components/business-cards/BusinessCardPreview";
import { WorkspaceTemplateCard } from "@/components/business-cards/WorkspaceTemplateCard";
import {
  INDIVIDUAL_BUSINESS_CARD_TEMPLATES,
  resolveBusinessCardTemplate,
} from "@/components/business-cards/templates-config";
import { DEFAULT_COLORS } from "@/components/business-cards/color-palettes";
import type {
  BusinessCard,
  BusinessCardConfiguration,
} from "@/components/business-cards/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DeleteDialog } from "@/components/ui/delete-dialog";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import apiClient from "@/lib/apiClient";
import { getEffectiveShareUrl } from "@/lib/businessCardShareUrl";
import { getMeUserId } from "@/lib/meProfile";
import { usePublicSiteOrigin } from "@/lib/usePublicSiteOrigin";
import { workspacePath } from "@/lib/workspacePath";

function IndividualBusinessCardPage() {
  const router = useRouter();
  const workspaceId = Array.isArray(router.query.workspaceId)
    ? router.query.workspaceId[0]
    : router.query.workspaceId;
  const [tab, setTab] = useState("card");
  const [shareTarget, setShareTarget] = useState<BusinessCard | null>(null);
  const [previewTarget, setPreviewTarget] = useState<BusinessCard | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<BusinessCard | null>(null);
  const publicOrigin = usePublicSiteOrigin();

  const { data: userProfile } = useSWR("user-profile", () => apiClient.getMe());
  const currentUserId = getMeUserId(userProfile);

  const { data, isLoading, mutate } = useSWR(
    workspaceId ? ["individual-business-card", workspaceId] : null,
    () =>
      apiClient.get(
        `/v1/users/workspaces/${workspaceId}/business-cards/batch/`,
      ) as Promise<BusinessCard[]>,
  );

  // Admin-made workspace templates (the Pana Outbound team default card)
  const { data: workspaceTemplates, mutate: mutateWorkspaceTemplates } =
    useSWR<BusinessCardConfiguration[]>(
      workspaceId
        ? `/v1/users/workspaces/${workspaceId}/business-card-templates/`
        : null,
      async (url) =>
        apiClient.get(url) as Promise<BusinessCardConfiguration[]>,
    );
  const sortedWorkspaceTemplates = (
    Array.isArray(workspaceTemplates) ? workspaceTemplates : []
  )
    .slice()
    .sort((a, b) => Number(Boolean(b.is_active)) - Number(Boolean(a.is_active)));
  const isWorkspaceAdmin =
    userProfile?.permissions?.is_workspace_admin === true;

  const cards = currentUserId
    ? (Array.isArray(data) ? data : []).filter(
        (row) => String(row.user) === String(currentUserId),
      )
    : [];
  // Admins also receive the rest of the team's cards; members only get their own.
  const teamCards = currentUserId
    ? (Array.isArray(data) ? data : []).filter(
        (row) => String(row.user) !== String(currentUserId),
      )
    : [];
  const cardsLoading = isLoading || !currentUserId;
  const shareUrl = shareTarget
    ? getEffectiveShareUrl({
        cardId: shareTarget.id,
        publicSlug: shareTarget.public_slug,
        workspaceId,
        publicOrigin,
      })
    : "";

  function cardLabel(card: BusinessCard) {
    return (
      (card.card_title || "").trim() ||
      (card.full_name || "").trim() ||
      "Untitled card"
    );
  }

  async function setDefault(card: BusinessCard) {
    if (!workspaceId || !card.id || card.is_default) return;
    try {
      await apiClient.updateWorkspaceBusinessCardDetail(workspaceId, card.id, {
        is_default: true,
      });
      toast.success("Default card updated");
      await mutate();
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Could not set the default card";
      toast.error(message);
    }
  }

  async function confirmDelete() {
    if (!workspaceId || !deleteTarget?.id) return;
    try {
      await apiClient.batchDeleteBusinessCards(workspaceId, [deleteTarget.id]);
      toast.success("Card deleted");
      setDeleteTarget(null);
      await mutate();
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Could not delete this card";
      toast.error(message);
      throw err;
    }
  }

  function openNewCard() {
    if (!workspaceId) return;
    router.push(
      workspacePath(
        workspaceId,
        `/business-card/editor?new=1&draft=${Date.now()}`,
      ),
    );
  }

  /** A saved card tile. Team members' cards (admins only) can be edited, shared and previewed. */
  function renderCardTile(savedCard: BusinessCard, own: boolean) {
    const template = resolveBusinessCardTemplate(savedCard.layout_id || "");
    const label = cardLabel(savedCard);
    return (
      <article
        key={savedCard.id || label}
        className="flex min-w-0 flex-col overflow-hidden rounded-2xl border border-gray-200/90 bg-white shadow-sm"
      >
        <div
          className="flex cursor-pointer justify-center bg-[#FFF9F6] px-4 py-4 dark:bg-muted/40"
          onClick={() => {
            if (!workspaceId || !savedCard.id) return;
            router.push(
              workspacePath(
                workspaceId,
                `/business-card/editor?card=${encodeURIComponent(savedCard.id)}`,
              ),
            );
          }}
        >
          <div className="h-[396px] w-[196px] overflow-hidden rounded-2xl shadow-sm pointer-events-none select-none">
            <BusinessCardPreview
              id={String(savedCard.id)}
              form={savedCard}
              template={template || undefined}
              colors={savedCard.colors || DEFAULT_COLORS}
              bannerImageUrl={savedCard.banner_image_url || undefined}
              contentAlignment={savedCard.content_alignment}
              canvasOnly
              requireCardActions
            />
          </div>
        </div>
        <div className="flex items-center justify-between gap-2 border-t border-gray-100 px-3.5 py-3">
          <div className="min-w-0">
            <p
              className="truncate text-sm font-medium leading-5 text-gray-900"
              title={label}
            >
              {label}
            </p>
            <p className="truncate text-xs leading-4 text-muted-foreground">
              {own
                ? `${savedCard.is_default ? "Default · " : ""}${template?.name || "Custom"}`
                : savedCard.work_email || savedCard.user_name || template?.name || "Custom"}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8 rounded-full border-gray-200 bg-white px-3.5 text-xs text-gray-900 hover:bg-gray-50"
              onClick={() => {
                if (!workspaceId || !savedCard.id) return;
                router.push(
                  workspacePath(
                    workspaceId,
                    `/business-card/editor?card=${encodeURIComponent(savedCard.id)}`,
                  ),
                );
              }}
            >
              Edit
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="h-8 w-8 text-gray-500"
                  aria-label={`More actions for ${label}`}
                >
                  <MoreHorizontal className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-44">
                {own ? (
                  <DropdownMenuItem
                    className="gap-2"
                    disabled={Boolean(savedCard.is_default)}
                    onSelect={() => void setDefault(savedCard)}
                  >
                    {savedCard.is_default ? "Default card" : "Set as default"}
                  </DropdownMenuItem>
                ) : null}
                <DropdownMenuItem
                  className="gap-2"
                  onSelect={() => setShareTarget(savedCard)}
                >
                  Share
                </DropdownMenuItem>
                <DropdownMenuItem
                  className="gap-2"
                  onSelect={() => setPreviewTarget(savedCard)}
                >
                  <Eye className="h-4 w-4" />
                  Preview
                </DropdownMenuItem>
                {own ? (
                  <DropdownMenuItem
                    className="gap-2 text-red-600 focus:text-red-600"
                    onSelect={() => setDeleteTarget(savedCard)}
                  >
                    <Trash2 className="h-4 w-4" />
                    Delete
                  </DropdownMenuItem>
                ) : null}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </article>
    );
  }

  return (
    <IndividualWorkspacePage className="pt-0">
      <Tabs
        value={tab}
        onValueChange={setTab}
        className="flex w-full flex-col"
      >
        {/* Page scrolls as a whole; the tab bar stays pinned under the header. */}
        <div className="sticky top-0 z-20 flex h-16 shrink-0 items-center justify-between gap-3 bg-white dark:bg-background">
          <TabsList className="h-9 w-fit rounded-lg border border-gray-200 bg-white p-0.5">
            <TabsTrigger
              value="card"
              className="gap-1.5 rounded-md px-4 text-sm data-[state=active]:bg-gray-100 data-[state=active]:text-gray-900"
            >
              My cards
              {!cardsLoading && cards.length > 0 ? (
                <Badge
                  variant="secondary"
                  className="h-5 min-w-5 px-1.5 font-medium"
                >
                  {cards.length}
                </Badge>
              ) : null}
            </TabsTrigger>
            <TabsTrigger
              value="templates"
              className="gap-1.5 rounded-md px-4 text-sm data-[state=active]:bg-gray-100 data-[state=active]:text-gray-900"
            >
              Templates
              <Badge
                variant="secondary"
                className="h-5 min-w-5 px-1.5 font-medium"
              >
                {INDIVIDUAL_BUSINESS_CARD_TEMPLATES.length}
              </Badge>
            </TabsTrigger>
          </TabsList>
          <Button
            type="button"
            size="sm"
            className="gap-1.5"
            disabled={!workspaceId}
            onClick={openNewCard}
          >
            <Plus className="h-4 w-4" />
            New card
          </Button>
        </div>

        <div className="pb-2">
        <TabsContent value="card" className="mt-0">
          {cardsLoading ? (
            <IndividualPageLoading />
          ) : cards.length === 0 ? (
            <IndividualEmptyState
              icon={CreditCard}
              title="No business cards yet"
              description="Pick a template to create your first card. You can save as many as you need."
              action={
                <Button
                  type="button"
                  size="sm"
                  onClick={() => setTab("templates")}
                >
                  Browse templates
                </Button>
              }
            />
          ) : (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(228px,1fr))] gap-5 pb-2">
              {cards.map((savedCard) => renderCardTile(savedCard, true))}
            </div>
          )}
          {!cardsLoading && teamCards.length > 0 ? (
            <section className="mt-8" aria-label="Team cards">
              <div className="mb-3 flex items-center gap-2">
                <h2 className="text-sm font-semibold text-gray-900">Team cards</h2>
                <Badge variant="secondary" className="h-5 min-w-5 px-1.5 font-medium">
                  {teamCards.length}
                </Badge>
              </div>
              <div className="grid grid-cols-[repeat(auto-fill,minmax(228px,1fr))] gap-5 pb-2">
                {teamCards.map((teamCard) => renderCardTile(teamCard, false))}
              </div>
            </section>
          ) : null}
        </TabsContent>

        <TabsContent value="templates" className="mt-0">
          {workspaceId && sortedWorkspaceTemplates.length > 0 ? (
            <section className="mb-8">
              <div className="mb-3 flex items-end justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-gray-900">
                    Workspace templates
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    Your team&apos;s branded cards. The default is used for new
                    team cards.
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
                {sortedWorkspaceTemplates.map((template) => (
                  <WorkspaceTemplateCard
                    key={template.id}
                    template={template}
                    workspaceId={workspaceId}
                    isDefault={Boolean(template.is_active)}
                    isAdmin={isWorkspaceAdmin}
                    onRefresh={async () => {
                      await mutateWorkspaceTemplates();
                    }}
                    workspaceName={userProfile?.active_workspace?.name ?? ""}
                    workspaceLogoUrl={userProfile?.active_workspace?.logo_url}
                    from="brand-kit"
                  />
                ))}
              </div>
            </section>
          ) : null}
          {!workspaceId ? (
            <IndividualPageLoading />
          ) : (
            <IndividualBusinessCardTemplates
              card={null}
              onUse={(template) => {
                router.push(
                  workspacePath(
                    workspaceId,
                    `/business-card/editor?new=1&layout=${encodeURIComponent(template.id)}&draft=${Date.now()}`,
                  ),
                );
              }}
            />
          )}
        </TabsContent>

        </div>
      </Tabs>
      <IndividualCardShareDialog
        open={Boolean(shareTarget)}
        onOpenChange={(open) => {
          if (!open) setShareTarget(null);
        }}
        shareUrl={shareUrl}
        enabled={Boolean(shareTarget?.id && shareUrl)}
      />
      <Dialog
        open={Boolean(previewTarget)}
        onOpenChange={(open) => {
          if (!open) setPreviewTarget(null);
        }}
      >
        <DialogContent className="flex max-h-[min(92dvh,760px)] w-[calc(100vw-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-[420px] sm:rounded-2xl">
          <DialogHeader className="shrink-0 px-5 pb-2 pt-5 pr-12">
            <DialogTitle className="truncate text-base">
              {previewTarget ? cardLabel(previewTarget) : "Preview"}
            </DialogTitle>
          </DialogHeader>
          <div className="h-[min(70dvh,560px)] bg-[#f7f3ed] px-6 py-4">
            {previewTarget ? (
              <BusinessCardPreview
                id={String(previewTarget.id || "card-preview")}
                form={previewTarget}
                template={
                  resolveBusinessCardTemplate(previewTarget.layout_id || "") ||
                  undefined
                }
                colors={previewTarget.colors || DEFAULT_COLORS}
                bannerImageUrl={previewTarget.banner_image_url || undefined}
                contentAlignment={previewTarget.content_alignment}
                requireCardActions
              />
            ) : null}
          </div>
        </DialogContent>
      </Dialog>
      <DeleteDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title="Delete this card?"
        description={`“${deleteTarget ? cardLabel(deleteTarget) : "This card"}” will be removed. This cannot be undone.`}
        confirmText="Delete card"
        onConfirm={confirmDelete}
      />
    </IndividualWorkspacePage>
  );
}

IndividualBusinessCardPage.getLayout = function getLayout(page: ReactElement) {
  return <BrandKitLayout activeSection="/business-card">{page}</BrandKitLayout>;
};

export default IndividualBusinessCardPage;
