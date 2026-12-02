// @ts-nocheck
import { useState, useEffect, useCallback } from "react";
import useSWR from "swr";
import {
  Bell,
  CheckSquare,
  Users,
  CalendarDays,
  Receipt,
  Monitor,
  ShieldCheck,
  AlertCircle,
  Mail,
  Smartphone,
} from "lucide-react";
import { ButtonLoader } from "@/components/ui/loader";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import { LEAD_TABLE_CHECKBOX_CLASS } from "@/lib/leads-table-layout";
import SettingsLayout from "@/components/settings/settings-layout";
import apiClient from "@/lib/apiClient";
import { SettingsEntityPageHeader } from "@/components/settings/settings-entity-ui";

const CATEGORY_META = [
  {
    key: "task",
    label: "Task assignments",
    description: "Notify me when I'm assigned a task.",
    Icon: CheckSquare,
  },
  {
    key: "lead",
    label: "Leads",
    description:
      "Notify me when a new lead is created, assigned to me, changes status, or a bulk card scan finishes.",
    Icon: Users,
  },
  {
    key: "demo_booking",
    label: "Demo bookings",
    description:
      "Notify me when a demo booking is created, updated, or cancelled.",
    Icon: Monitor,
  },
  {
    key: "event",
    label: "Events",
    description: "Notify me when an event I manage is updated or cancelled.",
    Icon: CalendarDays,
  },
  {
    key: "expense",
    label: "Expenses",
    description:
      "Notify me when an expense is submitted for approval or its status changes.",
    Icon: Receipt,
  },
  {
    key: "admin",
    label: "Admin & workspace",
    description:
      "Notify for role changes, new member joins, and other workspace-level actions.",
    Icon: ShieldCheck,
  },
];

function prefsToMap(prefsPayload) {
  const categories = Array.isArray(prefsPayload)
    ? prefsPayload
    : prefsPayload?.categories || [];
  return {
    app: Object.fromEntries(
      categories.map((p) => [p.category, p.in_app_enabled]),
    ),
    email: Object.fromEntries(
      categories.map((p) => [p.category, p.email_enabled ?? false]),
    ),
  };
}

function mapToPayload(appMap, emailMap) {
  const categories = Object.keys(appMap).map((category) => ({
    category,
    in_app_enabled: appMap[category],
    email_enabled: emailMap[category] ?? false,
  }));
  return { categories };
}

function SkeletonRow() {
  return (
    <tr className="border-b border-gray-100">
      <td className="px-5 py-4">
        <div className="space-y-2">
          <div className="h-3.5 w-32 animate-pulse rounded bg-gray-100" />
          <div className="h-3 w-56 animate-pulse rounded bg-gray-100" />
        </div>
      </td>
      <td className="px-4 py-4">
        <div className="mx-auto h-4 w-4 animate-pulse rounded border border-gray-200 bg-gray-100" />
      </td>
      <td className="px-4 py-4">
        <div className="mx-auto h-4 w-4 animate-pulse rounded border border-gray-200 bg-gray-100" />
      </td>
    </tr>
  );
}

function NotificationCheckbox({ checked, onCheckedChange, disabled, label }) {
  return (
    <div className="flex justify-center">
      <Checkbox
        checked={checked}
        onCheckedChange={onCheckedChange}
        disabled={disabled}
        aria-label={label}
        className={LEAD_TABLE_CHECKBOX_CLASS}
      />
    </div>
  );
}

