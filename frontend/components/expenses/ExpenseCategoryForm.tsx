// @ts-nocheck
"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import expenseService from "@/lib/expenseService";
import { Loader2 } from "lucide-react";
import { toast } from "react-hot-toast";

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
  { name: "Gray", value: "#6B7280" },
];

interface ExpenseCategoryFormProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workspaceId: string;
  onSuccess?: (category?: { id: string; name: string; color?: string }) => void;
}

export default function ExpenseCategoryForm({
  open,
  onOpenChange,
  workspaceId,
  onSuccess,
}: ExpenseCategoryFormProps) {
  const [saving, setSaving] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [color, setColor] = useState(COLORS[0].value);

  const reset = () => {
    setName("");
    setDescription("");
    setColor(COLORS[0].value);
  };

  const handleCreate = async (e?: React.SyntheticEvent) => {
    // Sheet content is portaled, but React still bubbles through the parent
    // expense <form> tree — stop that so Create Category does not save the expense.
    e?.preventDefault?.();
    e?.stopPropagation?.();

    if (!name?.trim()) {
      toast.error("Enter category name");
      return;
    }
    if (!workspaceId) {
      toast.error("No workspace");
      return;
    }
    setSaving(true);
    try {
      const created = await expenseService.createExpenseCategory(workspaceId, {
        name: name.trim(),
        description: description.trim() || undefined,
        color: color || undefined,
      });
      toast.success("Category created");
      onOpenChange(false);
      reset();
      onSuccess?.(created);
    } catch (err: any) {
      toast.error(err?.message || "Failed to create category");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        className="overflow-y-auto"
        onKeyDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
      >
        <SheetHeader>
          <SheetTitle>Create expense category</SheetTitle>
          <SheetDescription>
            Add a category to organize expenses (e.g. Travel, Catering, Venue).
          </SheetDescription>
        </SheetHeader>
        {/*
          Use a div (not nested <form>) so Enter / Create never submit a parent
          expense form via React event bubbling through the portal.
        */}
        <div className="mt-6 space-y-5">
          <div className="space-y-2">
            <Label htmlFor="cat-name">
              Name <span className="text-red-500">*</span>
            </Label>
            <Input
              id="cat-name"
              placeholder="e.g. Travel, Catering"
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  e.stopPropagation();
                  void handleCreate(e);
                }
              }}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="cat-desc">Description</Label>
            <Textarea
              id="cat-desc"
              className="min-h-[80px] resize-none"
              placeholder="Description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label>Color</Label>
            <div className="grid grid-cols-6 gap-2">
              {COLORS.map((c) => (
                <button
                  key={c.value}
                  type="button"
                  className={`h-8 w-8 rounded-full border-2 transition-all ${
                    color === c.value
                      ? "border-foreground ring-2 ring-offset-2"
                      : "border-transparent hover:scale-105"
                  }`}
                  style={{ backgroundColor: c.value }}
                  onClick={() => setColor(c.value)}
                  title={c.name}
                />
              ))}
            </div>
          </div>
          <div className="flex gap-2 justify-end pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={saving}
              className="bg-primary hover:bg-primary/90"
              onClick={(e) => void handleCreate(e)}
            >
              {saving ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" /> Creating...
                </>
              ) : (
                "Create Category"
              )}
            </Button>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
