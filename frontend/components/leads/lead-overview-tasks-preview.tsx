import { useEffect, useRef, useState } from "react";
import { isToday, isTomorrow, format } from "date-fns";
import useSWR from "swr";
import { SectionLoader } from "@/components/ui/loader";
import { UserAvatar } from "@/components/ui/user-avatar";
import apiClient from "@/lib/apiClient";
import { OverviewSection } from "@/components/leads/lead-overview-section";
import { cn } from "@/lib/utils";

interface TaskAssignee {
  name?: string;
  email?: string;
  avatar?: string;
  avatar_url?: string;
}

interface Task {
  id: string;
  title: string;
  status?: string;
  due_date?: string;
  assignee?: string | TaskAssignee;
  assignee_data?: TaskAssignee;
}

function resolveAssignee(task: Task): TaskAssignee | null {
  if (task.assignee_data && typeof task.assignee_data === "object") {
    return task.assignee_data;
  }
  if (task.assignee && typeof task.assignee === "object") {
    return task.assignee;
  }
  return null;
}

function isOverdue(dueDate: string | undefined, status: string | undefined) {
  if (!dueDate || status === "DONE") return false;
  return new Date(dueDate) < new Date();
}

function formatDueBadge(dueDate: string | undefined): string {
  if (!dueDate) return "No due date";
  const date = new Date(dueDate);
  if (Number.isNaN(date.getTime())) return "No due date";
  if (isToday(date)) return "Today";
  if (isTomorrow(date)) return "Tomorrow";
  return format(date, "MMM d");
}

interface LeadOverviewTasksPreviewProps {
  leadId: string;
  workspaceId: string;
  onViewAll?: () => void;
  onAdd?: () => void;
}

export default function LeadOverviewTasksPreview({
  leadId,
  workspaceId,
  onViewAll,
  onAdd,
}: LeadOverviewTasksPreviewProps) {
  const { data, isLoading } = useSWR(
    workspaceId && leadId ? `lead-tasks-preview-${workspaceId}-${leadId}` : null,
    () => apiClient.get(`/v1/${workspaceId}/leads/${leadId}/tasks/`),
  );

  const taskList: Task[] = Array.isArray(data)
    ? data
    : data?.results || [];

  const openTasks = taskList
    .filter((t) => t.status !== "DONE")
    .sort((a, b) => {
      if (!a.due_date && !b.due_date) return 0;
      if (!a.due_date) return 1;
      if (!b.due_date) return -1;
      return new Date(a.due_date).getTime() - new Date(b.due_date).getTime();
    });

  const previewTasks = openTasks.slice(0, 3);

  return (
    <OverviewSection
      title="Tasks"
      count={openTasks.length}
      onViewAll={onViewAll}
      onAdd={onAdd}
    >
      {isLoading ? (
        <SectionLoader />
      ) : openTasks.length === 0 ? (
        <p className="text-sm text-gray-500">No open tasks.</p>
      ) : (
        <ul className="space-y-3">
          {previewTasks.map((task) => {
            const assignee = resolveAssignee(task);
            const assigneeName =
              assignee?.name || assignee?.email || null;
            const overdue = isOverdue(task.due_date, task.status);

            return (
              <li
                key={task.id}
                className="flex items-center justify-between gap-3"
              >
                <div className="flex min-w-0 flex-1 items-center gap-2">
                  <UserAvatar
                    name={assigneeName || "Unassigned"}
                    toneSeed={assignee?.email || assigneeName || "unassigned"}
                    src={assignee?.avatar || assignee?.avatar_url}
                    size="sm"
                    className="h-6 w-6 shrink-0"
                  />
                  <span className="truncate text-sm text-gray-900">
                    {task.title}
                  </span>
                </div>
                <span
                  className={cn(
                    "shrink-0 rounded px-2 py-0.5 text-xs font-medium",
                    overdue
                      ? "bg-red-50 text-red-700"
                      : "bg-gray-100 text-gray-600",
                  )}
                >
                  {formatDueBadge(task.due_date)}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </OverviewSection>
  );
}
