// @ts-nocheck
import React from "react";
import { Button } from "@/components/ui/button";
import { Plus, MoreVertical, CheckSquare } from "lucide-react";
import {
  HiOutlineChevronDown,
  HiOutlineChevronRight,
} from "react-icons/hi2";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import TaskRow from "./task-row";
import { cn } from "@/lib/utils";

const UNGROUPED_SECTION_KEY = "__no_group__";

/** Normalize API shapes: FK as string UUID, nested group, or group_data only. */
function taskGroupId(task: any): string | null {
  const g = task?.group;
  if (g != null && g !== "") {
    if (typeof g === "object" && g.id != null) return String(g.id);
    return String(g);
  }
  if (task?.group_data?.id != null) return String(task.group_data.id);
  return null;
}

interface TaskTableProps {
  taskList: any[];
  groupList: any[];
  members: any[];
  selectedTasks: string[];
  collapsedGroups: string[];
  toggleSelectAll: () => void;
  toggleTaskSelection: (taskId: string) => void;
  toggleGroupCollapse: (groupId: string) => void;
  handleEditGroup: (group: any) => void;
  handleDeleteGroup: (groupId: string) => void;
  handleEditTask: (task: any) => void;
  handleDeleteTask: (taskId: string) => void;
  handleStatusChange: (task: any, newStatus: string) => void;
  handleUpdateTask: (task: any, updates: any) => void;
  handleAddTask: () => void;
  handleAddGroup: () => void;
  getPriorityColor: (priority: string) => string;
  getStatusBadge: (status: string) => string;
  formatDate: (dateString: string) => string;
  isOverdue: (dueDate: string, status: string) => boolean;
  hideBulkSelection?: boolean;
  permissions?: {
    canCreate: boolean;
    canView: boolean;
    canEdit: boolean;
    canDelete: boolean;
  };
}

