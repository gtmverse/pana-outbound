// @ts-nocheck
import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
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
import toast from "react-hot-toast";
import TagColorField, { TAG_COLORS } from "@/components/settings/tag-color-field";

export const COLORS = TAG_COLORS;

interface TagFormProps {
  editingTag?: {
    tag_id: string;
    title?: string;
    description?: string;
    color?: string;
    team?: string | null;
  } | null;
  onSuccess?: () => void;
  showButton?: boolean;
  buttonLabel?: string;
  workspaceId?: string;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

export default function TagForm({
  editingTag = null,
  onSuccess,
  showButton = true,
  buttonLabel = null,
  workspaceId: propWorkspaceId,
  open: controlledOpen,
  onOpenChange: controlledOnOpenChange,
}: TagFormProps) {
  const [internalOpen, setInternalOpen] = useState(false);
  const isControlled = controlledOnOpenChange != null;
  const isSheetOpen = isControlled ? (controlledOpen ?? false) : internalOpen;
  const setSheetOpen = isControlled ? controlledOnOpenChange : setInternalOpen;
  const [isSubmitting, setIsSubmitting] = useState(false);

  const { data: userData } = useSWR("user-profile", () => apiClient.getMe());
  const workspaceId = propWorkspaceId || userData?.active_workspace?.id;

  const { data: teamsRaw } = useSWR(
    workspaceId ? `workspace-teams-${workspaceId}` : null,
    () => apiClient.listTeams(workspaceId),
  );
  const teamsList = Array.isArray(teamsRaw)
    ? teamsRaw
    : teamsRaw?.results || [];

  const [formData, setFormData] = useState({
    title: editingTag?.title || "",
    description: editingTag?.description || "",
    color: editingTag?.color || COLORS[0].value,
    team: editingTag?.team || "",
  });

  useEffect(() => {
    if (editingTag) {
      setFormData({
        title: editingTag.title || "",
        description: editingTag.description || "",
        color: editingTag.color || COLORS[0].value,
        team: editingTag.team || "",
      });
    } else {
      setFormData({
        title: "",
        description: "",
        color: COLORS[0].value,
        team: "",
      });
    }
  }, [editingTag, isSheetOpen]);

  const resetForm = () => {
    setFormData({
      title: "",
      description: "",
      color: COLORS[0].value,
      team: "",
    });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!workspaceId) {
      toast.error("Workspace not found");
      return;
    }

    if (!formData.title.trim()) {
      toast.error("Tag name is required");
      return;
    }

    setIsSubmitting(true);
    try {
      const body = {
        title: formData.title.trim(),
        description: formData.description.trim(),
        color: formData.color,
        ...(formData.team ? { team: formData.team } : { team: null }),
      };

      if (editingTag?.tag_id) {
        await apiClient.fetch(`/v1/${workspaceId}/tags/${editingTag.tag_id}/`, {
          method: "PATCH",
          body: JSON.stringify(body),
        });
        toast.success("Tag updated successfully");
      } else {
        await apiClient.fetch(`/v1/${workspaceId}/tags/`, {
          method: "POST",
          body: JSON.stringify(body),
        });
        toast.success("Tag created successfully");
      }

      setSheetOpen(false);
      resetForm();
      mutate(
        (key) =>
          typeof key === "string" && key.includes(`/v1/${workspaceId}/tags/`),
      );
      onSuccess?.();
    } catch (err) {
      toast.error(err.message || "Failed to save tag");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleClose = () => {
    setSheetOpen(false);
    if (editingTag) {
      setFormData({
        title: editingTag.title || "",
        description: editingTag.description || "",
        color: editingTag.color || COLORS[0].value,
        team: editingTag.team || "",
      });
    } else {
      resetForm();
    }
  };

  const formContent = (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="tag-form-title">Name</Label>
        <Input
          id="tag-form-title"
          placeholder="Tag name"
          value={formData.title}
          onChange={(e) => setFormData({ ...formData, title: e.target.value })}
          required
          className="h-10 rounded-lg border-gray-200"
        />
      </div>

      <div className="space-y-2">
        <Label htmlFor="tag-form-description">Description</Label>
        <Textarea
          id="tag-form-description"
          placeholder="Optional"
          value={formData.description}
          onChange={(e) =>
            setFormData({ ...formData, description: e.target.value })
          }
          rows={2}
          className="resize-none rounded-lg border-gray-200 text-sm"
        />
      </div>

      <div className="space-y-2">
        <Label htmlFor="tag-form-team">Sub-team</Label>
        <Select
          value={formData.team || "__none__"}
          onValueChange={(value) =>
            setFormData({
              ...formData,
              team: value === "__none__" ? "" : value,
            })
          }
        >
          <SelectTrigger
            id="tag-form-team"
            className="h-10 rounded-lg border-gray-200"
          >
            <SelectValue placeholder="Workspace-wide" />
          </SelectTrigger>
          <SelectContent className="z-[200]">
            <SelectItem value="__none__">Workspace-wide</SelectItem>
            {teamsList.map((t) => (
              <SelectItem key={t.team_id} value={String(t.team_id)}>
                {t.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <TagColorField
        id="tag-form-color"
        value={formData.color}
        onChange={(color) => setFormData({ ...formData, color })}
      />

      <SheetFooter>
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting
            ? editingTag
              ? "Updating..."
              : "Creating..."
            : editingTag
              ? "Update tag"
              : "Create tag"}
        </Button>
      </SheetFooter>
    </form>
  );

  const sheetContent = (
    <SheetContent className="sm:max-w-md">
      <SheetHeader>
        <SheetTitle>{editingTag ? "Edit tag" : "Create tag"}</SheetTitle>
        <SheetDescription>
          {editingTag
            ? "Update tag details"
            : "Add a new tag to organize your events and leads"}
        </SheetDescription>
      </SheetHeader>
      <div className="mt-6">{formContent}</div>
    </SheetContent>
  );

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

  return (
    <Sheet open={isSheetOpen} onOpenChange={setSheetOpen}>
      <SheetTrigger asChild>
        <Button className="gap-2" onClick={handleClose}>
          <Plus className="h-4 w-4" />
          {buttonLabel || (editingTag ? "Edit tag" : "Create tag")}
        </Button>
      </SheetTrigger>
      {sheetContent}
    </Sheet>
  );
}
