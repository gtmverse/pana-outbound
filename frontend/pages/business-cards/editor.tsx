import { useEffect } from "react";
import { useRouter } from "next/router";
import useSWR from "swr";
import { getSession } from "next-auth/react";
import type { GetServerSideProps } from "next";
import apiClient from "@/lib/apiClient";
import { workspacePath } from "@/lib/workspacePath";
import { SectionLoader } from "@/components/ui/loader";

/**
 * Legacy URL: /business-cards/editor?id=…
 * Canonical route: /events/{workspaceId}/business-cards/editor?id=…
 */
export default function LegacyBusinessCardEditorRedirect() {
  const router = useRouter();
  const { data: user, isLoading } = useSWR("user-profile", () =>
    apiClient.getMe(),
  );
  const workspaceId = user?.active_workspace?.id;

  useEffect(() => {
    if (!router.isReady || isLoading) return;
    if (!workspaceId) return;

    const raw = router.query.id;
    const idStr =
      typeof raw === "string"
        ? raw
        : Array.isArray(raw) && raw[0]
          ? raw[0]
          : "";
    const suffix = idStr
      ? `?id=${encodeURIComponent(idStr)}`
      : "";
    const target = workspacePath(
      workspaceId,
      `/business-cards/editor${suffix}`,
    );
    void router.replace(target);
  }, [router, router.isReady, isLoading, workspaceId, router.query.id]);

  return (
    <div className="flex min-h-[40vh] items-center justify-center">
      <SectionLoader />
    </div>
  );
}

export const getServerSideProps: GetServerSideProps = async (context) => {
  const session = await getSession(context);
  if (!session) {
    return { redirect: { destination: "/login", permanent: false } };
  }
  const u = session.user as {
    is_signup_completed?: boolean;
    workspace_onboarding_exempt?: boolean;
  };
  if (!u?.is_signup_completed && !u?.workspace_onboarding_exempt) {
    return { redirect: { destination: "/onboarding", permanent: false } };
  }
  return { props: {} };
};
