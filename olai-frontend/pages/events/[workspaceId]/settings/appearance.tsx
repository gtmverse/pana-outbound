// @ts-nocheck
import SettingsLayout from "@/components/settings/settings-layout";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";

export default function AppearancePage() {
  return (
    <SettingsLayout activeSection="/settings/appearance">
      <div className="flex flex-col gap-6 p-8">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Appearance</h1>
          <p className="text-sm text-gray-600 mt-1">
            Customize the look and feel of your workspace
          </p>
        </div>

        <Card className="p-6">
          <div className="space-y-6">
            <div className="space-y-2">
              <Label>Theme</Label>
              <select className="w-full p-2 border rounded-md">
                <option>Light</option>
                <option>Dark</option>
                <option>System</option>
              </select>
            </div>
            <div className="flex justify-end">
              <Button>Save Changes</Button>
            </div>
          </div>
        </Card>
      </div>
    </SettingsLayout>
  );
}

AppearancePage.getLayout = function getLayout(page) {
  return page;
};

