// @ts-nocheck
import type { ReactElement } from "react";
import { useState, useEffect } from "react";
import useSWR from "swr";
import { useRouter } from "next/router";
import { CheckCheck, ArrowLeft, Inbox, Filter, ChevronDown, X } from "lucide-react";
import MainLayout from "@/components/main-layout";
import { NotificationItem } from "@/components/notifications/NotificationItem";
import apiClient from "@/lib/apiClient";
import { Button } from "@/components/ui/button";
import { InlineLoader } from "@/components/ui/loader";
import { cn } from "@/lib/utils";
import { getNotificationTargetPath } from "@/lib/notificationTargetPath";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  DropdownMenuItem,
} from "@/components/ui/dropdown-menu";

const STATUSES = [
  { key: "unread", label: "Unread" },
  { key: "read", label: "Read" },
  { key: "archived", label: "Archived" },
];

const CATEGORIES = [
  { key: "task", label: "Tasks" },
  { key: "lead", label: "Leads" },
  { key: "demo_booking", label: "Demos" },
  { key: "event", label: "Events" },
  { key: "expense", label: "Expenses" },
  { key: "admin", label: "Admin" },
];

function NotificationsPage() {
  const router = useRouter();
  const { workspaceId } = router.query;

  // Multi-select sets — empty means "show all"
  const [activeStatuses, setActiveStatuses] = useState<Set<string>>(new Set());
  const [activeCategories, setActiveCategories] = useState<Set<string>>(new Set());

  const PAGE_SIZE =20;
  const fetcher = (url: string) => apiClient.fetch(url);
  const [notifications, setNotifications] = useState<any[]>([]);
  const [page, setPage] = useState(1);
  const [hasNext, setHasNext] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  const { data, error, mutate } = useSWR(
    workspaceId ? `/v1/${workspaceId}/notifications/?page=1&page_size=${PAGE_SIZE}` : null,
    fetcher,
  );

  useEffect(() => {
    if (!data) return;
    setNotifications(data.results || []);
    setPage(1);
    setHasNext(Boolean(data.has_next));
  }, [data]);

  const mergeNotifications = (existing: any[], incoming: any[]) => {
    const map = new Map<string, any>();
    existing.concat(incoming).forEach((notification) => {
      if (!map.has(notification.id)) {
        map.set(notification.id, notification);
      }
    });
    return Array.from(map.values());
  };

  // ── Counts per status (for chip labels) ──
  const countForStatus = (key: string) => {
    if (key === "archived") return notifications.filter((n) => n.is_archived).length;
    if (key === "unread") return notifications.filter((n) => !n.is_archived && !n.is_read).length;
    return notifications.filter((n) => !n.is_archived && n.is_read).length;
  };

  const unreadTotal = notifications.filter((n) => !n.is_archived && !n.is_read).length;

  // ── Both filters applied together (AND logic) ──
  const filtered = notifications.filter((n) => {
    const statusMatch =
      activeStatuses.size === 0 ||
      (activeStatuses.has("unread") && !n.is_archived && !n.is_read) ||
      (activeStatuses.has("read") && !n.is_archived && n.is_read) ||
      (activeStatuses.has("archived") && n.is_archived);

    const catMatch = activeCategories.size === 0 || activeCategories.has(n.category);

    return statusMatch && catMatch;
  });

  const activeFilterCount = activeStatuses.size + activeCategories.size;

  // ── Toggle helpers ──
  const toggleStatus = (key: string) => {
    setActiveStatuses((prev) => {
      const next = new Set(prev);
      next.has(key) ? next.delete(key) : next.add(key);
      return next;
    });
  };

  const toggleCategory = (key: string) => {
    setActiveCategories((prev) => {
      const next = new Set(prev);
      next.has(key) ? next.delete(key) : next.add(key);
      return next;
    });
  };

  const clearFilters = () => {
    setActiveStatuses(new Set());
    setActiveCategories(new Set());
  };

  const removeStatus = (key: string) =>
    setActiveStatuses((prev) => { const n = new Set(prev); n.delete(key); return n; });

  const removeCategory = (key: string) =>
    setActiveCategories((prev) => { const n = new Set(prev); n.delete(key); return n; });

  // ── API actions ──
  const loadMore = async () => {
    if (!workspaceId || loadingMore || !hasNext) return;
    setLoadingMore(true);

    const nextPage = page + 1;
    try {
      const moreData = await apiClient.fetch(
        `/v1/${workspaceId}/notifications/?page=${nextPage}&page_size=${PAGE_SIZE}`,
      );

      if (moreData?.results) {
        setNotifications((prev) => mergeNotifications(prev, moreData.results));
        setPage(nextPage);
        setHasNext(Boolean(moreData.has_next));
      } else {
        setHasNext(false);
      }
    } catch {
      // ignore load more failures
    } finally {
      setLoadingMore(false);
    }
  };

  const markAsRead = async (id: string) => {
    try {
      await apiClient.fetch(`/v1/${workspaceId}/notifications/${id}/read/`, {
        method: "PATCH",
      });
      setNotifications((prev) =>
        prev.map((notification) =>
          notification.id === id ? { ...notification, is_read: true } : notification,
        ),
      );
      mutate();
    } catch {}
  };

  const markAllAsRead = async () => {
    try {
      await apiClient.fetch(`/v1/${workspaceId}/notifications/mark-all-read/`, {
        method: "POST",
      });
      setNotifications((prev) => prev.map((notification) => ({ ...notification, is_read: true })));
      mutate();
    } catch {}
  };

  const archive = async (id: string) => {
    try {
      await apiClient.fetch(`/v1/${workspaceId}/notifications/${id}/archive/`, {
        method: "PATCH",
      });
      setNotifications((prev) =>
        prev.map((notification) =>
          notification.id === id
            ? { ...notification, is_archived: true, archived_at: new Date().toISOString() }
            : notification,
        ),
      );
      mutate();
    } catch {}
  };

  const handleClick = async (notification: any) => {
    if (!notification.is_read) await markAsRead(notification.id);
    const targetPath = getNotificationTargetPath(workspaceId, notification);
    if (targetPath) router.push(targetPath);
  };

  return (
    <div className="min-h-0 flex-1 bg-white overflow-y-auto">
      <div className="mx-auto flex w-full max-w-[1600px] flex-col px-4 pb-8 pt-5 sm:gap-10 sm:px-6 sm:pt-6">

        {/* ── Header: back button + mark all read ── */}
        <div className="flex items-center justify-between">
          <div>
            {/* ── Active filter pills — left-aligned, below filter button ── */}
            {activeFilterCount > 0 && (
            <div className="flex flex-wrap items-center gap-2 -mt-1">
              {Array.from(activeStatuses).map((key) => {
                const label = STATUSES.find((s) => s.key === key)?.label || key;
                  return (
                    <span
                    key={key}
                    className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2.5 py-1 text-xs font-semibold text-primary border border-primary/20"
                    >
                    {label}
                    <button
                        type="button"
                        onClick={() => removeStatus(key)}
                        className="ml-0.5 flex items-center rounded-full hover:bg-primary/20"
                        aria-label={`Remove ${label} filter`}
                    >
                        <X className="h-3 w-3" />
                    </button>
                    </span>
                  );
              })}
              {Array.from(activeCategories).map((key) => {
                const label = CATEGORIES.find((c) => c.key === key)?.label || key;
                  return (
                    <span
                    key={key}
                    className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2.5 py-1 text-xs font-semibold text-primary border border-primary/20"
                    >
                    {label}
                    <button
                        type="button"
                        onClick={() => removeCategory(key)}
                        className="ml-0.5 flex items-center rounded-full hover:bg-primary/20"
                        aria-label={`Remove ${label} filter`}
                    >
                        <X className="h-3 w-3" />
                    </button>
                    </span>
                  );
              })}

              <button
              type="button"
              onClick={clearFilters}
              className="text-xs text-gray-400 hover:text-red-500 transition-colors"
              >
              Clear all
              </button>
            </div>
            )}
          </div>

          {/* ── Filter button — right-aligned ── */}
          <div className="flex justify-end gap-2">
            {unreadTotal > 0 && (
              <Button type="button" variant="outline" size="sm" className="gap-1.5" onClick={markAllAsRead}>
                <CheckCheck className="h-3.5 w-3.5" />
                Mark all read
              </Button>
            )}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                    type="button"
                    className="flex items-center gap-2 px-3 h-9 rounded-xl border border-gray-200 text-sm font-semibold transition-all hover:bg-gray-50 shadow-sm"
                >
                  <Filter className="w-4 h-4" />
                    Filter
                    {activeFilterCount > 0 && (
                    <span className="flex items-center justify-center min-w-[18px] h-[18px] bg-primary text-primary-foreground text-[10px] rounded-full font-bold px-1">
                        {activeFilterCount}
                    </span>
                    )}
                  <ChevronDown className="w-3.5 h-3.5 opacity-50" />
                </button>
              </DropdownMenuTrigger>

              <DropdownMenuContent align="end" className="w-56 p-2" onCloseAutoFocus={(e) => e.preventDefault()}>

              {/* Status chips */}
              <DropdownMenuLabel className="text-[10px] text-gray-400 font-bold uppercase tracking-wider px-1 py-1">
                  Status
              </DropdownMenuLabel>
              <div className="flex flex-wrap gap-1.5 px-1 pb-3">
                {STATUSES.map((s) => {
                  const count = countForStatus(s.key);
                  const isOn = activeStatuses.has(s.key);
                    return (  
                      <button
                      key={s.key}
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => toggleStatus(s.key)}
                      className={cn(
                          "rounded-full border px-2.5 py-1 text-xs font-medium transition-all",
                          isOn
                          ? "bg-primary/10 text-primary border-primary/30"
                          : "bg-white text-gray-500 border-gray-200 hover:bg-gray-50",
                      )}
                      >
                      {s.label}
                      {count > 0 && (
                        <span className={cn("ml-1 text-[10px] font-bold", isOn ? "text-primary" : "text-gray-400")}>
                        {count}
                        </span>
                      )}
                      </button>
                    );
                })}
              </div>

              <DropdownMenuSeparator />

              {/* Category chips */}
              <DropdownMenuLabel className="text-[10px] text-gray-400 font-bold uppercase tracking-wider px-1 py-1">
                  Category
              </DropdownMenuLabel>
              <div className="flex flex-wrap gap-1.5 px-1 pb-2">
                {CATEGORIES.map((c) => {
                  const isOn = activeCategories.has(c.key);
                    return (
                      <button
                      key={c.key}
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => toggleCategory(c.key)}
                      className={cn(
                          "rounded-full border px-2.5 py-1 text-xs font-medium transition-all",
                          isOn
                          ? "bg-primary/10 text-primary border-primary/30"
                          : "bg-white text-gray-500 border-gray-200 hover:bg-gray-50",
                      )}
                      >
                      {c.label}
                      </button>
                    );
                })}
              </div>

              {activeFilterCount > 0 && (
                <>
                <DropdownMenuSeparator />
                  <DropdownMenuItem
                      onSelect={clearFilters}
                      className="justify-center text-red-600 font-semibold text-xs"
                  >
                      Clear all filters
                  </DropdownMenuItem>
                </>
              )}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>

        {/* ── Notification list ── */}
        <div className="rounded-xl border bg-white shadow-sm">
          {error ? (
            <div className="p-12 text-center">
              <p className="text-sm text-red-500">Failed to load notifications</p>
              <Button variant="outline" size="sm" onClick={() => mutate()} className="mt-4">
                Try again
              </Button>
            </div>
          ) : !data ? (
            <div className="flex items-center justify-center py-16">
              <InlineLoader />
            </div>
          ) : filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-3 py-16 text-center">
              <div className="flex h-16 w-16 items-center justify-center rounded-full bg-gray-100">
                <Inbox className="h-8 w-8 text-gray-400" />
              </div>
              <div>
                <p className="text-base font-medium text-gray-900">No notifications</p>
                <p className="text-sm text-gray-500">
                  {activeFilterCount > 0 ? "No results for the selected filters" : "You're all caught up!"}
                </p>
              </div>
            </div>
          ) : (
            <>
              <div className="divide-y divide-gray-100 rounded-xl">
                {filtered.map((notification, index) => (
                  <NotificationItem
                    key={notification.id}
                    notification={notification}
                    onClick={() => handleClick(notification)}
                    onArchive={() => archive(notification.id)}
                    isFirst={index === 0}
                    isLast={index === filtered.length - 1}
                    roundedTop
                    roundedbottom
                  />
                ))}
              </div>
            </>
          )}
        </div>

        <div className="flex items-center justify-center px-4 py-4">
          {hasNext ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="flex items-center text-center justify-center rounded-xl bg-primary text-primary-foreground hover:bg-primary/90 shadow-sm font-semibold h-10"
              onClick={loadMore}
              disabled={loadingMore}
            >
              {loadingMore ? "Loading more..." : "Load more notifications"}
            </Button>
          ) : (
            <div className="flex items-center justify-center w-[200px] rounded-xl bg-primary text-primary-foreground hover:bg-primary/90 shadow-md font-semibold h-10 transition-all">
              No more notifications
            </div>
          )}
        </div>

      </div>
    </div>
  );
}

NotificationsPage.getLayout = function getLayout(page: ReactElement) {
  return <MainLayout>{page}</MainLayout>;
};

export default NotificationsPage;