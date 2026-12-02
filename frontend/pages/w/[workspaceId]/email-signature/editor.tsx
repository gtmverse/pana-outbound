import type { ReactElement } from "react";
import { useRouter } from "next/router";
import MainLayout from "@/components/main-layout";
import { IndividualEmailSignatureEditor } from "@/components/email-signature/IndividualEmailSignatureEditor";
import { IndividualPageLoading } from "@/components/individual/IndividualWorkspacePage";
import { useOwnBusinessCard } from "@/components/individual/useOwnBusinessCard";
import { getEffectiveShareUrl } from "@/lib/businessCardShareUrl";
import { usePublicSiteOrigin } from "@/lib/usePublicSiteOrigin";

function EmailSignatureEditorPage() {
  const router = useRouter();
  const workspaceId = Array.isArray(router.query.workspaceId)
    ? router.query.workspaceId[0]
    : router.query.workspaceId;
  const layoutId = Array.isArray(router.query.layout)
    ? router.query.layout[0]
    : router.query.layout;
  const signatureId = Array.isArray(router.query.id)
    ? router.query.id[0]
    : router.query.id;
  const startFresh = router.query.new === "1";
  const publicOrigin = usePublicSiteOrigin();
  const { card, isLoading, currentUserEmail, currentUserId } =
    useOwnBusinessCard(workspaceId);

  const shareUrl = card
    ? getEffectiveShareUrl({
        cardId: card.id,
        publicSlug: card.public_slug,
        workspaceId,
        publicOrigin,
      })
    : "";

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col">
      {!workspaceId || isLoading ? (
        <IndividualPageLoading />
      ) : (
        <IndividualEmailSignatureEditor
          workspaceId={workspaceId}
          layoutId={layoutId}
          startFresh={startFresh}
          signatureId={signatureId}
          card={card}
          cardUrl={shareUrl}
          emailFallback={currentUserEmail}
          userId={currentUserId ?? undefined}
        />
      )}
    </div>
  );
}

EmailSignatureEditorPage.getLayout = function getLayout(page: ReactElement) {
  return <MainLayout>{page}</MainLayout>;
};

export default EmailSignatureEditorPage;
