// @ts-nocheck
import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetFooter,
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
import tasksService from "@/lib/tasksService";
import taskGroupsService from "@/lib/taskGroupsService";
import workspacesService from "@/lib/workspacesService";
import { useSWRConfig } from "swr";
import useSWR from "swr";
import { toast } from "react-hot-toast";
import { ButtonLoader } from "@/components/ui/loader";

interface TaskFormProps {
  isOpen: boolean;
  onClose: () => void;
  workspaceId: string;
  eventId: string;
  task?: any; // If provided, we're editing
  onSuccess?: () => void;
  selectedGroupId?: string | null;
}

export default function TaskForm({
  isOpen,
  onClose,
  workspaceId,
  eventId,
  task,
  onSuccess,
  selectedGroupId,
}: TaskFormProps) {
  const { mutate } = useSWRConfig();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const { data: members, isLoading: isLoadingMembers } = useSWR(
    workspaceId ? `workspace-members-${workspaceId}` : null,
    () => workspacesService.getMembers(workspaceId)
  );

  const { data: groups, isLoading: isLoadingGroups } = useSWR(
    workspaceId && eventId ? `task-groups-${eventId}` : null,
    () => taskGroupsService.getGroups(workspaceId, eventId)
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
        module_type: "event",
        module_id: eventId,
        due_date: formData.due_date
          ? new Date(formData.due_date).toISOString()
          : null,
        assignee: formData.assignee || null,
        group: formData.group || null,
      };

      if (task) {
        await tasksService.updateTask(workspaceId, eventId, task.id, payload);
        toast.success("Task updated successfully");
      } else {
        await tasksService.createTasks(workspaceId, eventId, payload);
        toast.success("Task created successfully");
      }

      onClose();
      if (onSuccess) onSuccess();
      // Refresh the tasks list
      mutate(`/v1/${workspaceId}/events/${eventId}/tasks/`);
    } catch (error) {
      console.error("Failed to save task:", error);
      toast.error("Failed to save task");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Sheet open={isOpen} onOpenChange={onClose}>
      <SheetContent className="sm:max-w-md overflow-y-auto">
        <SheetHeader>
          <SheetTitle>{task ? "Edit Task" : "Add New Task"}</SheetTitle>
        </SheetHeader>

        <form onSubmit={handleSubmit} className="space-y-6 py-6">
          <div className="space-y-2">
            <Label htmlFor="title">Task Title</Label>
            <Input
              id="title"
              placeholder="e.g., Book Venue"
              value={formData.title}
              onChange={(e) =>
                setFormData({ ...formData, title: e.target.value })
              }
              required
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="description">Description</Label>
            <Textarea
              id="description"
              placeholder="Provide more details..."
              value={formData.description}
              onChange={(e) =>
                setFormData({ ...formData, description: e.target.value })
              }
              rows={3}
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="priority">Priority</Label>
              <Select
                value={formData.priority}
                onValueChange={(value) =>
                  setFormData({ ...formData, priority: value })
                }
              >
                <SelectTrigger>
                  <SelectValue placeholder="Priority" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="LOW">Low</SelectItem>
                  <SelectItem value="MEDIUM">Medium</SelectItem>
                  <SelectItem value="HIGH">High</SelectItem>
                  <SelectItem value="CRITICAL">Critical</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label htmlFor="status">Status</Label>
              <Select
                value={formData.status}
                onValueChange={(value) =>
                  setFormData({ ...formData, status: value })
                }
              >
                <SelectTrigger>
                  <SelectValue placeholder="Status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="OPEN">Open</SelectItem>
                  <SelectItem value="IN_PROGRESS">In Progress</SelectItem>
                  <SelectItem value="DONE">Done</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="due_date">Due Date</Label>
            <Input
              id="due_date"
              type="date"
              value={formData.due_date}
              onChange={(e) =>
                setFormData({ ...formData, due_date: e.target.value })
              }
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="assignee">Assignee (Optional)</Label>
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
              <SelectTrigger>
                <div className="flex items-center gap-2">
                  {isLoadingMembers && (
                    <ButtonLoader />
                  )}
                  <SelectValue
                    placeholder={
                      isLoadingMembers
                        ? "Loading members..."
                        : "Select assignee"
                    }
                  />
                </div>
              </SelectTrigger>
              <SelectContent>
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
            <Label htmlFor="group">Task Group (optional)</Label>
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
              <SelectTrigger>
                <div className="flex items-center gap-2">
                  {isLoadingGroups && (
                    <ButtonLoader />
                  )}
                  <SelectValue
                    placeholder={
                      isLoadingGroups ? "Loading groups..." : "Select group"
                    }
                  />
                </div>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">No group</SelectItem>
                {groupList.length === 0 && !isLoadingGroups && (
                  <div className="p-4 text-center text-xs text-gray-500">
                    No groups yet. You can add tasks without a group, or create
                    a group to organize them.
                  </div>
                )}
                {groupList.map((group: any) => (
                  <SelectItem key={group.id} value={group.id}>
                    {group.title}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {groupList.length === 0 && !isLoadingGroups && (
              <p className="text-[10px] text-muted-foreground mt-1">
                Groups are optional — use them when you want to organize tasks.
              </p>
            )}
          </div>

          <SheetFooter className="pt-4">
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={isSubmitting}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              className="bg-primary hover:bg-primary/90 text-primary-foreground"
              disabled={isSubmitting}
            >
              {isSubmitting
                ? "Saving..."
                : task
                ? "Update Task"
                : "Create Task"}
            </Button>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  );
}
