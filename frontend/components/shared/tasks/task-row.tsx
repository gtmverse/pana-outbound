// @ts-nocheck
import React, { useRef } from "react";
import { Button } from "@/components/ui/button";
import { MoreVertical, Trash2, Edit } from "lucide-react";
import { HiOutlineCalendarDays } from "react-icons/hi2";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { UserAvatar } from "@/components/ui/user-avatar";
import { cn } from "@/lib/utils";

interface TaskRowProps {
  task: any;
  members: any[];
  isSelected: boolean;
  showSelectionChrome?: boolean;
  hideBulkSelection?: boolean;
  onToggleSelection: (taskId: string) => void;
  onStatusChange: (task: any, newStatus: string) => void;
  onUpdateTask: (task: any, updates: any) => void;
  onEdit: (task: any) => void;
  onDelete: (taskId: string) => void;
  getPriorityColor: (priority: string) => string;
  getStatusBadge: (status: string) => string;
  formatDate: (dateString: string) => string;
  isOverdue: (dueDate: string, status: string) => boolean;
  permissions?: {
    canCreate: boolean;
    canView: boolean;
    canEdit: boolean;
    canDelete: boolean;
  };
}

function priorityDot(priority: string) {
  switch (priority?.toLowerCase()) {
    case "high":
    case "critical":
      return "bg-red-500";
    case "medium":
      return "bg-amber-500";
    case "low":
      return "bg-sky-500";
    default:
      return "bg-gray-400";
  }
}

function statusDot(status: string) {
  switch (status?.toUpperCase()) {
    case "DONE":
      return "bg-emerald-500";
    case "IN_PROGRESS":
      return "bg-blue-500";
    default:
      return "bg-gray-400";
  }
}

function formatPriorityLabel(priority: string) {
  if (!priority) return "Medium";
  return priority.charAt(0) + priority.slice(1).toLowerCase();
}

function formatStatusLabel(status: string) {
  if (!status) return "Open";
  return status
    .split("_")
    .map((w) => w.charAt(0) + w.slice(1).toLowerCase())
    .join(" ");
}

