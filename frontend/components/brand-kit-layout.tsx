import type { ReactNode } from "react";
import useSWR from "swr";

import MainLayout from "@/components/main-layout";
import SettingsLayout from "@/components/settings/settings-layout";
import apiClient from "@/lib/apiClient";
import { getPlanSegmentFromMe } from "@/lib/authConfig";

/**
 * Brand kit pages (business card, email signature, virtual backgrounds, QR codes):
 * team (Events) workspaces open them from the main sidebar, so they keep the app shell;
 * individual (Olai) workspaces keep them under Settings.
 */
export default function BrandKitLayout({
  activeSection,
  children,
}: {
  activeSection: string;
  children: ReactNode;
}) {
  const { data: me } = useSWR("user-profile", () => apiClient.getMe());
  // Wait for the profile (usually cached) so the page doesn't mount in one shell then swap.
  if (!me) return <div className="h-screen bg-white dark:bg-background" />;
  if (getPlanSegmentFromMe(me) === "team") return <MainLayout>{children}</MainLayout>;
  return <SettingsLayout activeSection={activeSection}>{children}</SettingsLayout>;
}
