import { useEffect, useMemo, useRef, useState, type ReactElement, type ReactNode } from "react";
import { useRouter } from "next/router";
import { CreditCard, Eye, Mail, MoreHorizontal, Plus, Trash2 } from "lucide-react";
import toast from "react-hot-toast";
import BrandKitLayout from "@/components/brand-kit-layout";
import { SignatureArt } from "@/components/email-signature/SignatureArt";
import { SignatureTemplatesTab } from "@/components/email-signature/SignatureTemplatesTab";
import {
  IndividualEmptyState,
  IndividualPageLoading,
  IndividualWorkspacePage,
} from "@/components/individual/IndividualWorkspacePage";
import { useOwnBusinessCard } from "@/components/individual/useOwnBusinessCard";
import { TeamSignaturesGrid } from "@/components/business-cards/TeamSignaturesGrid";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  buildFullSignatureHtml,
  buildSignatureLayoutPlainText,
  copySignatureToClipboard,
} from "@/lib/emailSignatureHtml";
import {
  EMAIL_SIGNATURE_LAYOUTS,
  signatureContentFromCard,
} from "@/lib/emailSignatureLayouts";
import { signatureColors } from "@/lib/signaturePalettes";
import {
  buildStoredSignatureHtml,
  signatureContentForDesign,
  signatureDesignView,
} from "@/lib/signatureDesignHtml";
import { withStableSignatureImages } from "@/lib/signatureEmailImages";
import {
  deleteSignatureDesign,
  loadSignatureDesigns,
  type StoredSignatureDesign,
} from "@/lib/signatureStorage";
import { getEffectiveShareUrl } from "@/lib/businessCardShareUrl";
import { usePublicSiteOrigin } from "@/lib/usePublicSiteOrigin";
import { workspacePath } from "@/lib/workspacePath";

const SAVED_PREVIEW_WIDTH = 260;

function SavedSignaturePreview({ children }: { children: ReactNode }) {
  const contentRef = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(120);
  const scale = SAVED_PREVIEW_WIDTH / 560;

  useEffect(() => {
    const content = contentRef.current;
    if (!content) return;
    const measure = () => setHeight(Math.ceil(content.scrollHeight * scale));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(content);
    return () => observer.disconnect();
  }, [scale, children]);

  return (
    <div className="overflow-hidden pointer-events-none select-none" style={{ width: SAVED_PREVIEW_WIDTH, height }}>
      <div
        ref={contentRef}
        style={{
          width: 560,
          transform: `scale(${scale})`,
          transformOrigin: "top left",
        }}
      >
        {children}
      </div>
    </div>
  );
}

type SignaturePreviewState = {
  title: string;
  art: ReactNode;
  onCopy: () => void;
  onEdit: () => void;
  editLabel: string;
};

/** Card thumbnail that opens the full-size preview. */
function PreviewThumb({
  title,
  onOpen,
  children,
}: {
  title: string;
  onOpen: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={`Preview ${title}`}
      className="group relative flex min-h-[140px] flex-1 cursor-zoom-in items-center justify-center bg-[#f7f3ed] p-3 outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
    >
      {children}
      <span className="pointer-events-none absolute inset-0 flex items-center justify-center bg-gray-900/0 opacity-0 transition group-hover:bg-gray-900/10 group-hover:opacity-100 group-focus-visible:opacity-100">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1.5 text-xs font-medium text-gray-900 shadow-sm">
          <Eye className="h-3.5 w-3.5" />
          Preview
        </span>
      </span>
    </button>
  );
}

