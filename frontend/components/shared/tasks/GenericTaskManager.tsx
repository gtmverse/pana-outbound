// @ts-nocheck
import { useState, useCallback, useEffect, useRef, useDeferredValue, useMemo } from "react";
import React from "react";
import { SectionLoader } from "@/components/ui/loader";
import { Button } from "@/components/ui/button";
import {
  Plus,
  Trash2,
  X,
  CheckCircle2,
  Flag,
  FolderIcon,
  User,
  MoreHorizontal,
  Search,
  Filter,
  AlertCircle,
  Calendar,
  ChevronDown,
  ChevronsUpDown,
  Loader2,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
  DropdownMenuLabel,
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuSubContent,
} from "@/components/ui/dropdown-menu";
import { Badge } from "@/components/ui/badge";
import genericTaskService from "@/lib/genericTaskService";
import genericTaskGroupService from "@/lib/genericTaskGroupService";
import workspacesService from "@/lib/workspacesService";
import GenericTaskForm from "./GenericTaskForm";
import GenericTaskGroupForm from "./GenericTaskGroupForm";
import useSWR from "swr";
import { toast } from "react-hot-toast";
import type { TaskModuleConfig } from "@/hooks/useTaskModule";
import { cn } from "@/lib/utils";
import { SortDropdown } from "@/components/ui/sort-dropdown";
import {
  DEFAULT_TASKS_ORDERING,
  TASKS_SORT_OPTIONS,
} from "@/lib/tasks-sort-options";

// Import sub-components (these are already module-agnostic)
import TaskStats from "@/components/shared/tasks/task-stats";
import TaskTable from "@/components/shared/tasks/task-table";

interface GenericTaskManagerProps {
  moduleConfig: TaskModuleConfig;
  permissions?: {
    canCreate: boolean;
    canView: boolean;
    canEdit: boolean;
    canDelete: boolean;
  }
}

/**
 * Generic Task Manager Component
 *
 * A complete task management UI that works with any module type (events, leads, etc.)
 * Handles task groups, tasks, filtering, sorting, and bulk operations
 *
 * @example
 * // For events
 * const eventConfig = useTaskModule('event', eventId, workspaceId);
 * <GenericTaskManager moduleConfig={eventConfig} />
 *
 * @example
 * // For leads
 * const leadConfig = useTaskModule('lead', leadId, workspaceId);
 * <GenericTaskManager moduleConfig={leadConfig} />
 */
