// @ts-nocheck
"use client";

import { useState } from "react";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetFooter,
} from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import taskGroupsService from "@/lib/taskGroupsService";
import { toast } from "react-hot-toast";

interface TaskGroupFormProps {
  isOpen: boolean;
  onClose: () => void;
  workspaceId: string;
  eventId: string;
  group?: any;
  onSuccess: () => void;
}

export default function TaskGroupForm({
  isOpen,
  onClose,
  workspaceId,
  eventId,
  group,
  onSuccess,
}: TaskGroupFormProps) {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formData, setFormData] = useState({
    title: group?.title || "",
    description: group?.description || "",
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.title) return toast.error("Title is required");

    setIsSubmitting(true);
    try {
      if (group) {
        await taskGroupsService.updateGroup(
          workspaceId,
          eventId,
          group.id,
          formData
        );
        toast.success("Group updated");
      } else {
        await taskGroupsService.createGroup(workspaceId, eventId, formData);
        toast.success("Group created");
      }
      onSuccess();
      onClose();
      setFormData({ title: "", description: "" });
    } catch (error) {
      toast.error(group ? "Failed to update group" : "Failed to create group");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Sheet open={isOpen} onOpenChange={onClose}>
      <SheetContent className="sm:max-w-md">
        <SheetHeader>
          <SheetTitle>
            {group ? "Edit Task Group" : "New Task Group"}
          </SheetTitle>
        </SheetHeader>
        <form onSubmit={handleSubmit} className="space-y-6 pt-6">
          <div className="space-y-2">
            <Label htmlFor="title">Group Title</Label>
            <Input
              id="title"
              placeholder="e.g., Venue Setup, Catering Tasks"
              value={formData.title}
              onChange={(e) =>
                setFormData({ ...formData, title: e.target.value })
              }
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="description">Description (Optional)</Label>
            <Textarea
              id="description"
              placeholder="What is this group for?"
              value={formData.description}
              onChange={(e) =>
                setFormData({ ...formData, description: e.target.value })
              }
            />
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
                ? group
                  ? "Updating..."
                  : "Creating..."
                : group
                ? "Update Group"
                : "Create Group"}
            </Button>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  );
}