export default function NotificationsPage() {
  const { data: userData } = useSWR("user-profile", () => apiClient.getMe());
  const workspaceId = userData?.active_workspace?.id;

  const prefsKey = workspaceId ? `notification-prefs-${workspaceId}` : null;

  const {
    data: prefsData,
    isLoading,
    mutate,
  } = useSWR(prefsKey, () => apiClient.getNotificationPreferences(workspaceId));

  const [draftApp, setDraftApp] = useState({});
  const [draftEmail, setDraftEmail] = useState({});
  const [savedApp, setSavedApp] = useState({});
  const [savedEmail, setSavedEmail] = useState({});
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(null);
  const [dailyDigest, setDailyDigest] = useState(true);
  const [savedDailyDigest, setSavedDailyDigest] = useState(true);

  useEffect(() => {
    if (!prefsData) return;
    const map = prefsToMap(prefsData);
    setSavedApp(map.app);
    setDraftApp(map.app);
    setSavedEmail(map.email);
    setDraftEmail(map.email);
    const digest =
      typeof prefsData?.daily_digest_enabled === "boolean"
        ? prefsData.daily_digest_enabled
        : true;
    setDailyDigest(digest);
    setSavedDailyDigest(digest);
  }, [prefsData]);

  const hasUnsavedChanges =
    (Object.keys(draftApp).length > 0 &&
      CATEGORY_META.some(
        (c) =>
          draftApp[c.key] !== savedApp[c.key] ||
          draftEmail[c.key] !== savedEmail[c.key],
      )) ||
    dailyDigest !== savedDailyDigest;

  const handleToggleApp = useCallback((category, value) => {
    setDraftApp((prev) => ({ ...prev, [category]: value }));
    setSaveError(null);
  }, []);

  const handleToggleEmail = useCallback((category, value) => {
    setDraftEmail((prev) => ({ ...prev, [category]: value }));
    setSaveError(null);
  }, []);

  const handleDigestChange = useCallback((value) => {
    setDailyDigest(value);
    setSaveError(null);
  }, []);

  const handleCancel = useCallback(() => {
    setDraftApp(savedApp);
    setDraftEmail(savedEmail);
    setDailyDigest(savedDailyDigest);
    setSaveError(null);
  }, [savedApp, savedEmail, savedDailyDigest]);

  const handleSave = useCallback(async () => {
    if (!workspaceId) return;
    setSaving(true);
    setSaveError(null);
    try {
      await apiClient.updateNotificationPreferences(workspaceId, {
        ...mapToPayload(draftApp, draftEmail),
        daily_digest_enabled: dailyDigest,
      });
      setSavedApp(draftApp);
      setSavedEmail(draftEmail);
      setSavedDailyDigest(dailyDigest);
      await mutate();
    } catch {
      setSaveError("Failed to save preferences. Please try again.");
    } finally {
      setSaving(false);
    }
  }, [workspaceId, draftApp, draftEmail, dailyDigest, mutate]);

  return (
    <SettingsLayout activeSection="/settings/notifications">
        <div className="flex h-full flex-col">
          <div className="flex-1 overflow-y-auto">
            <div className="mx-auto max-w-2xl px-8 py-8">
              <SettingsEntityPageHeader
                title="Notifications"
                subtitle="Customize your notification settings to stay informed without being overwhelmed."
              />

              <div className="space-y-8">
              {/* Daily digest */}
              <section>
                <h2 className="mb-3 text-sm font-semibold text-gray-900">
                  Daily digest
                </h2>
                <div className="flex items-start justify-between gap-4 rounded-xl border border-gray-200 bg-white px-5 py-4">
                  <div>
                    <p className="text-sm font-semibold text-gray-900">
                      Enable daily digest
                    </p>
                    <p className="mt-0.5 text-sm text-gray-500">
                      Includes tasks overdue and due today. Sent every morning
                      if any tasks are due or overdue.
                    </p>
                  </div>
                  <Switch
                    checked={dailyDigest}
                    onCheckedChange={handleDigestChange}
                  />
                </div>
              </section>

              {/* Collaboration notifications */}
              <section>
                <h2 className="mb-3 text-sm font-semibold text-gray-900">
                  Collaboration notifications
                </h2>
                <div className="overflow-hidden rounded-xl border border-gray-200 bg-white">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-gray-200 bg-gray-50/50">
                        <th className="px-5 py-3 text-left font-medium text-gray-500">
                          <span className="inline-flex items-center gap-2">
                            <Bell className="h-4 w-4" />
                            Notify me about
                          </span>
                        </th>
                        <th className="w-24 px-4 py-3 text-center font-medium text-gray-500">
                          <span className="inline-flex items-center justify-center gap-1.5">
                            <Mail className="h-4 w-4" />
                            Email
                          </span>
                        </th>
                        <th className="w-24 px-4 py-3 text-center font-medium text-gray-500">
                          <span className="inline-flex items-center justify-center gap-1.5">
                            <Smartphone className="h-4 w-4" />
                            App
                          </span>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {isLoading || !prefsData ? (
                        CATEGORY_META.map((c) => (
                          <SkeletonRow key={c.key} />
                        ))
                      ) : (
                        CATEGORY_META.map(({ key, label, description }) => {
                          const appEnabled = draftApp[key] ?? true;
                          const emailEnabled = draftEmail[key] ?? false;
                          return (
                            <tr
                              key={key}
                              className="border-b border-gray-100 last:border-0"
                            >
                              <td className="px-5 py-4">
                                <p className="font-semibold text-gray-900">
                                  {label}
                                </p>
                                <p className="mt-0.5 text-sm text-gray-500">
                                  {description}
                                </p>
                              </td>
                              <td className="px-4 py-4">
                                <NotificationCheckbox
                                  checked={emailEnabled}
                                  onCheckedChange={(val) =>
                                    handleToggleEmail(key, val === true)
                                  }
                                  label={`Email notifications for ${label}`}
                                />
                              </td>
                              <td className="px-4 py-4">
                                <NotificationCheckbox
                                  checked={appEnabled}
                                  onCheckedChange={(val) =>
                                    handleToggleApp(key, val === true)
                                  }
                                  label={`App notifications for ${label}`}
                                />
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </section>

              {saveError ? (
                <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  {saveError}
                </div>
              ) : null}
            </div>
            </div>
          </div>

          {hasUnsavedChanges ? (
            <div className="border-t border-gray-200 bg-white">
              <div className="mx-auto flex max-w-2xl items-center justify-between px-8 py-4">
                <p className="text-sm text-gray-500">You have unsaved changes.</p>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={handleCancel}
                    disabled={saving}
                    className="rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleSave}
                    disabled={saving}
                    className="inline-flex items-center gap-2 rounded-lg bg-primary px-5 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
                  >
                    {saving ? <ButtonLoader className="mr-1" /> : null}
                    {saving ? "Saving…" : "Save changes"}
                  </button>
                </div>
              </div>
            </div>
          ) : null}
        </div>
    </SettingsLayout>
  );
}

NotificationsPage.getLayout = function getLayout(page) {
  return page;
};
