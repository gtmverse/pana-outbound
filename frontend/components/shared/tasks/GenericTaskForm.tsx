// @ts-nocheck
import { useState, useEffect, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import genericTaskService from "@/lib/genericTaskService";
import genericTaskGroupService from "@/lib/genericTaskGroupService";
import workspacesService from "@/lib/workspacesService";
import { useSWRConfig } from "swr";
import useSWR from "swr";
import { toast } from "react-hot-toast";
import { ButtonLoader } from "@/components/ui/loader";
import type { TaskModuleConfig } from "@/hooks/useTaskModule";

function FieldLabel({
  htmlFor,
  children,
}: {
  htmlFor?: string;
  children: ReactNode;
}) {
  return (
    <Label htmlFor={htmlFor} className="text-sm font-medium text-gray-900">
      {children}
    </Label>
  );
}

interface GenericTaskFormProps {
  isOpen: boolean;
  onClose: () => void;
  moduleConfig: TaskModuleConfig;
  task?: any;
  onSuccess?: () => void;
  selectedGroupId?: string | null;
}

export default function GenericTaskForm({
  isOpen,
  onClose,
  moduleConfig,
  task,
  onSuccess,
  selectedGroupId,
}: GenericTaskFormProps) {
  const { mutate } = useSWRConfig();
  const [isSubmitting, setIsSubmitting] = useState(false);

  const { data: members, isLoading: isLoadingMembers } = useSWR(
    moduleConfig.workspaceId
      ? `workspace-members-${moduleConfig.workspaceId}`
      : null,
    () => workspacesService.getMembers(moduleConfig.workspaceId),
  );

  const { data: groups, isLoading: isLoadingGroups } = useSWR(
    moduleConfig.cacheKeys.taskGroups,
    () => genericTaskGroupService.getGroups(moduleConfig.endpoints.taskGroups),
  );

  const groupList = Array.isArray(groups?.results)
    ? groups.results
    : Array.isArray(groups)
      ? groups
      : [];

  const [formData, setFormData] = useState({
    title: "",
    description: "",
    priority: "MEDIUM",
    status: "OPEN",
    due_date: "",
    assignee: "",
    group: "",
  });

  useEffect(() => {
    if (task) {
      const groupId =
        typeof task.group === "object" && task.group != null
          ? task.group.id
          : task.group || "";
      setFormData({
        title: task.title || "",
        description: task.description || "",
        priority: task.priority || "MEDIUM",
        status: task.status || "OPEN",
        due_date: task.due_date
          ? new Date(task.due_date).toISOString().split("T")[0]
          : "",
        assignee: task.assignee || "",
        group: groupId,
      });
    } else {
      setFormData({
        title: "",
        description: "",
        priority: "MEDIUM",
        status: "OPEN",
        due_date: "",
        assignee: "",
        group: selectedGroupId || "",
      });
    }
  }, [task, isOpen, selectedGroupId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);

    try {
      const payload = {
        ...formData,
        module_type: moduleConfig.moduleType,
        module_id: moduleConfig.moduleId,
        due_date: formData.due_date
          ? new Date(formData.due_date).toISOString()
          : null,
        assignee: formData.assignee || null,
        group: formData.group || null,
      };

      if (task) {
        await genericTaskService.updateTask(
          moduleConfig.endpoints.taskDetail(task.id),
          payload,
        );
        toast.success("Task updated");
      } else {
        await genericTaskService.createTask(
          moduleConfig.endpoints.tasks,
          payload,
        );
        toast.success("Task created");
      }

      onClose();
      if (onSuccess) onSuccess();
      mutate(moduleConfig.cacheKeys.tasks);
    } catch (error) {
      console.error("Failed to save task:", error);
      toast.error("Failed to save task");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleOpenChange = (open: boolean) => {
    if (!open) onClose();
  };

  return (
    <Sheet open={isOpen} onOpenChange={handleOpenChange}>
      <SheetContent
        side="right"
        className="flex h-full max-h-[100dvh] w-full flex-col gap-0 border-l border-gray-200 bg-white p-0 shadow-2xl sm:max-w-[440px]"
      >
        <SheetHeader className="shrink-0 space-y-0.5 border-b border-gray-200 px-6 pb-4 pt-5 text-left">
          <SheetTitle className="text-base font-semibold text-gray-900">
            {task ? "Edit task" : "New task"}
          </SheetTitle>
          {!task ? (
            <SheetDescription className="text-sm text-gray-500">
              Add details for this task
            </SheetDescription>
          ) : null}
        </SheetHeader>

        <form
          onSubmit={handleSubmit}
          className="flex min-h-0 flex-1 flex-col"
        >
          <div className="flex-1 space-y-4 overflow-y-auto px-6 py-5">
            <div className="space-y-2">
              <FieldLabel htmlFor="title">Title</FieldLabel>
              <Input
                id="title"
                placeholder="What needs to be done?"
                value={formData.title}
                onChange={(e) =>
                  setFormData({ ...formData, title: e.target.value })
                }
                className="h-10 border-gray-200 bg-white"
                required
              />
            </div>

            <div className="space-y-2">
              <FieldLabel htmlFor="description">Description</FieldLabel>
              <Textarea
                id="description"
                placeholder="Optional details"
                value={formData.description}
                onChange={(e) =>
                  setFormData({ ...formData, description: e.target.value })
                }
                rows={3}
                className="min-h-[80px] resize-none border-gray-200"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <FieldLabel>Priority</FieldLabel>
                <Select
                  value={formData.priority}
                  onValueChange={(value) =>
                    setFormData({ ...formData, priority: value })
                  }
                >
                  <SelectTrigger className="h-10 border-gray-200 bg-white">
                    <SelectValue placeholder="Priority" />
                  </SelectTrigger>
                  <SelectContent position="popper" className="z-[100]">
                    <SelectItem value="LOW">Low</SelectItem>
                    <SelectItem value="MEDIUM">Medium</SelectItem>
                    <SelectItem value="HIGH">High</SelectItem>
                    <SelectItem value="CRITICAL">Critical</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <FieldLabel>Status</FieldLabel>
                <Select
                  value={formData.status}
                  onValueChange={(value) =>
                    setFormData({ ...formData, status: value })
                  }
                >
                  <SelectTrigger className="h-10 border-gray-200 bg-white">
                    <SelectValue placeholder="Status" />
                  </SelectTrigger>
                  <SelectContent position="popper" className="z-[100]">
                    <SelectItem value="OPEN">Open</SelectItem>
                    <SelectItem value="IN_PROGRESS">In progress</SelectItem>
                    <SelectItem value="DONE">Done</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-2">
              <FieldLabel htmlFor="due_date">Due date</FieldLabel>
              <Input
                id="due_date"
                type="date"
                value={formData.due_date}
                onChange={(e) =>
                  setFormData({ ...formData, due_date: e.target.value })
                }
                className="h-10 border-gray-200 bg-white"
              />
            </div>

            <div className="space-y-2">
              <FieldLabel>Assignee</FieldLabel>
              <Select
                value={formData.assignee}
                onValueChange={(value) =>
                  setFormData({
                    ...formData,
                    assignee: value === "none" ? "" : value,
                  })
                }
                disabled={isLoadingMembers}
              >
                <SelectTrigger className="h-10 border-gray-200 bg-white">
                  <div className="flex items-center gap-2">
                    {isLoadingMembers && <ButtonLoader />}
                    <SelectValue
                      placeholder={
                        isLoadingMembers ? "Loading…" : "Unassigned"
                      }
                    />
                  </div>
                </SelectTrigger>
                <SelectContent position="popper" className="z-[100]">
                  <SelectItem value="none">Unassigned</SelectItem>
                  {members?.map((membership: any) => (
                    <SelectItem key={membership.user} value={membership.user}>
                      {membership.user_name || membership.user_email}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <FieldLabel>Group</FieldLabel>
              <Select
                value={formData.group || "none"}
                onValueChange={(value) =>
                  setFormData({
                    ...formData,
                    group: value === "none" ? "" : value,
                  })
                }
                disabled={isLoadingGroups}
              >
                <SelectTrigger className="h-10 border-gray-200 bg-white">
                  <div className="flex items-center gap-2">
                    {isLoadingGroups && <ButtonLoader />}
                    <SelectValue
                      placeholder={
                        isLoadingGroups ? "Loading…" : "No group"
                      }
                    />
                  </div>
                </SelectTrigger>
                <SelectContent position="popper" className="z-[100]">
                  <SelectItem value="none">No group</SelectItem>
                  {groupList.map((group: any) => (
                    <SelectItem key={group.id} value={group.id}>
                      {group.title}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {groupList.length === 0 && !isLoadingGroups ? (
                <p className="text-xs text-gray-400">
                  Groups are optional — use them to organize related tasks.
                </p>
              ) : null}
            </div>
          </div>

          <div className="shrink-0 border-t border-gray-200 bg-white px-6 py-4">
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={onClose}
                disabled={isSubmitting}
                className="border-gray-200"
              >
                Cancel
              </Button>
              <Button type="submit" disabled={isSubmitting}>
                {isSubmitting ? (
                  <>
                    <ButtonLoader className="mr-2" />
                    Saving…
                  </>
                ) : task ? (
                  "Save"
                ) : (
                  "Create task"
                )}
              </Button>
            </div>
          </div>
        </form>
      </SheetContent>
    </Sheet>
  );
}
