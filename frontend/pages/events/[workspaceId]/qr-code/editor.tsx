import type { ReactElement } from "react";
import { useRouter } from "next/router";
import MainLayout from "@/components/main-layout";
import { IndividualQrEditor } from "@/components/individual-qr/IndividualQrEditor";
import { IndividualPageLoading } from "@/components/individual/IndividualWorkspacePage";

function IndividualQrEditorPage() {
  const router = useRouter();
  const workspaceId = Array.isArray(router.query.workspaceId)
    ? router.query.workspaceId[0]
    : router.query.workspaceId;
  const qrId = Array.isArray(router.query.id) ? router.query.id[0] : router.query.id;

  return (
    <div className="fixed inset-0 z-50 flex h-dvh w-screen flex-col bg-white">
      {!workspaceId || !router.isReady ? (
        <IndividualPageLoading />
      ) : (
        <IndividualQrEditor workspaceId={workspaceId} qrId={qrId} />
      )}
    </div>
  );
}

IndividualQrEditorPage.getLayout = function getLayout(page: ReactElement) {
  return <MainLayout>{page}</MainLayout>;
};

export default IndividualQrEditorPage;
