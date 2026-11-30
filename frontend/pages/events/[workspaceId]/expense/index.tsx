import { useEffect, type ReactElement } from "react";
import { useRouter } from "next/router";
import MainLayout from "@/components/main-layout";
import { workspacePath } from "@/lib/workspacePath";

function IndividualExpenseRedirect() {
  const router = useRouter();
  const workspaceId = Array.isArray(router.query.workspaceId)
    ? router.query.workspaceId[0]
    : router.query.workspaceId;

  useEffect(() => {
    if (!router.isReady || !workspaceId) return;
    void router.replace(workspacePath(workspaceId, "/expenses"));
  }, [router, workspaceId]);

  return null;
}

IndividualExpenseRedirect.getLayout = function getLayout(page: ReactElement) {
  return <MainLayout>{page}</MainLayout>;
};

export default IndividualExpenseRedirect;
