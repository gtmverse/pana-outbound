// @ts-nocheck
import { useState, useEffect, useRef, useCallback } from "react";
import useSWR from "swr";
import apiClient from "@/lib/apiClient";

const WS_BASE = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000")
  .replace(/^http/, "ws")
  .replace(/\/api\/?$/, "");

/**
 * Gunicorn (WSGI-only) cannot upgrade WebSockets; use Daphne/Uvicorn + ASGI for /ws/notifications/.
 * Set NEXT_PUBLIC_NOTIFICATIONS_WS=0 on the frontend when real-time WS is not deployed.
 */
function notificationsWebSocketEnabled(): boolean {
  const v = process.env.NEXT_PUBLIC_NOTIFICATIONS_WS;
  if (v === undefined || v === "") return true;
  const s = String(v).toLowerCase();
  return s !== "0" && s !== "false" && s !== "off" && s !== "no";
}

const MAX_WS_RECONNECT_ATTEMPTS = 6;

interface NotificationData {
  id: string;
  category: string;
  verb: string;
  title: string;
  description: string;
  target_type: string;
  target_id: string | null;
  target_url: string;
  actor: { id: string; name: string; email: string } | null;
  is_read: boolean;
  is_archived?: boolean;
  archived_at?: string;
  group_key: string;
  group_count: number;
  created_at: string;
  updated_at?: string;
}

interface UnreadCount {
  count: number;
  by_category: Record<string, number>;
}

interface UseNotificationsOptions {
  /** When false, skip list/archived fetches until the panel is opened. */
  loadLists?: boolean;
}

export function useNotifications(
  workspaceId: string | undefined,
  options: UseNotificationsOptions = {},
) {
  const loadLists = options.loadLists === true;
  const [notifications, setNotifications] = useState<NotificationData[]>([]);
  const [wsConnected, setWsConnected] = useState(false);
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wsFailCount = useRef(0);

  const {
    data: unreadData,
    mutate: mutateUnread,
  } = useSWR<UnreadCount>(
    workspaceId ? `notifications-unread-${workspaceId}` : null,
    () => apiClient.fetch(`/v1/${workspaceId}/notifications/unread-count/`),
    { refreshInterval: wsConnected ? 0 : 30000, revalidateOnFocus: true },
  );

  const {
    data: listData,
    mutate: mutateList,
  } = useSWR(
    workspaceId && loadLists ? `notifications-list-${workspaceId}` : null,
    () => apiClient.fetch(`/v1/${workspaceId}/notifications/?page_size=30`),
    { refreshInterval: wsConnected ? 0 : 30000, revalidateOnFocus: true },
  );

  const {
    data: archivedData,
    mutate: mutateArchived,
  } = useSWR(
    workspaceId && loadLists
      ? `notifications-archived-${workspaceId}`
      : null,
    () =>
      apiClient.fetch(
        `/v1/${workspaceId}/notifications/?is_archived=true&page_size=30`,
      ),
    { refreshInterval: wsConnected ? 0 : 30000, revalidateOnFocus: true },
  );

  const mergeNotifications = useCallback((active: any[], archived: any[]) => {
    const map = new Map<string, NotificationData>();
    [...(active || []), ...(archived || [])].forEach((item: NotificationData) => {
      map.set(item.id, item);
    });
    return Array.from(map.values()).sort((a, b) => {
      const da = new Date(a.updated_at || a.created_at).getTime();
      const db = new Date(b.updated_at || b.created_at).getTime();
      return db - da;
    });
  }, []);

  useEffect(() => {
    if (!loadLists) return;
    if (listData?.results || archivedData?.results) {
      setNotifications(
        mergeNotifications(listData?.results || [], archivedData?.results || []),
      );
    }
  }, [loadLists, listData, archivedData, mergeNotifications]);

  const connectWs = useCallback(async () => {
    if (!workspaceId || typeof window === "undefined") return;
    if (!notificationsWebSocketEnabled()) return;

    const token = await apiClient.getAccessToken();
    if (!token) return;

    if (wsFailCount.current >= MAX_WS_RECONNECT_ATTEMPTS) return;

    if (wsRef.current) {
      wsRef.current.close();
    }

    const ws = new WebSocket(
      `${WS_BASE}/ws/notifications/`,
      [`access_token.${token}`],
    );
    wsRef.current = ws;

    ws.onopen = () => {
      wsFailCount.current = 0;
      setWsConnected(true);
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);
        if (msg.type === "notification" && msg.data) {
          const incoming: NotificationData = msg.data;

          setNotifications((prev) => {
            if (incoming.group_key) {
              const idx = prev.findIndex(
                (n) => n.group_key === incoming.group_key,
              );
              if (idx >= 0) {
                const updated = [...prev];
                updated[idx] = { ...updated[idx], ...incoming };
                return updated;
              }
            }
            return [incoming, ...prev];
          });

          mutateUnread();
        }
      } catch {
        // ignore parse errors
      }
    };

    ws.onclose = () => {
      setWsConnected(false);
      if (!notificationsWebSocketEnabled()) return;
      wsFailCount.current += 1;
      if (wsFailCount.current >= MAX_WS_RECONNECT_ATTEMPTS) return;
      const delay = Math.min(5000 * wsFailCount.current, 30000);
      reconnectTimer.current = setTimeout(connectWs, delay);
    };

    ws.onerror = () => {
      ws.close();
    };
  }, [workspaceId, mutateUnread]);

  useEffect(() => {
    wsFailCount.current = 0;
    if (!notificationsWebSocketEnabled()) return;
    connectWs();
    return () => {
      if (reconnectTimer.current) clearTimeout(reconnectTimer.current);
      if (wsRef.current) wsRef.current.close();
    };
  }, [connectWs]);

  const markAsRead = useCallback(
    async (notificationId: string) => {
      if (!workspaceId) return;
      try {
        await apiClient.fetch(
          `/v1/${workspaceId}/notifications/${notificationId}/read/`,
          { method: "PATCH" },
        );
        setNotifications((prev) =>
          prev.map((n) =>
            n.id === notificationId ? { ...n, is_read: true } : n,
          ),
        );
        mutateUnread();
      } catch {
        // silently fail
      }
    },
    [workspaceId, mutateUnread],
  );

  const markAllAsRead = useCallback(
    async (category?: string) => {
      if (!workspaceId) return;
      try {
        await apiClient.fetch(
          `/v1/${workspaceId}/notifications/mark-all-read/`,
          {
            method: "POST",
            body: JSON.stringify(category ? { category } : {}),
          },
        );
        setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
        mutateUnread();
      } catch {
        // silently fail
      }
    },
    [workspaceId, mutateUnread],
  );

  const archiveNotification = useCallback(
    async (notificationId: string) => {
      if (!workspaceId) return;
      try {
        await apiClient.fetch(
          `/v1/${workspaceId}/notifications/${notificationId}/archive/`,
          { method: "PATCH" },
        );
        setNotifications((prev) =>
          prev.map((n) =>
            n.id === notificationId
              ? { ...n, is_archived: true, archived_at: new Date().toISOString() }
              : n,
          ),
        );
        mutateUnread();
        mutateArchived();
      } catch {
        // silently fail
      }
    },
    [workspaceId, mutateUnread, mutateArchived],
  );

  return {
    notifications,
    unreadCount: unreadData?.count ?? 0,
    unreadByCategory: unreadData?.by_category ?? {},
    wsConnected,
    markAsRead,
    markAllAsRead,
    archiveNotification,
    refresh: () => {
      mutateUnread();
      if (loadLists) {
        mutateList();
        mutateArchived();
      }
    },
  };
}
