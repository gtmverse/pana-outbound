// @ts-nocheck
import { useState } from "react";
import { useRouter } from "next/router";
import { Check, Bell } from "lucide-react";
import { InlineLoader } from "@/components/ui/loader";
import { Button } from "@/components/ui/button";
import { NotificationItem } from "./NotificationItem";
import { getNotificationTargetPath } from "@/lib/notificationTargetPath";

interface NotificationPanelProps {
  notifications: any[];
  unreadCount: number;
  onMarkAsRead: (id: string) => void;
  onArchive: (id: string) => void;
  onClose: () => void;
  loading?: boolean;
  workspaceId?: string | null;
}

export function NotificationPanel({
  notifications,
  unreadCount,
  onMarkAsRead,
  onArchive,
  onClose,
  loading = false,
  workspaceId = null,
}: NotificationPanelProps) {
  const router = useRouter();

  // Show only unread and non-archived notifications in the panel
  const visibleNotifications = notifications.filter(
    (n) => !n.is_archived && !n.is_read
  );

  const handleClick = (notification: any) => {
    if (!notification.is_read) {
      onMarkAsRead(notification.id);
    }

    const targetPath = getNotificationTargetPath(workspaceId, notification);
    if (targetPath) {
      router.push(targetPath);
      onClose();
    }
  };

  const handleViewAllClick = () => {
    const ws = workspaceId || router.query.workspaceId;
    if (ws) {
      router.push(`/events/${ws}/notifications`);
    } else {
      router.push(`/notifications`);
    }
    onClose();
  };

  return (
    <div className="flex h-full flex-col">
      {/* Header */}
      <div className="flex items-center justify-between border-b px-6 py-4">
        <div className="flex items-center gap-2">
          <Bell className="h-4 w-4 text-gray-500" />
          <h3 className="text-sm font-semibold text-gray-900">
            Notifications
            {unreadCount > 0 && (
              <span className="ml-2 inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-red-500 px-1.5 text-xs font-bold text-white">
                {unreadCount > 99 ? "99+" : unreadCount}
              </span>
            )}
          </h3>
        </div>
      </div>

      {/* Notification List */}
      <div className="flex-1 overflow-y-auto">
        {loading ? (
          <div className="flex items-center justify-center py-12 text-gray-400">
            <InlineLoader />
          </div>
        ) : visibleNotifications.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 py-12 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-green-50">
              <Check className="h-6 w-6 text-green-500" />
            </div>
            <p className="text-sm font-medium text-gray-700">
              You're all caught up
            </p>
            <p className="text-xs text-gray-400">No new notifications</p>
          </div>
        ) : (
          <div className="divide-y divide-gray-100">
            {visibleNotifications.slice(0, 10).map((notification) => (
              <NotificationItem
                key={notification.id}
                notification={notification}
                onClick={() => handleClick(notification)}
                onArchive={() => onArchive(notification.id)}
              />
            ))}
            {visibleNotifications.length > 10 && (
              <div className="px-4 py-3 text-center text-xs text-gray-400">
                +{visibleNotifications.length - 10} more notifications
              </div>
            )}
          </div>
        )}
      </div>

      {/* Footer with View All Button */}
      <div className="border-t px-6 py-4">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={handleViewAllClick}
          className="w-full"
        >
          View All Notifications
        </Button>
      </div>
    </div>
  );
}