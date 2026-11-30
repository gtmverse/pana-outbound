// @ts-nocheck
import * as LucideIcons from "lucide-react";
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
import { Plus } from "lucide-react";
import useSWR, { mutate } from "swr";
import { apiClient } from "@/lib/apiClient";
import toast from "react-hot-toast";

const COLORS = [
  { name: "Red", value: "#EF4444" },
  { name: "Orange", value: "#F97316" },
  { name: "Amber", value: "#F59E0B" },
  { name: "Green", value: "#10B981" },
  { name: "Teal", value: "#14B8A6" },
  { name: "Cyan", value: "#06B6D4" },
  { name: "Blue", value: "#3B82F6" },
  { name: "Indigo", value: "#6366F1" },
  { name: "Violet", value: "#8B5CF6" },
  { name: "Pink", value: "#EC4899" },
];

const ICONS = [
  "FolderTree",
  "Calendar",
  "Users",
  "Briefcase",
  "GraduationCap",
  "Music",
  "Camera",
  "Video",
  "MapPin",
  "Globe",
  "Heart",
  "Star",
  "Trophy",
  "Award",
  "Gift",
  "ShoppingBag",
  "Coffee",
  "Utensils",
  "Home",
  "Building",
  "Plane",
  "Car",
  "Train",
  "Ship",
  "Bike",
  "Book",
  "BookOpen",
  "FileText",
  "Image",
  "Film",
  "Mic",
  "Radio",
  "Headphones",
  "Gamepad2",
  "Palette",
  "Code",
  "Wrench",
  "Settings",
  "Bell",
  "Mail",
  "Phone",
  "MessageCircle",
  "Share2",
  "Link",
  "Tag",
  "Search",
  "Filter",
  "Grid",
  "List",
  "Layout",
  "Zap",
  "Flame",
  "Sun",
  "Moon",
  "Cloud",
  "Target",
  "Flag",
  "Shield",
  "Lock",
  "Key",
  "Package",
];

interface CategoryFormProps {
  editingCategory?: any;
  onSuccess?: () => void;
  showButton?: boolean;
  buttonLabel?: string;
  /** When provided, sheet is controlled by parent (no internal trigger button). */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

export default function CategoryForm({
  editingCategory = null,
  onSuccess,
  showButton = true,
  buttonLabel = null,
  open: controlledOpen,
  onOpenChange: controlledOnOpenChange,
}: CategoryFormProps) {
  const [internalOpen, setInternalOpen] = useState(false);
  const isControlled = controlledOnOpenChange != null;
  const isSheetOpen = isControlled ? controlledOpen ?? false : internalOpen;
  const setSheetOpen = isControlled ? controlledOnOpenChange : setInternalOpen;
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formData, setFormData] = useState({
    name: editingCategory?.name || "",
    description: editingCategory?.description || "",
    color: editingCategory?.color || COLORS[0].value,
    icon: editingCategory?.icon || "",
  });

  const { data: userData, isLoading: userLoading } = useSWR(
    "user-profile",
    () => apiClient.getMe()
  );
  const workspaceId = userData?.active_workspace?.id;

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (!workspaceId && !editingCategory) {
      toast.error("No active workspace found. Please reload the page.");
      return;
    }

