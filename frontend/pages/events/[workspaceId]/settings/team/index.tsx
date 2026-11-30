// @ts-nocheck
import SettingsLayout from "@/components/settings/settings-layout";
import WorkspaceTeamsPage from "@/components/workspace-teams/workspace-teams-page";

export default function SettingsTeamPage() {
  return (
    <SettingsLayout activeSection="/settings/team">
      <WorkspaceTeamsPage />
    </SettingsLayout>
  );
}

SettingsTeamPage.getLayout = function getLayout(page) {
  return page;
};
