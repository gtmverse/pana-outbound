// @ts-nocheck
import SettingsLayout from "@/components/settings/settings-layout";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

export default function SecurityPage() {
  return (
    <SettingsLayout activeSection="/settings/security">
      <div className="flex flex-col gap-6 p-8">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Security</h1>
          <p className="text-sm text-gray-600 mt-1">
            Manage your security settings and preferences
          </p>
        </div>
        <Card className="p-6">
          <div className="space-y-4">
            <Button variant="outline">Change Password</Button>
            <Button variant="outline">Enable Two-Factor Authentication</Button>
          </div>
        </Card>
      </div>
    </SettingsLayout>
  );
}

SecurityPage.getLayout = function getLayout(page) {
  return page;
};

