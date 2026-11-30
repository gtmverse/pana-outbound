import type { ReactElement } from "react";
import { useRouter } from "next/router";
import MainLayout from "@/components/main-layout";
import { VirtualBackgroundEditor } from "@/components/virtual-backgrounds/VirtualBackgroundEditor";
import { IndividualPageLoading } from "@/components/individual/IndividualWorkspacePage";

function VirtualBackgroundEditorPage() {
  const router = useRouter();
  const workspaceId = Array.isArray(router.query.workspaceId)
    ? router.query.workspaceId[0]
    : router.query.workspaceId;
  const backgroundId = Array.isArray(router.query.id)
    ? router.query.id[0]
    : router.query.id;

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col">
      {!workspaceId || !router.isReady ? (
        <IndividualPageLoading />
      ) : (
        <VirtualBackgroundEditor
          workspaceId={workspaceId}
          backgroundId={backgroundId}
        />
      )}
    </div>
  );
}

VirtualBackgroundEditorPage.getLayout = function getLayout(page: ReactElement) {
  return <MainLayout>{page}</MainLayout>;
};

export default VirtualBackgroundEditorPage;
