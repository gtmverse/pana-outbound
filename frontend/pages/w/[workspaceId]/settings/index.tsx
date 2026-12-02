// @ts-nocheck
import { useEffect } from "react";
import { useRouter } from "next/router";
import SettingsLayout from "@/components/settings/settings-layout";
import { workspacePath } from "@/lib/workspacePath";

export default function SettingsPage() {
  const router = useRouter();

  useEffect(() => {
    if (!router.isReady) return;
    const raw = router.query.workspaceId;
    const id = Array.isArray(raw) ? raw[0] : raw;
    if (id && typeof id === "string") {
      router.replace(workspacePath(id, "/settings/profile"));
    }
  }, [router, router.isReady, router.query.workspaceId]);

  return (
    <SettingsLayout>
      <div className="flex items-center justify-center h-full">
        <p className="text-gray-500">Redirecting...</p>
      </div>
    </SettingsLayout>
  );
}

SettingsPage.getLayout = function getLayout(page) {
  return page;
};
