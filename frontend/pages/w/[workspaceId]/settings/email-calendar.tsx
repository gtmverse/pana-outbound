// @ts-nocheck
import SettingsLayout from "@/components/settings/settings-layout";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

export default function EmailCalendarPage() {
  return (
    <SettingsLayout activeSection="/settings/email-calendar">
      <div className="flex flex-col gap-6 p-8">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Email & Calendar</h1>
          <p className="text-sm text-gray-600 mt-1">
            Manage your email and calendar integrations
          </p>
        </div>

        <Card className="p-6">
          <p className="text-gray-600">Email and calendar settings coming soon...</p>
        </Card>
      </div>
    </SettingsLayout>
  );
}

EmailCalendarPage.getLayout = function getLayout(page) {
  return page;
};