const TaskTable: React.FC<TaskTableProps> = ({
  taskList,
  groupList,
  members,
  selectedTasks,
  collapsedGroups,
  toggleSelectAll,
  toggleTaskSelection,
  toggleGroupCollapse,
  handleEditGroup,
  handleDeleteGroup,
  handleEditTask,
  handleDeleteTask,
  handleStatusChange,
  handleUpdateTask,
  handleAddTask,
  handleAddGroup,
  getPriorityColor,
  getStatusBadge,
  formatDate,
  isOverdue,
  hideBulkSelection = false,
  permissions,
}) => {
  const ungroupedTasks = taskList.filter((t) => !t.group);
  const hasAnyTaskSelected = selectedTasks.length > 0;
  const colCount = hideBulkSelection ? 6 : 7;

  if (taskList.length === 0 && groupList.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-gray-200 dark:border-border/80 bg-white dark:bg-card px-6 py-16 text-center">
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full border border-gray-200 dark:border-border bg-gray-50 dark:bg-muted">
          <CheckSquare className="h-5 w-5 text-gray-400 dark:text-gray-500" />
        </div>
        <h3 className="mb-1 text-sm font-medium text-gray-900 dark:text-gray-100">
          No tasks yet
        </h3>
        <p className="mx-auto mb-6 max-w-sm text-sm text-gray-500 dark:text-gray-400">
          Create a task or group to start tracking work.
        </p>
        {permissions?.canCreate && (
          <div className="flex flex-wrap justify-center gap-2">
            <Button variant="outline" className="border-gray-200 dark:border-border dark:hover:bg-accent dark:text-gray-200" onClick={handleAddTask}>
              <Plus className="mr-2 h-4 w-4" /> Add task
            </Button>
            <Button variant="ghost" className="text-gray-600 dark:text-gray-300 dark:hover:bg-accent dark:hover:text-white" onClick={handleAddGroup}>
              New group
            </Button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      className={cn(
        "relative overflow-hidden rounded-lg border border-gray-200 dark:border-border bg-white dark:bg-card shadow-xs",
        !hideBulkSelection && "group/task-list",
      )}
    >
      <div className="overflow-x-auto">
        <table className="w-full min-w-[860px] border-collapse text-sm">
          <thead>
            <tr className="border-b border-gray-200 dark:border-border">
              {!hideBulkSelection ? (
                <th className="w-10 px-4 py-2.5 text-left align-middle">
                  {selectedTasks.length > 0 && taskList.length > 0 ? (
                    <input
                      type="checkbox"
                      checked={selectedTasks.length === taskList.length}
                      onChange={toggleSelectAll}
                      className="h-3.5 w-3.5 rounded border-gray-300 text-gray-900 focus:ring-gray-400"
                      aria-label="Select all tasks"
                    />
                  ) : null}
                </th>
              ) : null}
              <th className="min-w-[14rem] px-4 py-2.5 text-left text-xs font-medium text-gray-500">
                Task
              </th>
              <th className="min-w-[6rem] whitespace-nowrap px-4 py-2.5 text-left text-xs font-medium text-gray-500">
                Priority
              </th>
              <th className="min-w-[6rem] whitespace-nowrap px-4 py-2.5 text-left text-xs font-medium text-gray-500">
                Status
              </th>
              <th className="min-w-[10rem] whitespace-nowrap px-4 py-2.5 text-left text-xs font-medium text-gray-500">
                Assignee
              </th>
              <th className="min-w-[8rem] whitespace-nowrap px-4 py-2.5 text-left text-xs font-medium text-gray-500">
                Due date
              </th>
              <th className="w-10 min-w-[2.5rem] px-4 py-2.5 text-right">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {groupList.map((group: any) => {
              const gid = String(group.id);
              const groupTasks = taskList.filter((t) => taskGroupId(t) === gid);
              const isCollapsed = collapsedGroups.includes(group.id);
              return (
                <React.Fragment key={group.id}>
                  <tr className="group border-b border-[#e5e7eb] bg-gray-50/40">
                    <td colSpan={colCount} className="px-4 py-2">
                      <div className="flex w-full items-center justify-between gap-2">
                        <button
                          type="button"
                          className="flex min-w-0 items-center gap-1.5 text-left"
                          onClick={() => toggleGroupCollapse(group.id)}
                        >
                          {isCollapsed ? (
                            <HiOutlineChevronRight className="h-3.5 w-3.5 shrink-0 text-gray-400" />
                          ) : (
                            <HiOutlineChevronDown className="h-3.5 w-3.5 shrink-0 text-gray-400" />
                          )}
                          <span className="truncate text-sm font-medium text-gray-800">
                            {group.title}
                          </span>
                          <span className="shrink-0 rounded-full bg-gray-200/70 px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-gray-600">
                            {groupTasks.length}
                          </span>
                        </button>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-7 w-7 shrink-0 p-0 text-gray-400 opacity-0 transition-opacity hover:text-gray-700 group-hover:opacity-100 focus:opacity-100 data-[state=open]:opacity-100"
                            >
                              <MoreVertical className="h-3.5 w-3.5" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem onClick={() => handleEditGroup(group)}>
                              Edit group
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              onClick={() => handleDeleteGroup(group.id)}
                              className="text-red-600"
                            >
                              Delete group
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                    </td>
                  </tr>
                  {!isCollapsed &&
                    groupTasks.map((task) => (
                      <TaskRow
                        key={task.id}
                        task={task}
                        members={members}
                        isSelected={selectedTasks.includes(task.id)}
                        showSelectionChrome={hasAnyTaskSelected}
                        hideBulkSelection={hideBulkSelection}
                        onToggleSelection={toggleTaskSelection}
                        onStatusChange={handleStatusChange}
                        onUpdateTask={handleUpdateTask}
                        onEdit={handleEditTask}
                        onDelete={handleDeleteTask}
                        getPriorityColor={getPriorityColor}
                        getStatusBadge={getStatusBadge}
                        formatDate={formatDate}
                        isOverdue={isOverdue}
                        permissions={permissions}
                      />
                    ))}
                </React.Fragment>
              );
            })}
            {(ungroupedTasks.length > 0 || groupList.length > 0) && (
              <React.Fragment key={UNGROUPED_SECTION_KEY}>
                <tr className="border-b border-[#e5e7eb] bg-gray-50/40">
                  <td colSpan={colCount} className="px-4 py-2">
                    <button
                      type="button"
                      className="flex items-center gap-1.5 text-left"
                      onClick={() => toggleGroupCollapse(UNGROUPED_SECTION_KEY)}
                    >
                      {collapsedGroups.includes(UNGROUPED_SECTION_KEY) ? (
                        <HiOutlineChevronRight className="h-3.5 w-3.5 text-gray-400" />
                      ) : (
                        <HiOutlineChevronDown className="h-3.5 w-3.5 text-gray-400" />
                      )}
                      <span className="text-sm font-medium text-gray-800">
                        No group
                      </span>
                      <span className="rounded-full bg-gray-200/70 px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-gray-600">
                        {ungroupedTasks.length}
                      </span>
                    </button>
                  </td>
                </tr>
                {!collapsedGroups.includes(UNGROUPED_SECTION_KEY) &&
                  ungroupedTasks.map((task) => (
                    <TaskRow
                      key={task.id}
                      task={task}
                      members={members}
                      isSelected={selectedTasks.includes(task.id)}
                      showSelectionChrome={hasAnyTaskSelected}
                      hideBulkSelection={hideBulkSelection}
                      onToggleSelection={toggleTaskSelection}
                      onStatusChange={handleStatusChange}
                      onUpdateTask={handleUpdateTask}
                      onEdit={handleEditTask}
                      onDelete={handleDeleteTask}
                      getPriorityColor={getPriorityColor}
                      getStatusBadge={getStatusBadge}
                      formatDate={formatDate}
                      isOverdue={isOverdue}
                      permissions={permissions}
                    />
                  ))}
              </React.Fragment>
            )}
          </tbody>
        </table>
      </div>

      {!hideBulkSelection ? (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 flex justify-center bg-gradient-to-t from-white via-white/95 to-transparent pb-3 pt-10">
          <button
            type="button"
            onClick={handleAddTask}
            className="pointer-events-none flex translate-y-1 items-center gap-1.5 rounded-md border border-gray-200 bg-white px-3 py-1.5 text-xs font-medium text-gray-700 opacity-0 shadow-sm transition-all duration-200 hover:bg-gray-50 group-hover/task-list:pointer-events-auto group-hover/task-list:translate-y-0 group-hover/task-list:opacity-100"
          >
            <Plus className="h-3.5 w-3.5" />
            Add task
          </button>
        </div>
      ) : (
        permissions?.canCreate && (
          <div className="border-t border-[#e5e7eb] px-4 py-2">
            <button
              type="button"
              onClick={handleAddTask}
              className="flex items-center gap-1.5 text-xs font-medium text-gray-500 transition-colors hover:text-gray-900"
            >
              <Plus className="h-3.5 w-3.5" />
              Add task
            </button>
          </div>
        )
      )}
    </div>
  );
};

export default TaskTable;
