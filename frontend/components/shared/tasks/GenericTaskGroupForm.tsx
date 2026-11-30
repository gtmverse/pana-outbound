// @ts-nocheck
"use client";

import { useState, useEffect, type ReactNode } from "react";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import genericTaskGroupService from "@/lib/genericTaskGroupService";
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

interface GenericTaskGroupFormProps {
  isOpen: boolean;
  onClose: () => void;
  moduleConfig: TaskModuleConfig;
  group?: any;
  onSuccess: () => void;
}

export default function GenericTaskGroupForm({
  isOpen,
  onClose,
  moduleConfig,
  group,
  onSuccess,
}: GenericTaskGroupFormProps) {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formData, setFormData] = useState({
    title: "",
    description: "",
  });

  useEffect(() => {
    if (isOpen) {
      setFormData({
        title: group?.title || "",
        description: group?.description || "",
      });
    }
  }, [group, isOpen]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.title) return toast.error("Title is required");

    setIsSubmitting(true);
    try {
      const payload = {
        ...formData,
        module_type: moduleConfig.moduleType,
        module_id: moduleConfig.moduleId,
      };

      if (group) {
        await genericTaskGroupService.updateGroup(
          moduleConfig.endpoints.taskGroupDetail(group.id),
          payload,
        );
        toast.success("Group updated");
      } else {
        await genericTaskGroupService.createGroup(
          moduleConfig.endpoints.taskGroups,
          payload,
        );
        toast.success("Group created");
      }
      onSuccess();
      onClose();
      setFormData({ title: "", description: "" });
    } catch (error) {
      console.error("Failed to save group:", error);
      toast.error(group ? "Failed to update group" : "Failed to create group");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleOpenChange = (open: boolean) => {
    if (!open && !isSubmitting) {
      onClose();
      setFormData({ title: "", description: "" });
    }
  };

  return (
    <Sheet open={isOpen} onOpenChange={handleOpenChange}>
      <SheetContent
        side="right"
        className="flex h-full max-h-[100dvh] w-full flex-col gap-0 border-l border-gray-200 bg-white p-0 shadow-2xl sm:max-w-[440px]"
      >
        <SheetHeader className="shrink-0 space-y-0.5 border-b border-gray-200 px-6 pb-4 pt-5 text-left">
          <SheetTitle className="text-base font-semibold text-gray-900">
            {group ? "Edit group" : "New group"}
          </SheetTitle>
          {!group ? (
            <SheetDescription className="text-sm text-gray-500">
              Organize related tasks together
            </SheetDescription>
          ) : null}
        </SheetHeader>

        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
          <div className="flex-1 space-y-4 overflow-y-auto px-6 py-5">
            <div className="space-y-2">
              <FieldLabel htmlFor="title">Title</FieldLabel>
              <Input
                id="title"
                placeholder="e.g. Venue setup, Follow-ups"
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
                placeholder="Optional context for this group"
                value={formData.description}
                onChange={(e) =>
                  setFormData({ ...formData, description: e.target.value })
                }
                rows={3}
                className="min-h-[80px] resize-none border-gray-200"
              />
            </div>
          </div>

          <div className="shrink-0 border-t border-gray-200 bg-white px-6 py-4">
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  if (!isSubmitting) onClose();
                }}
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
                ) : group ? (
                  "Save"
                ) : (
                  "Create group"
                )}
              </Button>
            </div>
          </div>
        </form>
      </SheetContent>
    </Sheet>
  );
}
