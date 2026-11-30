// @ts-nocheck
import { UserAvatar } from "@/components/ui/user-avatar";
import { Badge } from "@/components/ui/badge";
import { Archive } from "lucide-react";

const CATEGORY_COLORS: Record<string, string> = {
  task: "bg-blue-100 text-blue-700",
  lead: "bg-green-100 text-green-700",
  demo_booking: "bg-purple-100 text-purple-700",
  event: "bg-primary/15 text-primary",
  expense: "bg-yellow-100 text-yellow-800",
  admin: "bg-gray-100 text-gray-700",
};

const CATEGORY_LABELS: Record<string, string> = {
  task: "Task",
  lead: "Lead",
  demo_booking: "Demo",
  event: "Event",
  expense: "Expense",
  admin: "Admin",
};

/** Call to action shown on lead notifications that open a lead. */
const LEAD_ACTION_LABELS: Record<string, string> = {
  assigned_to_you: "View lead",
  follow_up_scheduled: "View lead",
  follow_up_reminder: "View follow-up",
};

function timeAgo(dateStr: string): string {
  const now = Date.now();
  const then = new Date(dateStr).getTime();
  const diff = Math.max(0, now - then);
  const seconds = Math.floor(diff / 1000);

  if (seconds < 60) return "just now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(dateStr).toLocaleDateString();
}

interface NotificationItemProps {
  notification: {
    id: string;
    category: string;
    verb: string;
    title: string;
    description: string;
    target_url: string;
    actor: { id: string; name: string; email: string } | null;
    is_read: boolean;
    is_archived?: boolean;
    group_count: number;
    created_at: string;
    updated_at?: string;
  };
  onClick: () => void;
  onArchive: () => void;
  isFirst?: boolean;
  isLast?: boolean;
  roundedTop?: boolean;
  roundedbottom?: boolean;
}

export function NotificationItem({
  notification,
  onClick,
  onArchive,
  isFirst = false,
  isLast = false,
  roundedTop = false,
  roundedbottom = false,
}: NotificationItemProps) {
  const n = notification;

  return (
    <button
      type="button"
      onClick={onClick}
      className={`group relative flex w-full items-start gap-3 px-4 py-3 text-left transition-all hover:bg-gray-50
        ${roundedTop && isFirst ? "rounded-t-xl" : ""}
        ${roundedbottom && isLast ? "rounded-b-xl" : ""}
        ${isFirst ? "hover:rounded-t-xl" : ""}
        ${isLast ? "hover:rounded-b-xl" : ""}
        ${isFirst && isLast ? "hover:rounded-xl" : ""}
        ${
          !n.is_read
            ? "border-l-2 !border-l-primary bg-primary/10 dark:bg-white/[0.04]"
            : "border-l-2 !border-l-transparent"
        }
      `}
    >
      <div className="shrink-0 pt-0.5">
        {n.actor ? (
          <UserAvatar
            name={String(n.actor.name || n.actor.email || "")}
            size="sm"
            className="h-8 w-8"
          />
        ) : (
          <div className="flex h-8 w-8 items-center justify-center rounded-full bg-gray-200 text-xs font-bold text-gray-500">
            N
          </div>
        )}
      </div>

      <div className="flex-1 min-w-0">
        <p
          className={`text-sm leading-snug ${
            !n.is_read ? "font-semibold text-gray-900" : "text-gray-700"
          }`}
        >
          {n.title}
          {n.group_count > 1 && (
            <span className="ml-1.5 inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-primary/15 px-1.5 text-[10px] font-bold text-primary">
              {n.group_count}
            </span>
          )}
        </p>
        {n.description && (
          <p className="mt-0.5 text-xs text-gray-500 line-clamp-2">
            {n.description}
          </p>
        )}
        <div className="mt-1 flex items-center gap-2">
          <Badge
            variant="secondary"
            className={`h-[18px] px-1.5 text-[10px] font-medium border-none ${
              CATEGORY_COLORS[n.category] || "bg-gray-100 text-gray-600"
            }`}
          >
            {CATEGORY_LABELS[n.category] || n.category}
          </Badge>
          <span className="text-[11px] text-gray-400">
            {timeAgo(n.updated_at || n.created_at)}
          </span>
          {n.category === "lead" && LEAD_ACTION_LABELS[n.verb] ? (
            <span className="text-[11px] font-medium text-primary group-hover:underline">
              {LEAD_ACTION_LABELS[n.verb]} →
            </span>
          ) : null}
        </div>
      </div>

      {!n.is_archived && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onArchive();
          }}
          className="shrink-0 rounded-md p-1 text-gray-400 opacity-0 transition-opacity hover:bg-gray-200 hover:text-gray-600 group-hover:opacity-100"
          title="Archive"
        >
          <Archive className="h-3.5 w-3.5" />
        </button>
      )}
    </button>
  );
}
