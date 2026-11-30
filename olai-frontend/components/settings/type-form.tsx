// @ts-nocheck
import { useState, useEffect, useMemo } from "react";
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
import toast from "react-hot-toast";

interface TypeFormProps {
  editingType?: any;
  onSuccess?: (savedType?: any) => void;
  showButton?: boolean;
  buttonLabel?: string;
  workspaceId?: string;
  /** Applied to metadata when creating a type (e.g. event participation ownership). */
  createMetadata?: Record<string, unknown>;
  /** When provided, sheet is controlled by parent (no internal trigger button). */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

export default function TypeForm({
  editingType = null,
  onSuccess,
  showButton = true,
  buttonLabel = null,
  workspaceId: propWorkspaceId,
  createMetadata,
  open: controlledOpen,
  onOpenChange: controlledOnOpenChange,
}: TypeFormProps) {
  const [internalOpen, setInternalOpen] = useState(false);
  const isControlled = controlledOnOpenChange != null;
  const isSheetOpen = isControlled ? controlledOpen ?? false : internalOpen;
  const setSheetOpen = isControlled ? controlledOnOpenChange : setInternalOpen;
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [subtypeSearch, setSubtypeSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");

  // Get workspace_id from user data
  const { data: userData } = useSWR("user-profile", () => apiClient.getMe());
  const workspaceId = propWorkspaceId || userData?.active_workspace?.id;

  const { data: subtypes } = useSWR(
    workspaceId
      ? `/v1/${workspaceId}/types/subtypes/`
      : null,
    (url) => apiClient.fetch(url),
  );

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(subtypeSearch);
    }, 250);

    return () => clearTimeout(timer);
  }, [subtypeSearch]);

  const filteredSubtypes = useMemo(() => {
    if (!subtypes?.results) return [];

    const search = debouncedSearch.trim().toLowerCase();

    if (!search) return subtypes.results;

    return subtypes.results.filter((subtype) => {
      return (
        subtype.name?.toLowerCase().includes(search) ||
        subtype.description?.toLowerCase().includes(search)
      );
    });
  }, [subtypes, debouncedSearch]);

  const [formData, setFormData] = useState({
    name: editingType?.name || "",
    description: editingType?.description || "",
    subtypes: editingType?.subtypes || [],
  });

  const handleSubmit = async (e) => {
    e.preventDefault();

    setIsSubmitting(true);
    try {
      const url = editingType
        ? `/v1/${workspaceId}/types/${editingType.type_id}/`
        : `/v1/${workspaceId}/types/`;
      const method = editingType ? "PUT" : "POST";

      const payload = {
        name: formData.name,
        description: formData.description,
        subtypes: formData.subtypes,
        ...(editingType || !createMetadata
          ? {}
          : { metadata: createMetadata }),
      };

      const savedType = await apiClient.fetch(url, {
        method,
        body: JSON.stringify(payload),
      });

      toast.success(
        editingType ? "Type updated successfully" : "Type created successfully"
      );

      setSheetOpen(false);
      setFormData({ name: "", description: "", subtypes: [] });
      mutate(`/v1/${workspaceId}/types/`);

      if (onSuccess) {
        onSuccess(savedType);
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
      name: editingType?.name || "",
      description: editingType?.description || "",
      subtypes: editingType?.subtypes || [],
    });
  };

  // Form content
  const formContent = (
    <form onSubmit={handleSubmit} className="space-y-6">
      <div className="space-y-2">
        <Label htmlFor="name">Type Name</Label>
        <Input
          id="name"
          placeholder="e.g. Conference, Workshop, Webinar"
          value={formData.name}
          onChange={(e) => setFormData({ ...formData, name: e.target.value })}
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="description">Description (Optional)</Label>
        <textarea
          id="description"
          className="flex min-h-[80px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
          placeholder="Describe what this type is for..."
          value={formData.description}
          onChange={(e) =>
            setFormData({ ...formData, description: e.target.value })
          }
        />
      </div>
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <Label>Select Sub Types</Label>

          {formData.subtypes.length > 0 && (
            <span className="text-xs text-muted-foreground">
              {formData.subtypes.length} selected
            </span>
          )}
        </div>

        <div className="relative">
          <Input
            placeholder="Search sub types..."
            value={subtypeSearch}
            onChange={(e) => setSubtypeSearch(e.target.value)}
            className="pr-8"
          />

          {subtypeSearch && (
            <button
              type="button"
              onClick={() => setSubtypeSearch("")}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
            >
              ✕
            </button>
          )}
        </div>

        {formData.subtypes.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {formData.subtypes.map((selectedId) => {
              const subtype = subtypes?.results?.find(
                (s) => s.subtype_id === selectedId,
              );

              if (!subtype) return null;

              return (
                <div
                  key={selectedId}
                  className="flex items-center gap-1 rounded-full bg-primary/10 px-3 py-1 text-xs"
                >
                  <span>{subtype.name}</span>

                  <button
                    type="button"
                    onClick={() => {
                      setFormData({
                        ...formData,
                        subtypes: formData.subtypes.filter(
                          (id) => id !== selectedId,
                        ),
                      });
                    }}
                    className="text-muted-foreground hover:text-foreground"
                  >
                    ✕
                  </button>
                </div>
              );
            })}
          </div>
        )}

        <div className="max-h-64 overflow-y-auto rounded-md border">
          {filteredSubtypes.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-10 text-sm text-muted-foreground">
              <p>No matching sub types</p>
            </div>
          ) : (
            <div className="divide-y">
              {filteredSubtypes.map((subtype) => {
                const checked = formData.subtypes.includes(
                  subtype.subtype_id,
                );

                return (
                  <label
                    key={subtype.subtype_id}
                    className="flex items-center gap-3 p-3 cursor-pointer hover:bg-muted/50 transition-colors"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) => {
                        if (e.target.checked) {
                          setFormData({
                            ...formData,
                            subtypes: [
                              ...formData.subtypes,
                              subtype.subtype_id,
                            ],
                          });
                        } else {
                          setFormData({
                            ...formData,
                            subtypes: formData.subtypes.filter(
                              (id) => id !== subtype.subtype_id,
                            ),
                          });
                        }
                      }}
                    />

                    <span className="text-sm leading-tight">{subtype.name}</span>
                  </label>
                );
              })}
            </div>
          )}
        </div>
      </div>
      <div className="flex gap-2 justify-end mt-6">
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting
            ? editingType
              ? "Updating..."
              : "Creating..."
            : editingType
              ? "Update Type"
              : "Create Type"}
        </Button>
      </div>
    </form >
  );

  const sheetContent = (
    <SheetContent>
      <SheetHeader>
        <SheetTitle>
          {editingType ? "Edit Type" : "Create New Type"}
        </SheetTitle>
        <SheetDescription>
          {editingType
            ? "Update type details"
            : "Add a new type to categorize your events"}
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
          {buttonLabel || (editingType ? "Edit Type" : "Create Type")}
        </Button>
      </SheetTrigger>
      {sheetContent}
    </Sheet>
  );
}