const TaskRow: React.FC<TaskRowProps> = ({
  task,
  members,
  isSelected,
  showSelectionChrome = false,
  hideBulkSelection = false,
  onToggleSelection,
  onStatusChange,
  onUpdateTask,
  onEdit,
  onDelete,
  getPriorityColor,
  getStatusBadge,
  formatDate,
  isOverdue,
  permissions,
}) => {
  const statuses = ["OPEN", "IN_PROGRESS", "DONE"];
  const priorities = ["LOW", "MEDIUM", "HIGH"];
  const dateInputRef = useRef<HTMLInputElement>(null);

  const canEdit = permissions?.canEdit;
  const canDelete = permissions?.canDelete;
  const overdue = isOverdue(task.due_date, task.status);
  const dueDateValue = task.due_date ? task.due_date.split("T")[0] : "";

  const openTask = () => {
    if (!canEdit) return;
    onEdit(task);
  };

  const openDatePicker = () => {
    if (!canEdit || !dateInputRef.current) return;
    dateInputRef.current.showPicker?.();
    dateInputRef.current.focus();
  };

  return (
    <tr
      className={cn(
        "group border-b border-[#e5e7eb] transition-colors last:border-b-0",
        hideBulkSelection && canEdit && "cursor-pointer hover:bg-gray-50/60",
        isSelected && "bg-gray-50",
      )}
      onClick={
        hideBulkSelection
          ? (e) => {
              const t = e.target as HTMLElement;
              if (t.closest("[data-task-row-interactive]")) return;
              openTask();
            }
          : undefined
      }
      onKeyDown={
        hideBulkSelection
          ? (e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                openTask();
              }
            }
          : undefined
      }
      tabIndex={hideBulkSelection && canEdit ? 0 : undefined}
    >
      {!hideBulkSelection ? (
        <td
          className="px-4 py-2.5 align-middle"
          onClick={(e) => e.stopPropagation()}
        >
          <div
            className={cn(
              "transition-opacity duration-200",
              isSelected || showSelectionChrome
                ? "opacity-100"
                : "opacity-0 group-hover:opacity-100",
            )}
          >
            <input
              type="checkbox"
              disabled={!canEdit}
              checked={isSelected}
              onChange={() => {
                if (!canEdit) return;
                onToggleSelection(task.id);
              }}
              className="h-3.5 w-3.5 cursor-pointer rounded border-gray-300 text-gray-900 focus:ring-gray-400"
            />
          </div>
        </td>
      ) : null}
      <td className="min-w-0 max-w-[22rem] px-4 py-2.5 align-middle">
        <div className="flex min-w-0 flex-col gap-0.5">
          <p
            className={cn(
              "truncate text-sm font-medium leading-snug",
              task.status === "DONE"
                ? "text-gray-400 line-through"
                : "text-gray-900",
            )}
          >
            {task.title}
          </p>
          {task.description ? (
            <p className="line-clamp-1 text-xs text-gray-500">
              {task.description}
            </p>
          ) : null}
        </div>
      </td>
      <td
        className="whitespace-nowrap px-4 py-2.5 align-middle"
        data-task-row-interactive
        onClick={(e) => e.stopPropagation()}
      >
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild disabled={!canEdit}>
            <button
              type="button"
              className={cn(
                "inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-medium transition-colors hover:bg-gray-50",
                getPriorityColor(task.priority),
              )}
              disabled={!canEdit}
            >
              <span
                className={cn(
                  "h-1.5 w-1.5 shrink-0 rounded-full",
                  priorityDot(task.priority),
                )}
              />
              {formatPriorityLabel(task.priority)}
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-36">
            {priorities.map((p) => (
              <DropdownMenuItem
                key={p}
                onClick={() => {
                  if (!canEdit) return;
                  onUpdateTask(task, { priority: p });
                }}
                className={cn(
                  "cursor-pointer text-xs",
                  task.priority === p && "bg-gray-100 font-medium",
                )}
              >
                <span
                  className={cn(
                    "mr-2 inline-block h-1.5 w-1.5 rounded-full",
                    priorityDot(p),
                  )}
                />
                {formatPriorityLabel(p)}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </td>
      <td
        className="whitespace-nowrap px-4 py-2.5 align-middle"
        data-task-row-interactive
        onClick={(e) => e.stopPropagation()}
      >
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild disabled={!canEdit}>
            <button
              type="button"
              className={cn(
                "inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-medium transition-colors hover:bg-gray-50",
                getStatusBadge(task.status),
              )}
              disabled={!canEdit}
            >
              <span
                className={cn(
                  "h-1.5 w-1.5 shrink-0 rounded-full",
                  statusDot(task.status),
                )}
              />
              {formatStatusLabel(task.status)}
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-40">
            {statuses.map((s) => (
              <DropdownMenuItem
                key={s}
                onClick={() => {
                  if (!canEdit) return;
                  onStatusChange(task, s);
                }}
                className={cn(
                  "flex cursor-pointer items-center gap-2 text-xs",
                  task.status === s && "bg-gray-100 font-medium",
                )}
              >
                <span
                  className={cn(
                    "h-1.5 w-1.5 rounded-full",
                    statusDot(s),
                  )}
                />
                {formatStatusLabel(s)}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </td>
      <td
        className="whitespace-nowrap px-4 py-2.5 align-middle"
        data-task-row-interactive
        onClick={(e) => e.stopPropagation()}
      >
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild disabled={!canEdit}>
            <button
              type="button"
              className="flex max-w-[12rem] items-center gap-2 rounded-md py-0.5 transition-colors hover:bg-gray-50"
            >
              {task.assignee_data ? (
                <>
                  <UserAvatar
                    name={
                      task.assignee_data.name || task.assignee_data.email
                    }
                    toneSeed={
                      task.assignee_data.email || task.assignee_data.name
                    }
                    src={
                      task.assignee_data.avatar_url || task.assignee_data.avatar
                    }
                    size="sm"
                    className="shrink-0"
                  />
                  <span className="truncate text-sm text-gray-700">
                    {task.assignee_data.name || task.assignee_data.email}
                  </span>
                </>
              ) : (
                <>
                  <UserAvatar
                    name="Unassigned"
                    toneSeed="unassigned"
                    size="sm"
                    className="shrink-0 opacity-70"
                  />
                  <span className="text-sm text-gray-400">Unassigned</span>
                </>
              )}
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="start"
            className="max-h-64 w-64 overflow-y-auto"
          >
            <DropdownMenuItem
              onClick={() => {
                if (!canEdit) return;
                onUpdateTask(task, { assignee: null });
              }}
              className="cursor-pointer text-xs text-gray-500"
            >
              Unassign
            </DropdownMenuItem>
            {members?.map((member) => (
              <DropdownMenuItem
                key={member.id}
                onClick={() => {
                  if (!canEdit) return;
                  onUpdateTask(task, { assignee: member.id });
                }}
                className="flex cursor-pointer items-center gap-2"
              >
                <UserAvatar
                  name={member.user_name || member.user_email}
                  toneSeed={member.user_email}
                  src={member.user_avatar_url || member.avatar_url}
                  size="xs"
                  className="shrink-0"
                />
                <div className="flex min-w-0 flex-col">
                  <span className="truncate text-xs font-medium">
                    {member.user_name || "Unknown"}
                  </span>
                  <span className="truncate text-[10px] text-gray-400">
                    {member.user_email}
                  </span>
                </div>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </td>
      <td
        className="whitespace-nowrap px-4 py-2.5 align-middle"
        data-task-row-interactive
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={openDatePicker}
          disabled={!canEdit}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-md py-0.5 text-sm transition-colors",
            canEdit && "hover:bg-gray-50",
            overdue ? "text-red-600" : "text-gray-600",
            !canEdit && "cursor-default",
          )}
        >
          <HiOutlineCalendarDays
            className={cn(
              "h-3.5 w-3.5 shrink-0",
              overdue ? "text-red-500" : "text-gray-400",
            )}
            aria-hidden
          />
          <span className="tabular-nums">
            {dueDateValue ? formatDate(task.due_date) : "—"}
          </span>
        </button>
        <input
          ref={dateInputRef}
          type="date"
          className="sr-only"
          value={dueDateValue}
          onChange={(e) => {
            if (!canEdit) return;
            onUpdateTask(task, { due_date: e.target.value });
          }}
          aria-label="Due date"
          disabled={!canEdit}
          tabIndex={-1}
        />
      </td>
      <td
        className="px-4 py-2.5 text-right align-middle"
        data-task-row-interactive
        onClick={(e) => e.stopPropagation()}
      >
        {(canDelete || canEdit) && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="sm"
                className="h-7 w-7 p-0 text-gray-400 opacity-0 transition-opacity hover:bg-gray-100 hover:text-gray-700 group-hover:opacity-100 focus:opacity-100 data-[state=open]:opacity-100"
              >
                <MoreVertical className="h-3.5 w-3.5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-40">
              {canEdit && (
                <DropdownMenuItem onClick={() => onEdit(task)} className="cursor-pointer text-sm">
                  <Edit className="mr-2 h-3.5 w-3.5 text-gray-400" /> Edit
                </DropdownMenuItem>
              )}
              {canDelete && (
                <DropdownMenuItem
                  onClick={() => onDelete(task.id)}
                  className="cursor-pointer text-sm text-red-600 focus:text-red-700"
                >
                  <Trash2 className="mr-2 h-3.5 w-3.5" /> Delete
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </td>
    </tr>
  );
};

export default TaskRow;
