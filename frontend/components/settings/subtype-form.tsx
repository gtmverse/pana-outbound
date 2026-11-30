//event-management>frontend>components/settings/subtype-form.tsx
// @ts-nocheck
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
  SheetFooter,
} from "@/components/ui/sheet";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Plus } from "lucide-react";
import useSWR, { mutate } from "swr";
import { apiClient } from "@/lib/apiClient";
import { eventTypesApiUrl } from "@/lib/eventCreateFlow";
import toast from "react-hot-toast";

interface SubTypeFormProps {
  editingSubType?: any;
  onSuccess?: (savedSubType?: any) => void;
  showButton?: boolean;
  buttonLabel?: string;
  workspaceId?: string;
  /** When set, attach the new subtype to this event type after creation. */
  linkToTypeId?: string;
  linkToTypeSubtypes?: string[];
  /** When provided, sheet is controlled by parent (no internal trigger button). */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

export default function SubTypeForm({
  editingSubType = null,
  onSuccess,
  showButton = true,
  buttonLabel = null,
  workspaceId: propWorkspaceId,
  linkToTypeId,
  linkToTypeSubtypes = [],
  open: controlledOpen,
  onOpenChange: controlledOnOpenChange,
}: SubTypeFormProps) {
  const [internalOpen, setInternalOpen] = useState(false);
  const isControlled = controlledOnOpenChange != null;
  const isSheetOpen = isControlled ? controlledOpen ?? false : internalOpen;
  const setSheetOpen = isControlled ? controlledOnOpenChange : setInternalOpen;
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formData, setFormData] = useState({
    name: editingSubType?.name || "",
    description: editingSubType?.description || "",
  });

  // Get workspace_id from user data
  const { data: userData } = useSWR("user-profile", () => apiClient.getMe());
  const workspaceId = propWorkspaceId || userData?.active_workspace?.id;

  const handleSubmit = async (e) => {
    e.preventDefault();

    setIsSubmitting(true);
    try {
      const url = editingSubType
        ? `/v1/${workspaceId}/types/subtypes/${editingSubType.subtype_id}/`
        : `/v1/${workspaceId}/types/subtypes/`;
      const method = editingSubType ? "PUT" : "POST";

      const payload = {
        name: formData.name,
        description: formData.description,
      };

      const savedSubType = await apiClient.fetch(url, {
        method,
        body: JSON.stringify(payload),
      });

      if (!editingSubType && linkToTypeId && savedSubType?.subtype_id) {
        const type = await apiClient.fetch(
          `/v1/${workspaceId}/types/${linkToTypeId}/`,
        );
        const existingSubtypeIds = Array.isArray(type?.subtypes)
          ? type.subtypes
          : (type?.subtypes_data || []).map((row) => row.subtype_id);
        await apiClient.fetch(`/v1/${workspaceId}/types/${linkToTypeId}/`, {
          method: "PUT",
          body: JSON.stringify({
            name: type.name,
            description: type.description || "",
            subtypes: [
              ...new Set([
                ...existingSubtypeIds,
                savedSubType.subtype_id,
              ]),
            ],
          }),
        });
        mutate(eventTypesApiUrl(workspaceId));
      }

      toast.success(
        editingSubType ? "Sub Type updated successfully" : "Sub Type created successfully"
      );

      setSheetOpen(false);
      setFormData({ name: "", description: ""});
      mutate(`/v1/${workspaceId}/types/subtypes/`);

      if (onSuccess) {
        onSuccess(savedSubType);
      }
    } catch (err) {
      toast.error(err.message || "Failed to save type");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleClose = () => {
    setSheetOpen(false);
    setFormData({
      name: editingSubType?.name || "",
      description: editingSubType?.description || "",
    });
  };

  // Form content
  const formContent = (
    <form onSubmit={handleSubmit} className="space-y-6">
      <div className="space-y-2">
        <Label htmlFor="name">Sub Type Name</Label>
        <Input
          id="name"
          placeholder="e.g. Virtual Conference, Meetup"
          value={formData.name}
          onChange={(e) => setFormData({ ...formData, name: e.target.value })}
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="description">Description (Optional)</Label>
        <textarea
          id="description"
          className="flex min-h-[80px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
          placeholder="Describe what this sub type is for..."
          value={formData.description}
          onChange={(e) =>
            setFormData({ ...formData, description: e.target.value })
          }
        />
      </div>
      <div className="flex gap-2 justify-end mt-6">
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting
            ? editingSubType
              ? "Updating..."
              : "Creating..."
            : editingSubType
            ? "Update Sub Type"
            : "Create Sub Type"}
        </Button>
      </div>
    </form>
  );

  const sheetContent = (
    <SheetContent>
      <SheetHeader>
        <SheetTitle>
          {editingSubType ? "Edit Sub Type" : "Create New Sub Type"}
        </SheetTitle>
        <SheetDescription>
          {editingSubType
            ? "Update sub type details"
            : "Add reusable sub types for your event types"}
        </SheetDescription>
      </SheetHeader>
      <div className="mt-6">{formContent}</div>
    </SheetContent>
  );

  // Controlled: parent provides open/onOpenChange, no trigger button
  if (isControlled) {
    return (
      <Sheet open={isSheetOpen} onOpenChange={setSheetOpen}>
        {sheetContent}
      </Sheet>
    );
  }

  if (!showButton) {
    return formContent;
  }

  // Uncontrolled with trigger button
  return (
    <Sheet open={isSheetOpen} onOpenChange={setSheetOpen}>
      <SheetTrigger asChild>
        <Button className="gap-2" onClick={() => handleClose()}>
          <Plus className="h-4 w-4" />
          {buttonLabel || (editingSubType ? "Edit Sub Type" : "Create Sub Type")}
        </Button>
      </SheetTrigger>
      {sheetContent}
    </Sheet>
  );
}
