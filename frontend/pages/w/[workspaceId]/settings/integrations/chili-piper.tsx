import Link from "next/link";
import { useRouter } from "next/router";
import useSWR from "swr";
import { HiOutlineArrowLeft } from "react-icons/hi2";
import SettingsLayout from "@/components/settings/settings-layout";
import { SettingsEntityPageHeader } from "@/components/settings/settings-entity-ui";
import { ChiliPiperConfigPanel } from "@/components/integrations/ChiliPiperConfigPanel";
import apiClient from "@/lib/apiClient";
import { workspacePath } from "@/lib/workspacePath";
import { useWorkspaceAdminSettingsAccess } from "@/lib/permissions";

export default function ChiliPiperSettingsPage() {
  const router = useRouter();
  const { data: userData } = useSWR("user-profile", () => apiClient.getMe());
  const rawWs = router.query.workspaceId;
  const workspaceId =
    (typeof rawWs === "string" ? rawWs : Array.isArray(rawWs) ? rawWs[0] : undefined) ||
    userData?.active_workspace?.id;
  const { canManage } = useWorkspaceAdminSettingsAccess(userData, workspaceId);

  return (
    <SettingsLayout activeSection="/settings/integrations">
      <div className="mx-auto w-full max-w-4xl px-8 pt-8">
        {workspaceId ? (
          <Link
            href={workspacePath(workspaceId, "/settings/integrations")}
            className="mb-4 inline-flex items-center gap-1.5 text-sm text-gray-500 hover:text-gray-800"
          >
            <HiOutlineArrowLeft className="h-4 w-4" />
            Integrations
          </Link>
        ) : null}
        <SettingsEntityPageHeader
          title="Chili Piper"
          subtitle={null}
          canManage={canManage}
          action={null}
        />
        {workspaceId ? (
          <ChiliPiperConfigPanel
            workspaceId={workspaceId}
            canManage={canManage}
            currentUserEmail={userData?.user?.email || userData?.email || ""}
          />
        ) : null}
      </div>
    </SettingsLayout>
  );
}

ChiliPiperSettingsPage.getLayout = function getLayout(page) {
  return page;
};
