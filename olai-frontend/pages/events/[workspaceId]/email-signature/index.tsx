import { useEffect, useMemo, useRef, useState, type ReactElement, type ReactNode } from "react";
import { useRouter } from "next/router";
import { CreditCard, Mail, MoreHorizontal, Plus, Trash2 } from "lucide-react";
import toast from "react-hot-toast";
import MainLayout from "@/components/main-layout";
import { SignatureArt } from "@/components/email-signature/SignatureArt";
import { SignatureTemplatesTab } from "@/components/email-signature/SignatureTemplatesTab";
import {
  IndividualEmptyState,
  IndividualPageLoading,
  IndividualWorkspacePage,
} from "@/components/individual/IndividualWorkspacePage";
import { useOwnBusinessCard } from "@/components/individual/useOwnBusinessCard";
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
  buildFullSignatureHtml,
  buildSignatureLayoutPlainText,
  copySignatureToClipboard,
} from "@/lib/emailSignatureHtml";
import {
  EMAIL_SIGNATURE_LAYOUTS,
  resolveBrixLayoutId,
  signatureContentFromCard,
  signatureSocialUrl,
} from "@/lib/emailSignatureLayouts";
import { signatureBannerById } from "@/lib/signatureBanners";
import { signatureColors } from "@/lib/signaturePalettes";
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
  const publicOrigin = usePublicSiteOrigin();
  const { card, isLoading, currentUserEmail, currentUserId } =
    useOwnBusinessCard(workspaceId);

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

  function contentFor(design: StoredSignatureDesign) {
    return {
      ...content,
      tagline: design.tagline ?? content.tagline,
      tagline2: design.tagline2 ?? content.tagline2,
      companyName: design.companyName ?? content.companyName,
      address: design.address ?? content.address,
      qrUrl: design.qrUrl || content.qrUrl,
      socials: {
        instagram: design.instagram
          ? signatureSocialUrl(design.instagram, "instagram")
          : content.socials.instagram,
        x: design.x ? signatureSocialUrl(design.x, "x") : content.socials.x,
        facebook: design.facebook
          ? signatureSocialUrl(design.facebook, "facebook")
          : content.socials.facebook,
        linkedin: design.linkedin
          ? signatureSocialUrl(design.linkedin, "linkedin")
          : content.socials.linkedin,
      },
    };
  }

  const templatePalette = signatureColors();

  function designView(design: StoredSignatureDesign) {
    const palette = signatureColors(design.paletteId, design.paletteColors);
    const banner = signatureBannerById(design.bannerId);
    return {
      palette,
      banner,
      bannerColors: banner
        ? {
            background: design.bannerBackground || banner.background,
            accent: design.bannerAccent || banner.accent,
          }
        : null,
    };
  }

  async function copyDesign(design: StoredSignatureDesign) {
    const view = designView(design);
    const html = buildFullSignatureHtml({
      layoutId: resolveBrixLayoutId(design.layoutId),
      content: contentFor(design),
      paletteId: design.paletteId,
      palette: view.palette,
      bannerId: design.bannerId,
      bannerHeadline: design.inlineBannerHeadline,
      bannerSubline: design.inlineBannerSubline,
      bannerDetail: design.inlineBannerDetail,
      bannerCta: design.inlineBannerCta,
      bannerLink: design.inlineBannerLink,
      bannerColors: view.bannerColors,
    });
    const plain = buildSignatureLayoutPlainText(contentFor(design));
    const mode = await copySignatureToClipboard(html, plain);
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
            <IndividualEmptyState
              icon={Mail}
              title="No signatures yet"
              description="Create one and it stays in this list. You can keep as many as you need."
            />
          ) : (
            <div className="grid grid-cols-1 items-stretch gap-5 md:grid-cols-2 xl:grid-cols-3">
              {designs.map((design) => {
                const view = designView(design);
                return (
                  <div
                    key={design.id}
                    className="flex h-full flex-col overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm"
                  >
                    <p className="truncate px-4 py-3.5 text-sm font-medium text-gray-900">
                      {design.signatureName || "My signature"}
                    </p>
                    <div className="flex min-h-[140px] flex-1 items-center justify-center bg-[#f7f3ed] p-3">
                      <SavedSignaturePreview>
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
                      </SavedSignaturePreview>
                    </div>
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
    </IndividualWorkspacePage>
  );
}

EmailSignaturePage.getLayout = function getLayout(page: ReactElement) {
  return <MainLayout>{page}</MainLayout>;
};

export default EmailSignaturePage;