    setIsSubmitting(true);
    try {
      const url = editingCategory
        ? `/v1/${workspaceId}/categories/${editingCategory.category_id}/`
        : `/v1/${workspaceId}/categories/`;
      const method = editingCategory ? "PUT" : "POST";

      const payload = editingCategory
        ? formData
        : { ...formData, workspace_id: workspaceId };

      await apiClient.fetch(url, {
        method,
        body: JSON.stringify(payload),
      });

      toast.success(
        editingCategory
          ? "Category updated successfully"
          : "Category created successfully"
      );

      setSheetOpen(false);
      setFormData({
        name: "",
        description: "",
        color: COLORS[0].value,
        icon: "",
      });
      mutate(`/v1/${workspaceId}/categories/`);

      if (onSuccess) {
        onSuccess();
      }
    } catch (err) {
      toast.error(err.message || "Failed to save category");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleClose = () => {
    setSheetOpen(false);
    setFormData({
      name: editingCategory?.name || "",
      description: editingCategory?.description || "",
      color: editingCategory?.color || COLORS[0].value,
      icon: editingCategory?.icon || "",
    });
  };

  // Form content
  const formContent = (
    <>
      {userLoading && (
        <div className="flex items-center justify-center py-8">
          <p className="text-muted-foreground">Loading...</p>
        </div>
      )}
      {!userLoading && !workspaceId && !editingCategory && (
        <div className="text-center py-8">
          <p className="text-destructive">No active workspace found.</p>
        </div>
      )}
      {!userLoading && (workspaceId || editingCategory) && (
        <form onSubmit={handleSubmit} className="space-y-6">
          <div className="space-y-2">
            <Label htmlFor="name">Category Name</Label>
            <Input
              id="name"
              placeholder="e.g. Tech, Medtech, Cosmetics"
              value={formData.name}
              onChange={(e) =>
                setFormData({ ...formData, name: e.target.value })
              }
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="description">Description (Optional)</Label>
            <textarea
              id="description"
              className="flex min-h-[80px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
              placeholder="Describe what this category is for..."
              value={formData.description}
              onChange={(e) =>
                setFormData({ ...formData, description: e.target.value })
              }
            />
          </div>
          <div className="space-y-2">
            <Label>Color</Label>
            <div className="grid grid-cols-5 gap-3">
              {COLORS.map((c) => (
                <button
                  key={c.value}
                  type="button"
                  className={`w-8 h-8 rounded-full border-2 transition-all ${
                    formData.color === c.value
                      ? "border-black scale-110 ring-2 ring-offset-2 ring-gray-400"
                      : "border-transparent hover:scale-105"
                  }`}
                  style={{ backgroundColor: c.value }}
                  onClick={() => setFormData({ ...formData, color: c.value })}
                  title={c.name}
                />
              ))}
            </div>
          </div>
          <div className="space-y-2">
            <Label>Icon (Optional)</Label>
            <div className="border rounded-md p-4 max-h-64 overflow-y-auto">
              <div className="grid grid-cols-6 gap-3">
                <button
                  type="button"
                  className={`flex items-center justify-center h-10 w-10 rounded-md border-2 transition-all ${
                    !formData.icon
                      ? "border-primary bg-primary/10 scale-110"
                      : "border-transparent hover:border-muted-foreground/50 hover:bg-muted"
                  }`}
                  onClick={() => setFormData({ ...formData, icon: "" })}
                  title="None"
                >
                  <span className="text-xs text-muted-foreground">—</span>
                </button>
                {ICONS.map((iconName) => {
                  const IconComponent = LucideIcons[iconName];
                  if (!IconComponent) return null;
                  const isSelected = formData.icon === iconName;
                  return (
                    <button
                      key={iconName}
                      type="button"
                      className={`flex items-center justify-center h-10 w-10 rounded-md border-2 transition-all ${
                        isSelected
                          ? "border-primary bg-primary/10 scale-110 ring-2 ring-offset-2 ring-primary/20"
                          : "border-transparent hover:border-muted-foreground/50 hover:bg-muted"
                      }`}
                      onClick={() =>
                        setFormData({
                          ...formData,
                          icon: iconName,
                        })
                      }
                      title={iconName}
                    >
                      <IconComponent
                        className={`h-5 w-5 ${
                          isSelected ? "text-primary" : "text-muted-foreground"
                        }`}
                      />
                    </button>
                  );
                })}
              </div>
            </div>
            {formData.icon && (
              <p className="text-xs text-muted-foreground mt-2">
                Selected: {formData.icon}
              </p>
            )}
          </div>
          <div className="flex gap-2 justify-end mt-6">
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting
                ? editingCategory
                  ? "Updating..."
                  : "Creating..."
                : editingCategory
                ? "Update Category"
                : "Create Category"}
            </Button>
          </div>
        </form>
      )}
    </>
  );
  const sheetContent = (
    <SheetContent className="overflow-y-auto">
      <div className="flex flex-col h-full">
        <SheetHeader>
          <SheetTitle>
            {editingCategory ? "Edit Category" : "Create New Category"}
          </SheetTitle>
          <SheetDescription>
            {editingCategory
              ? "Update category details"
              : "Add a new category to organize your items"}
          </SheetDescription>
        </SheetHeader>
        <div className="mt-6 flex-1">{formContent}</div>
      </div>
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
          {buttonLabel ||
            (editingCategory ? "Edit Category" : "Create Category")}
        </Button>
      </SheetTrigger>
      {sheetContent}
    </Sheet>
  );
}
