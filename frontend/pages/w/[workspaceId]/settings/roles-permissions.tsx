import type { ReactElement } from "react";
import Link from "next/link";
import { useRouter } from "next/router";
import useSWR from "swr";
import SettingsLayout from "@/components/settings/settings-layout";
import { apiClient } from "@/lib/apiClient";
import { RolesMatrix } from "@/components/settings/permissions/roles-matrix";

/** Roles are fixed (Admin, Member, Viewer); this page explains what each can do. */
export default function PermissionsPage() {
  const router = useRouter();
  const { data: userData } = useSWR("user-profile", () => apiClient.getMe());
  const ws = (router.query.workspaceId as string) || userData?.active_workspace?.id;

  return (
    <SettingsLayout activeSection="/settings/roles-permissions">
      <div className="mx-auto max-w-5xl px-8 py-8">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-gray-900 dark:text-foreground">Roles &amp; permissions</h1>
            <p className="mt-1 text-sm text-gray-500">Every member has one of three roles.</p>
          </div>
          {ws ? (
            <Link href={`/w/${ws}/settings/team`} className="text-sm font-medium text-indigo-600 hover:text-indigo-700 dark:text-indigo-300">
              Change someone&apos;s role in Team →
            </Link>
          ) : null}
        </div>
        <RolesMatrix currentRole={userData?.permissions?.workspace_role} />
      </div>
    </SettingsLayout>
  );
}

PermissionsPage.getLayout = function getLayout(page: ReactElement) {
  return page;
};