function EmailSignaturePage() {
  const router = useRouter();
  const workspaceId = Array.isArray(router.query.workspaceId)
    ? router.query.workspaceId[0]
    : router.query.workspaceId;
  const tabQuery = Array.isArray(router.query.tab)
    ? router.query.tab[0]
    : router.query.tab;
  const [tab, setTab] = useState(tabQuery === "mine" ? "mine" : "templates");
  const [designs, setDesigns] = useState<StoredSignatureDesign[]>([]);
  const [designsReady, setDesignsReady] = useState(false);
  const [preview, setPreview] = useState<SignaturePreviewState | null>(null);
  const publicOrigin = usePublicSiteOrigin();
  const { card, cards, isLoading, currentUserEmail, currentUserId } =
    useOwnBusinessCard(workspaceId);
  // Admins also get the rest of the team's cards, so they see everyone's signature.
  const teamCards = currentUserId
    ? cards.filter((row) => String(row.user) !== String(currentUserId))
    : [];

  useEffect(() => {
    if (tabQuery === "mine") setTab("mine");
  }, [tabQuery]);

  useEffect(() => {
    if (!workspaceId) return;
    setDesigns(loadSignatureDesigns(workspaceId, currentUserId ?? undefined));
    setDesignsReady(true);
  }, [workspaceId, currentUserId]);

  const shareUrl = card
    ? getEffectiveShareUrl({
        cardId: card.id,
        publicSlug: card.public_slug,
        workspaceId,
        publicOrigin,
      })
    : "";

  const content = useMemo(
    () =>
      signatureContentFromCard(card, {
        cardUrl: shareUrl,
        emailFallback: currentUserEmail,
      }),
    [card, shareUrl, currentUserEmail],
  );

  // Copied HTML is pasted into mail apps, so its images must not expire.
  const emailContent = useMemo(() => withStableSignatureImages(content, card), [content, card]);

  const contentFor = (design: StoredSignatureDesign) =>
    signatureContentForDesign(content, design);

  const templatePalette = signatureColors();

  const designView = signatureDesignView;

  async function copyDesign(design: StoredSignatureDesign) {
    const html = buildStoredSignatureHtml(design, emailContent);
    const plain = buildSignatureLayoutPlainText(contentFor(design));
    const mode = await copySignatureToClipboard(html, plain);
    toast.success(mode === "html" ? "Signature copied" : "Signature text copied");
  }

  // Until they save their own, everyone has a signature built from their business card.
  const defaultLayoutId = EMAIL_SIGNATURE_LAYOUTS[0]?.id || "";

  async function copyDefault() {
    const html = buildFullSignatureHtml({ layoutId: defaultLayoutId, content: emailContent });
    const mode = await copySignatureToClipboard(html, buildSignatureLayoutPlainText(content));
    toast.success(mode === "html" ? "Signature copied" : "Signature text copied");
  }

  function removeDesign(id: string) {
    if (!workspaceId) return;
    if (!window.confirm("Delete this signature?")) return;
    deleteSignatureDesign(workspaceId, id, currentUserId ?? undefined);
    setDesigns(loadSignatureDesigns(workspaceId, currentUserId ?? undefined));
  }

  return (
    <IndividualWorkspacePage>
      <Tabs value={tab} onValueChange={setTab} className="w-full">
        <div className="sticky top-0 z-20 -mx-4 mb-6 flex items-center justify-between gap-3 bg-white px-4 pb-1 sm:-mx-6 sm:px-6">
          <TabsList className="h-9 w-fit rounded-lg border border-gray-200 bg-white p-0.5">
            <TabsTrigger
              value="mine"
              className="rounded-md px-4 text-sm data-[state=active]:bg-gray-100 data-[state=active]:text-gray-900"
            >
              My signature
            </TabsTrigger>
            <TabsTrigger
              value="templates"
              className="gap-1.5 rounded-md px-4 text-sm data-[state=active]:bg-gray-100 data-[state=active]:text-gray-900"
            >
              Templates
              <Badge variant="secondary" className="h-5 min-w-5 px-1.5 font-medium">
                {EMAIL_SIGNATURE_LAYOUTS.length}
              </Badge>
            </TabsTrigger>
          </TabsList>
          <Button
            type="button"
            size="sm"
            className="gap-1.5"
            disabled={!workspaceId}
            onClick={() => {
              if (!workspaceId) return;
              router.push(workspacePath(workspaceId, "/email-signature/editor?new=1"));
            }}
          >
            <Plus className="h-4 w-4" />
            Create new
          </Button>
        </div>

        <TabsContent value="mine" className="mt-0">
          {!workspaceId || isLoading ? (
            <IndividualPageLoading />
          ) : !card ? (
            <IndividualEmptyState
              icon={CreditCard}
              title="No business card yet"
              description="Create your card first. Your signature uses the same name, photo, and logo."
              action={
                <Button
                  type="button"
                  size="sm"
                  onClick={() =>
                    router.push(workspacePath(workspaceId, "/business-card"))
                  }
                >
                  Open business card
                </Button>
              }
            />
          ) : !designsReady ? (
            <IndividualPageLoading />
          ) : designs.length === 0 ? (
            <div className="grid grid-cols-1 items-stretch gap-5 md:grid-cols-2 xl:grid-cols-3">
              <div className="flex h-full flex-col overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm">
                <p className="flex items-center gap-2 truncate px-4 py-3.5 text-sm font-medium text-gray-900">
                  My signature
                  <Badge variant="secondary" className="h-5 px-1.5 font-medium">
                    Default
                  </Badge>
                </p>
                <PreviewThumb
                  title="My signature"
                  onOpen={() =>
                    setPreview({
                      title: "My signature",
                      art: <SignatureArt layoutId={defaultLayoutId} content={content} />,
                      onCopy: () => void copyDefault(),
                      editLabel: "Customize",
                      onEdit: () =>
                        router.push(
                          workspacePath(
                            workspaceId,
                            `/email-signature/editor?new=1&layout=${encodeURIComponent(defaultLayoutId)}`,
                          ),
                        ),
                    })
                  }
                >
                  <SavedSignaturePreview>
                    <SignatureArt layoutId={defaultLayoutId} content={content} />
                  </SavedSignaturePreview>
                </PreviewThumb>
                <div className="mt-auto flex flex-wrap items-center gap-2 px-3 py-3">
                  <Button type="button" size="sm" onClick={() => void copyDefault()}>
                    Copy signature
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      router.push(
                        workspacePath(
                          workspaceId,
                          `/email-signature/editor?new=1&layout=${encodeURIComponent(defaultLayoutId)}`,
                        ),
                      )
                    }
                  >
                    Customize
                  </Button>
                </div>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 items-stretch gap-5 md:grid-cols-2 xl:grid-cols-3">
              {designs.map((design) => {
                const view = designView(design);
                const art = (
                  <SignatureArt
                    layoutId={design.layoutId}
                    content={contentFor(design)}
                    options={{
                      palette: view.palette,
                      banner: view.banner,
                      bannerHeadline: design.inlineBannerHeadline,
                      bannerSubline: design.inlineBannerSubline,
                      bannerDetail: design.inlineBannerDetail,
                      bannerCta: design.inlineBannerCta,
                      bannerLink: design.inlineBannerLink,
                      bannerColors: view.bannerColors,
                    }}
                  />
                );
                return (
                  <div
                    key={design.id}
                    className="flex h-full flex-col overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm"
                  >
                    <p className="truncate px-4 py-3.5 text-sm font-medium text-gray-900">
                      {design.signatureName || "My signature"}
                    </p>
                    <PreviewThumb
                      title={design.signatureName || "My signature"}
                      onOpen={() =>
                        setPreview({
                          title: design.signatureName || "My signature",
                          art,
                          onCopy: () => void copyDesign(design),
                          editLabel: "Edit signature",
                          onEdit: () =>
                            router.push(
                              workspacePath(
                                workspaceId,
                                `/email-signature/editor?id=${encodeURIComponent(design.id)}`,
                              ),
                            ),
                        })
                      }
                    >
                      <SavedSignaturePreview>{art}</SavedSignaturePreview>
                    </PreviewThumb>
                    <div className="mt-auto flex flex-wrap items-center gap-2 px-3 py-3">
                      <Button type="button" size="sm" onClick={() => void copyDesign(design)}>
                        Copy signature
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          router.push(
                            workspacePath(
                              workspaceId,
                              `/email-signature/editor?id=${encodeURIComponent(design.id)}`,
                            ),
                          );
                        }}
                      >
                        Edit signature
                      </Button>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="ml-auto h-8 w-8 text-gray-500"
                            aria-label={`More actions for ${design.signatureName || "signature"}`}
                          >
                            <MoreHorizontal className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-36">
                          <DropdownMenuItem
                            className="gap-2 text-red-600 focus:text-red-600"
                            onClick={() => removeDesign(design.id)}
                          >
                            <Trash2 className="h-4 w-4" />
                            Delete
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          {!isLoading && teamCards.length > 0 ? (
            <section className="mt-10" aria-label="Team signatures">
              <div className="mb-1 flex items-center gap-2">
                <h2 className="text-sm font-semibold text-gray-900">Team signatures</h2>
                <Badge variant="secondary" className="h-5 min-w-5 px-1.5 font-medium">
                  {teamCards.length}
                </Badge>
              </div>
              <p className="mb-4 text-xs text-muted-foreground">
                Built from each member&apos;s business card. Members can personalise theirs here.
              </p>
              <TeamSignaturesGrid cards={teamCards} workspaceId={workspaceId} />
            </section>
          ) : null}
        </TabsContent>

        <TabsContent value="templates" className="mt-0">
          {!workspaceId || isLoading ? (
            <IndividualPageLoading />
          ) : !card ? (
            <IndividualEmptyState
              icon={Mail}
              title="Business card required"
              description="Add a card so templates can show your details in the editor."
              action={
                <Button
                  type="button"
                  size="sm"
                  onClick={() =>
                    router.push(workspacePath(workspaceId, "/business-card"))
                  }
                >
                  Create card
                </Button>
              }
            />
          ) : (
            <SignatureTemplatesTab
              content={content}
              palette={templatePalette}
              onUse={(id) => {
                router.push(
                  workspacePath(
                    workspaceId,
                    `/email-signature/editor?new=1&layout=${encodeURIComponent(id)}`,
                  ),
                );
              }}
            />
          )}
        </TabsContent>
      </Tabs>

      <Dialog open={Boolean(preview)} onOpenChange={(open) => !open && setPreview(null)}>
        <DialogContent className="max-w-3xl gap-0 p-0">
          <DialogHeader className="border-b px-6 py-4">
            <DialogTitle className="text-base">{preview?.title}</DialogTitle>
          </DialogHeader>
          <div className="overflow-x-auto bg-[#f7f3ed] px-6 py-8">
            {/* Full size, as recipients see it in their inbox. */}
            <div className="mx-auto w-fit min-w-0 rounded-lg bg-white p-6 shadow-sm">
              <div style={{ width: 560 }}>{preview?.art}</div>
            </div>
          </div>
          <DialogFooter className="gap-2 border-t px-6 py-4 sm:justify-end">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                const onEdit = preview?.onEdit;
                setPreview(null);
                onEdit?.();
              }}
            >
              {preview?.editLabel}
            </Button>
            <Button type="button" onClick={() => preview?.onCopy()}>
              Copy signature
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </IndividualWorkspacePage>
  );
}

EmailSignaturePage.getLayout = function getLayout(page: ReactElement) {
  return <BrandKitLayout activeSection="/email-signature">{page}</BrandKitLayout>;
};

export default EmailSignaturePage;