export default function GenericTaskManager({
  moduleConfig,
  permissions,
}: GenericTaskManagerProps) {
  // --- UI STATE ---
  const [searchInput, setSearchInput] = useState(""); // For actual input value
  const [debouncedSearch, setDebouncedSearch] = useState("");
  // const [searchQuery, setSearchQuery] = useState("");
  const [selectedTasks, setSelectedTasks] = useState<string[]>([]);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<any>(null);
  const [isGroupFormOpen, setIsGroupFormOpen] = useState(false);
  const [editingGroup, setEditingGroup] = useState<any>(null);
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const [collapsedGroups, setCollapsedGroups] = useState<string[]>([]);
  const [activeFilters, setActiveFilters] = useState<any[]>([]);
  const [ordering, setOrdering] = useState(DEFAULT_TASKS_ORDERING);
  const [isSearching, setIsSearching] = useState(false);
  const debounceTimerRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    // Clear the previous timer
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }

    // Show searching indicator
    setIsSearching(true);

    // Set a new timer
    debounceTimerRef.current = setTimeout(() => {
      setDebouncedSearch(searchInput);
      setIsSearching(false);
    }, 500); // 500ms debounce delay for smoother experience

    // Cleanup on unmount or when searchInput changes
    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
        setIsSearching(false);
      }
    };
  }, [searchInput]);

  // --- DATA FETCHING (SWR) ---

  // Fetch Workspace Members for filter dropdown
  const { data: members } = useSWR(
    moduleConfig.workspaceId
      ? `workspace-members-${moduleConfig.workspaceId}`
      : null,
    () => workspacesService.getMembers(moduleConfig.workspaceId)
  );

  // Fetch Task Groups
  const { data: groups, mutate: mutateGroups } = useSWR(
    moduleConfig.cacheKeys.taskGroups,
    () => genericTaskGroupService.getGroups(moduleConfig.endpoints.taskGroups)
  );

  // Helper to construct filter parameters for the API
  const getFilterParams = useCallback(() => {
    const params = { search: debouncedSearch };
    activeFilters.forEach((f) => {
      let key = f.field;
      if (f.operator === "is_not") {
        key = `${f.field}_not`;
      }
      if (f.field === "due_date") {
        params[f.operator === "is" ? "due_date__lte" : "due_date__gte"] =
          f.value;
      } else {
        params[key] = f.value;
      }
    });

    if (ordering) {
      params["ordering"] = ordering;
    }

    return params;
  }, [debouncedSearch , activeFilters, ordering]);

  // Fetch Tasks with filters applied
  const {
    data: tasks,
    mutate,
    isLoading,
     isValidating,
  } = useSWR(
    [moduleConfig.cacheKeys.tasks, debouncedSearch, activeFilters, ordering],
    () =>
      genericTaskService.getTasks(
        moduleConfig.endpoints.tasks,
        getFilterParams()
      ),
      {
      // Don't show loading state on re-validation
      revalidateOnFocus: false,
      // Keep previous data while fetching new data
      keepPreviousData: true,
    }
  );

  const showLoader = isLoading && !tasks;

  // Normalize data lists (handle pagination or direct array returns)
  const taskList = Array.isArray(tasks?.results)
    ? tasks.results
    : Array.isArray(tasks)
      ? tasks
      : [];
  const groupList = Array.isArray(groups?.results)
    ? groups.results
    : Array.isArray(groups)
      ? groups
      : [];

  // --- TASK SELECTION HANDLERS ---
  const toggleTaskSelection = (taskId: string) => {
    setSelectedTasks((prev) =>
      prev.includes(taskId)
        ? prev.filter((id) => id !== taskId)
        : [...prev, taskId]
    );
  };

  const toggleSelectAll = () => {
    if (selectedTasks.length === taskList.length) {
      setSelectedTasks([]);
    } else {
      setSelectedTasks(taskList.map((task) => task.id));
    }
  };

  // --- GROUP ACTIONS ---
  const handleAddGroup = () => {
    setEditingGroup(null);
    setIsGroupFormOpen(true);
  };

  const handleEditGroup = (group: any) => {
    setEditingGroup(group);
    setIsGroupFormOpen(true);
  };

  const handleDeleteGroup = async (groupId: string) => {
    if (
      !confirm(
        "Are you sure? All tasks in this group will be moved to 'No Group'."
      )
    )
      return;
    try {
      await genericTaskGroupService.deleteGroup(
        moduleConfig.endpoints.taskGroupDetail(groupId)
      );
      toast.success("Group deleted");
      mutateGroups();
      mutate();
    } catch (error) {
      toast.error("Failed to delete group");
    }
  };

  const toggleGroupCollapse = (groupId: string) => {
    setCollapsedGroups((prev) =>
      prev.includes(groupId)
        ? prev.filter((id) => id !== groupId)
        : [...prev, groupId]
    );
  };

  // --- TASK ACTIONS ---
  const handleAddTask = () => {
    setSelectedGroupId(null);
    setEditingTask(null);
    setIsFormOpen(true);
  };

  const handleEditTask = (task: any) => {
    setEditingTask(task);
    setIsFormOpen(true);
  };

  const handleDeleteTask = async (taskId: string) => {
    if (!confirm("Are you sure you want to delete this task?")) return;
    try {
      await genericTaskService.deleteTask(
        moduleConfig.endpoints.taskDetail(taskId)
      );
      toast.success("Task deleted");
      mutate();
    } catch (error) {
      toast.error("Failed to delete task");
    }
  };

  const handleUpdateTask = async (task: any, updates: any) => {
    try {
      const body = {
        ...updates,
        module_type: moduleConfig.moduleType,
        module_id: moduleConfig.moduleId,
      };
      if ("due_date" in updates) {
        if (updates.due_date === "" || updates.due_date == null) {
          body.due_date = null;
        } else if (
          typeof updates.due_date === "string" &&
          updates.due_date.length === 10
        ) {
          body.due_date = new Date(
            `${updates.due_date}T12:00:00`,
          ).toISOString();
        }
      }
      await genericTaskService.updateTask(
        moduleConfig.endpoints.taskDetail(task.id),
        body
      );
      mutate();
    } catch (error) {
      toast.error("Failed to update task");
    }
  };

  const handleStatusChange = async (task: any, newStatus: string) => {
    handleUpdateTask(task, { status: newStatus });
  };

  // --- BULK ACTIONS ---
  const handleBulkDelete = async () => {
    if (
      !confirm(`Are you sure you want to delete ${selectedTasks.length} tasks?`)
    )
      return;
    try {
      await genericTaskService.bulkDelete(
        moduleConfig.endpoints.bulkDelete,
        selectedTasks
      );
      toast.success("Tasks deleted");
      setSelectedTasks([]);
      mutate();
    } catch (error) {
      toast.error("Failed to delete tasks");
    }
  };

  const handleBulkStatusChange = async (newStatus: string) => {
    try {
      await genericTaskService.bulkUpdate(
        moduleConfig.endpoints.bulkUpdate,
        selectedTasks,
        { status: newStatus }
      );
      toast.success(`Updated ${selectedTasks.length} tasks to ${newStatus}`);
      setSelectedTasks([]);
      mutate();
    } catch (error) {
      toast.error("Failed to update tasks");
    }
  };

  const handleBulkPriorityChange = async (newPriority: string) => {
    try {
      await genericTaskService.bulkUpdate(
        moduleConfig.endpoints.bulkUpdate,
        selectedTasks,
        { priority: newPriority }
      );
      toast.success(`Priority updated for ${selectedTasks.length} tasks`);
      setSelectedTasks([]);
      mutate();
    } catch (error) {
      toast.error("Failed to update tasks");
    }
  };

  const handleBulkGroupChange = async (newGroupId: string) => {
    try {
      await genericTaskService.bulkUpdate(
        moduleConfig.endpoints.bulkUpdate,
        selectedTasks,
        { group: newGroupId }
      );
      toast.success("Tasks moved to new group");
      setSelectedTasks([]);
      mutate();
    } catch (error) {
      toast.error("Failed to move tasks");
    }
  };

  const handleBulkAssigneeChange = async (userId: string | null) => {
    try {
      await genericTaskService.bulkUpdate(
        moduleConfig.endpoints.bulkUpdate,
        selectedTasks,
        { assignee: userId }
      );
      toast.success("Tasks reassigned");
      setSelectedTasks([]);
      mutate();
    } catch (error) {
      toast.error("Failed to reassign tasks");
    }
  };

  // --- FILTER HANDLERS ---
  const addFilter = (
    field: string,
    operator: string,
    value: any,
    valueLabel?: string
  ) => {
    setActiveFilters((prev) => {
      const filtered = prev.filter((f) => f.field !== field);
      return [...filtered, { field, operator, value, valueLabel }];
    });
  };

  const removeFilter = (index: number) => {
    setActiveFilters((prev) => prev.filter((_, i) => i !== index));
  };

  // --- HELPER FORMATTING FUNCTIONS ---
  const getPriorityColor = (_priority: string) =>
    "border-gray-200 bg-white text-gray-700";

  const getStatusBadge = (_status: string) =>
    "border-gray-200 bg-white text-gray-700";

  const formatDate = (dateString: string) => {
    if (!dateString) return "No due date";
    const date = new Date(dateString);
    return date.toLocaleDateString("en-US", {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  };

  const isOverdue = (dueDate: string, status: string) => {
    if (!dueDate || status === "DONE") return false;
    return new Date(dueDate) < new Date();
  };

  // --- STATS CALCULATION ---
  const totalTasks = taskList.length;
  const completedTasks = taskList.filter((t) => t.status === "DONE").length;
  const inProgressTasks = taskList.filter(
    (t) => t.status === "IN_PROGRESS"
  ).length;
  const pendingTasks = taskList.filter((t) => t.status === "OPEN").length;
  const overdueTasks = taskList.filter((t) =>
    isOverdue(t.due_date, t.status)
  ).length;

  // --- LOADING STATE ---
  if (showLoader) {
    return <SectionLoader />;
  }

  // --- MAIN RENDER ---
  return (
    <div className="relative flex min-h-0 flex-1 flex-col space-y-3 mx-auto max-w-5xl w-full">
      <div className="flex items-center justify-between gap-4">
        <h2 className="text-base font-semibold text-gray-900">All tasks</h2>
        {permissions?.canCreate && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button className="h-9 bg-primary text-primary-foreground hover:bg-primary/90">
                <Plus className="mr-2 h-4 w-4" /> New
                <ChevronDown className="ml-2 h-4 w-4 opacity-70" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-44">
              <DropdownMenuItem
                className="cursor-pointer"
                onSelect={(e) => {
                  e.preventDefault();
                  handleAddTask();
                }}
              >
                <Plus className="mr-2 h-4 w-4 text-gray-400" />
                Add task
              </DropdownMenuItem>
              <DropdownMenuItem
                className="cursor-pointer"
                onSelect={(e) => {
                  e.preventDefault();
                  handleAddGroup();
                }}
              >
                <FolderIcon className="mr-2 h-4 w-4 text-gray-400" />
                New group
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>

      <div className="space-y-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative w-full min-w-0 sm:max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
            <input
              type="text"
              placeholder="Search title..."
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              className="h-9 w-full rounded-lg border border-gray-200 bg-white py-2 pl-10 pr-4 text-sm transition-colors placeholder:text-gray-400 focus:border-gray-300 focus:outline-none focus:ring-2 focus:ring-gray-100"
            />
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-1">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  className="h-9 gap-2 rounded-lg px-3 font-medium text-gray-600 hover:bg-gray-100/80 hover:text-gray-900"
                >
                  <Filter className="h-4 w-4" />
                  Filter
                  {activeFilters.length > 0 ? (
                    <span className="ml-1 flex min-h-[1.125rem] min-w-[1.125rem] items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold text-primary-foreground">
                      {activeFilters.length}
                    </span>
                  ) : null}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="end"
                className="w-56 shadow-xl border-gray-100"
              >
                <DropdownMenuLabel className="text-xs font-bold text-gray-400 uppercase tracking-widest px-3 py-2">
                  Filter by
                </DropdownMenuLabel>
                <DropdownMenuSeparator />

                {/* Status Submenu */}
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger className="cursor-pointer">
                    <CheckCircle2 className="w-4 h-4 mr-2 text-gray-400" />
                    Status
                  </DropdownMenuSubTrigger>
                  <DropdownMenuSubContent className="w-48">
                    <DropdownMenuSub>
                      <DropdownMenuSubTrigger className="cursor-pointer">
                        is
                      </DropdownMenuSubTrigger>
                      <DropdownMenuSubContent>
                        {["OPEN", "IN_PROGRESS", "DONE"].map((val) => (
                          <DropdownMenuItem
                            key={val}
                            onClick={() => addFilter("status", "is", val)}
                            className="cursor-pointer uppercase text-xs font-bold"
                          >
                            {val.replace("_", " ")}
                          </DropdownMenuItem>
                        ))}
                      </DropdownMenuSubContent>
                    </DropdownMenuSub>
                    <DropdownMenuSub>
                      <DropdownMenuSubTrigger className="cursor-pointer">
                        is not
                      </DropdownMenuSubTrigger>
                      <DropdownMenuSubContent>
                        {["OPEN", "IN_PROGRESS", "DONE"].map((val) => (
                          <DropdownMenuItem
                            key={val}
                            onClick={() => addFilter("status", "is_not", val)}
                            className="cursor-pointer uppercase text-xs font-bold"
                          >
                            {val.replace("_", " ")}
                          </DropdownMenuItem>
                        ))}
                      </DropdownMenuSubContent>
                    </DropdownMenuSub>
                  </DropdownMenuSubContent>
                </DropdownMenuSub>

                {/* Priority Submenu */}
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger className="cursor-pointer">
                    <AlertCircle className="w-4 h-4 mr-2 text-gray-400" />
                    Priority
                  </DropdownMenuSubTrigger>
                  <DropdownMenuSubContent className="w-48">
                    <DropdownMenuSub>
                      <DropdownMenuSubTrigger className="cursor-pointer">
                        is
                      </DropdownMenuSubTrigger>
                      <DropdownMenuSubContent>
                        {["LOW", "MEDIUM", "HIGH", "CRITICAL"].map((val) => (
                          <DropdownMenuItem
                            key={val}
                            onClick={() => addFilter("priority", "is", val)}
                            className="cursor-pointer uppercase text-xs font-bold"
                          >
                            {val}
                          </DropdownMenuItem>
                        ))}
                      </DropdownMenuSubContent>
                    </DropdownMenuSub>
                    <DropdownMenuSub>
                      <DropdownMenuSubTrigger className="cursor-pointer">
                        is not
                      </DropdownMenuSubTrigger>
                      <DropdownMenuSubContent>
                        {["LOW", "MEDIUM", "HIGH", "CRITICAL"].map((val) => (
                          <DropdownMenuItem
                            key={val}
                            onClick={() => addFilter("priority", "is_not", val)}
                            className="cursor-pointer uppercase text-xs font-bold"
                          >
                            {val}
                          </DropdownMenuItem>
                        ))}
                      </DropdownMenuSubContent>
                    </DropdownMenuSub>
                  </DropdownMenuSubContent>
                </DropdownMenuSub>

                {/* Assignee Submenu */}
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger className="cursor-pointer">
                    <User className="w-4 h-4 mr-2 text-gray-400" />
                    Assignee
                  </DropdownMenuSubTrigger>
                  <DropdownMenuSubContent className="w-56 max-h-80 overflow-y-auto">
                    <DropdownMenuSub>
                      <DropdownMenuSubTrigger className="cursor-pointer">
                        is
                      </DropdownMenuSubTrigger>
                      <DropdownMenuSubContent className="w-56">
                        {members?.map((m: any) => (
                          <DropdownMenuItem
                            key={m.user}
                            onClick={() =>
                              addFilter(
                                "assignee",
                                "is",
                                m.user,
                                m.user_name || m.user_email
                              )
                            }
                            className="cursor-pointer"
                          >
                            {m.user_name || m.user_email}
                          </DropdownMenuItem>
                        ))}
                      </DropdownMenuSubContent>
                    </DropdownMenuSub>
                    <DropdownMenuSub>
                      <DropdownMenuSubTrigger className="cursor-pointer">
                        is not
                      </DropdownMenuSubTrigger>
                      <DropdownMenuSubContent className="w-56">
                        {members?.map((m: any) => (
                          <DropdownMenuItem
                            key={m.user}
                            onClick={() =>
                              addFilter(
                                "assignee",
                                "is_not",
                                m.user,
                                m.user_name || m.user_email
                              )
                            }
                            className="cursor-pointer"
                          >
                            {m.user_name || m.user_email}
                          </DropdownMenuItem>
                        ))}
                      </DropdownMenuSubContent>
                    </DropdownMenuSub>
                  </DropdownMenuSubContent>
                </DropdownMenuSub>

                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onClick={() => {
                    setActiveFilters([]);
                    setSearchQuery("");
                    setDebouncedSearch("");
                  }}
                  className="text-red-600 font-bold uppercase text-[10px] tracking-widest cursor-pointer px-3 py-2"
                >
                  Clear all
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>

            <SortDropdown
              variant="ghost"
              menuClassName="w-56"
              ordering={ordering}
              options={TASKS_SORT_OPTIONS}
              onOrderingChange={setOrdering}
            />
          </div>
        </div>
      </div>

      {/* Filter Chips rendering row */}
      {activeFilters.length > 0 && (
        <div className="flex flex-wrap gap-2 items-center bg-gray-50/50 p-2 rounded-lg border border-gray-100">
          <span className="text-[10px] font-bold text-gray-400 uppercase tracking-widest mr-1 ml-1">
            Active filters:
          </span>
          {activeFilters.map((filter, index) => (
            <Badge
              key={`${filter.field}-${index}`}
              variant="secondary"
              className="bg-primary/10 text-primary border-primary/20 hover:bg-primary/20 pr-1 gap-1 flex items-center py-1 px-3 rounded-lg border shadow-sm"
            >
              <span className="font-bold opacity-70 uppercase text-[10px]">
                {filter.field}
              </span>
              <span className="text-[10px] font-medium opacity-50">
                {filter.operator.replace("_", " ")}
              </span>
              <span className="font-bold text-xs capitalize">
                {filter.valueLabel || filter.value.replace("_", " ")}
              </span>
              <button
                onClick={() => removeFilter(index)}
                className="p-0.5 rounded-full hover:bg-primary/10 transition-colors"
                title="Remove filter"
              >
                <X className="w-3 h-3" />
              </button>
            </Badge>
          ))}
          <button
            onClick={() => setActiveFilters([])}
            className="text-[10px] font-bold text-gray-400 hover:text-gray-600 underline decoration-gray-300 underline-offset-4 ml-1"
          >
            Clear all
          </button>
        </div>
      )}

      {/* Statistics Dashboard */}
      <TaskStats
        totalTasks={totalTasks}
        inProgressTasks={inProgressTasks}
        completedTasks={completedTasks}
        overdueTasks={overdueTasks}
        pendingTasks={pendingTasks}
      />

      {/* Integrated Tasks Table */}
      <TaskTable
        taskList={taskList}
        groupList={groupList}
        members={members}
        selectedTasks={selectedTasks}
        collapsedGroups={collapsedGroups}
        toggleSelectAll={toggleSelectAll}
        toggleTaskSelection={toggleTaskSelection}
        toggleGroupCollapse={toggleGroupCollapse}
        handleEditGroup={handleEditGroup}
        handleDeleteGroup={handleDeleteGroup}
        handleEditTask={handleEditTask}
        handleDeleteTask={handleDeleteTask}
        handleStatusChange={handleStatusChange}
        handleUpdateTask={handleUpdateTask}
        handleAddTask={handleAddTask}
        handleAddGroup={handleAddGroup}
        getPriorityColor={getPriorityColor}
        getStatusBadge={getStatusBadge}
        formatDate={formatDate}
        isOverdue={isOverdue}
        hideBulkSelection={moduleConfig.hideBulkSelection}
        permissions={permissions}
      />

      {/* Task Creation/Editing Sheet */}
      <GenericTaskForm
        isOpen={isFormOpen}
        onClose={() => setIsFormOpen(false)}
        moduleConfig={moduleConfig}
        task={editingTask}
        selectedGroupId={selectedGroupId}
        onSuccess={() => {
          mutate();
          mutateGroups();
        }}
      />

      {/* Group Creation/Editing Sheet */}
      <GenericTaskGroupForm
        isOpen={isGroupFormOpen}
        onClose={() => setIsGroupFormOpen(false)}
        moduleConfig={moduleConfig}
        group={editingGroup}
        onSuccess={() => mutateGroups()}
      />

      {/* Floating Bulk Action Bar */}
      {selectedTasks.length > 0 && !moduleConfig.hideBulkSelection && (
        <div className="absolute bottom-6 left-1/2 -translate-x-1/2 z-50 animate-in fade-in slide-in-from-bottom-4 duration-300">
          <div className="bg-white text-gray-800 rounded-2xl shadow-lg px-12 py-2 flex items-center justify-center gap-8 border border-gray-200 backdrop-blur-sm min-w-[800px]">
            <div className="flex items-center gap-3 pr-5 border-r border-gray-200">
              <div className="bg-primary text-primary-foreground w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold">
                {selectedTasks.length}
              </div>
              <span className="text-sm font-semibold whitespace-nowrap">
                Tasks Selected
              </span>
              <button
                onClick={() => setSelectedTasks([])}
                className="p-1.5 hover:bg-gray-100 rounded-full transition-colors ml-1"
                title="Clear selection"
              >
                <X className="w-4 h-4 text-gray-600" />
              </button>
            </div>

            <div className="flex items-center gap-3 w-full">
              {/* Status Change */}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button className="flex items-center justify-center gap-2 px-3 py-2 hover:bg-gray-100 rounded-lg transition-colors text-sm font-medium">
                    <CheckCircle2 className="w-4 h-4 text-green-500" />
                    Status
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-40">
                  {["OPEN", "IN_PROGRESS", "DONE"].map((s) => (
                    <DropdownMenuItem
                      key={s}
                      onClick={() => handleBulkStatusChange(s)}
                      className="cursor-pointer"
                    >
                      {s.replace("_", " ")}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>

              {/* Priority Change */}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button className="flex items-center justify-center gap-2 px-3 py-2 hover:bg-gray-100 rounded-lg transition-colors text-sm font-medium">
                    <Flag className="w-4 h-4 text-amber-500" />
                    Priority
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-40">
                  {["LOW", "MEDIUM", "HIGH", "CRITICAL"].map((p) => (
                    <DropdownMenuItem
                      key={p}
                      onClick={() => handleBulkPriorityChange(p)}
                      className="cursor-pointer"
                    >
                      {p}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>

              {/* Group Change */}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button className="flex items-center justify-center gap-2 px-3 py-2 hover:bg-gray-100 rounded-lg transition-colors text-sm font-medium">
                    <FolderIcon className="w-4 h-4 text-blue-500" />
                    Move to
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="end"
                  className="w-56 max-h-60 overflow-y-auto"
                >
                  <DropdownMenuLabel className="text-[10px] uppercase tracking-wider text-gray-500">
                    Select Group
                  </DropdownMenuLabel>
                  {groupList.map((g) => (
                    <DropdownMenuItem
                      key={g.id}
                      onClick={() => handleBulkGroupChange(g.id)}
                      className="cursor-pointer"
                    >
                      {g.title}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>

              {/* Assignee Change */}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button className="flex items-center justify-center gap-2 px-3 py-2 hover:bg-gray-100 rounded-lg transition-colors text-sm font-medium">
                    <User className="w-4 h-4 text-purple-500" />
                    Assign
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="end"
                  className="w-56 max-h-60 overflow-y-auto"
                >
                  <DropdownMenuLabel className="text-[10px] uppercase tracking-wider text-gray-500">
                    Assign to
                  </DropdownMenuLabel>
                  <DropdownMenuItem
                    onClick={() => handleBulkAssigneeChange(null)}
                    className="cursor-pointer"
                  >
                    Unassigned
                  </DropdownMenuItem>
                  {members?.map((m: any) => (
                    <DropdownMenuItem
                      key={m.user}
                      onClick={() => handleBulkAssigneeChange(m.user)}
                      className="cursor-pointer"
                    >
                      {m.user_name || m.user_email}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>

              {/* Delete */}
              <button
                onClick={handleBulkDelete}
                className="flex items-center justify-center gap-2 px-3 py-2 hover:bg-red-50 rounded-lg transition-colors text-sm font-medium text-red-600"
              >
                <Trash2 className="w-4 h-4" />
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
