import { useEffect, type ReactElement } from "react";
import { useRouter } from "next/router";
import MainLayout from "@/components/main-layout";
import { workspacePath } from "@/lib/workspacePath";

function IndividualMeetingsRedirect() {
  const router = useRouter();
  const workspaceId = Array.isArray(router.query.workspaceId)
    ? router.query.workspaceId[0]
    : router.query.workspaceId;

  useEffect(() => {
    if (!router.isReady || !workspaceId) return;
    void router.replace(workspacePath(workspaceId, "/demo-bookings"));
  }, [router, workspaceId]);

  return null;
}

IndividualMeetingsRedirect.getLayout = function getLayout(page: ReactElement) {
  return <MainLayout>{page}</MainLayout>;
};

export default IndividualMeetingsRedirect;
