// @ts-nocheck
import SettingsLayout from "@/components/settings/settings-layout";
import { Card } from "@/components/ui/card";

export default function AutomationRulesPage() {
  return (
    <SettingsLayout activeSection="/settings/automation-rules">
      <div className="flex flex-col gap-6 p-8">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Automation Rules</h1>
          <p className="text-sm text-gray-600 mt-1">
            Create and manage automation rules for your workspace
          </p>
        </div>
        <Card className="p-6">
          <p className="text-gray-600">Automation rules coming soon...</p>
        </Card>
      </div>
    </SettingsLayout>
  );
}

AutomationRulesPage.getLayout = function getLayout(page) {
  return page;
};

