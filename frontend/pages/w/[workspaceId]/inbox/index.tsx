import type { ReactElement } from "react";
import { useRouter } from "next/router";
import useSWR from "swr";
import { Inbox } from "lucide-react";
import MainLayout from "@/components/main-layout";
import {
  IndividualEmptyState,
  IndividualPageLoading,
  IndividualWorkspacePage,
} from "@/components/individual/IndividualWorkspacePage";
import { NotificationItem } from "@/components/notifications/NotificationItem";
import { Button } from "@/components/ui/button";
import apiClient from "@/lib/apiClient";
import { getNotificationTargetPath } from "@/lib/notificationTargetPath";

function InboxPage() {
  const router = useRouter();
  const workspaceId = Array.isArray(router.query.workspaceId)
    ? router.query.workspaceId[0]
    : router.query.workspaceId;

  const { data, isLoading, mutate } = useSWR(
    workspaceId ? ["individual-inbox", workspaceId] : null,
    () =>
      apiClient.fetch(
        `/v1/${workspaceId}/notifications/?page=1&page_size=40`,
      ),
  );

  const notifications = Array.isArray(data?.results) ? data.results : [];
  const visible = notifications.filter((n) => !n.is_archived);
  const unreadCount = visible.filter((n) => !n.is_read).length;

  async function handleOpen(notification) {
    if (!workspaceId) return;
    if (!notification.is_read) {
      await apiClient.fetch(
        `/v1/${workspaceId}/notifications/${notification.id}/read/`,
        { method: "PATCH" },
      );
      void mutate();
    }
    const href = getNotificationTargetPath(workspaceId, notification);
    if (href) void router.push(href);
  }

  async function handleArchive(notification) {
    if (!workspaceId) return;
    await apiClient.fetch(
      `/v1/${workspaceId}/notifications/${notification.id}/archive/`,
      { method: "PATCH" },
    );
    void mutate();
  }

  async function markAllRead() {
    if (!workspaceId) return;
    await apiClient.fetch(`/v1/${workspaceId}/notifications/mark-all-read/`, {
      method: "POST",
      body: JSON.stringify({}),
    });
    void mutate();
  }

  return (
    <IndividualWorkspacePage
      title="Inbox"
      subtitle="Updates, replies, and reminders in one place."
      action={
        unreadCount > 0 ? (
          <Button type="button" variant="outline" size="sm" onClick={markAllRead}>
            Mark all read
          </Button>
        ) : null
      }
    >
      {isLoading ? (
        <IndividualPageLoading />
      ) : visible.length === 0 ? (
        <IndividualEmptyState
          icon={Inbox}
          title="Inbox is empty"
          description="New follow-up reminders and contact activity will land here."
        />
      ) : (
        <div className="overflow-hidden rounded-xl border border-gray-200 bg-white">
          {visible.map((notification, index) => (
            <NotificationItem
              key={notification.id}
              notification={notification}
              onClick={() => handleOpen(notification)}
              onArchive={() => handleArchive(notification)}
              isFirst={index === 0}
              isLast={index === visible.length - 1}
              roundedTop={index === 0}
              roundedbottom={index === visible.length - 1}
            />
          ))}
        </div>
      )}
    </IndividualWorkspacePage>
  );
}

InboxPage.getLayout = function getLayout(page: ReactElement) {
  return <MainLayout>{page}</MainLayout>;
};

export default InboxPage;
