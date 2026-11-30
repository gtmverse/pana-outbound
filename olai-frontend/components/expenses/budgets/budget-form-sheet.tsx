"use client";

import { useState, useEffect, useMemo } from "react";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CurrencyInput } from "@/components/ui/currency-input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ButtonLoader } from "@/components/ui/loader";
import expenseService from "@/lib/expenseService";
import { getCurrencySymbol } from "@/lib/currencyDisplay";
import { toast } from "react-hot-toast";

function isNestedPickerTarget(target: EventTarget | null) {
  if (!(target instanceof Element)) return false;
  return Boolean(
    target.closest("[data-radix-popper-content-wrapper]") ||
      target.closest("[data-radix-select-content]") ||
      target.closest("[data-radix-popover-content]"),
  );
}

export interface BudgetFormSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workspaceId: string | undefined;
  events: any[];
  eventIdsWithBudget: Set<string>;
  editingBudget?: any;
  /** When true, open as read-only until user clicks Edit (same layout as create). */
  initialViewOnly?: boolean;
  onSuccess?: (budget: any) => void;
  currency?: string;
}

export default function BudgetFormSheet({
  open,
  onOpenChange,
  workspaceId,
  events,
  eventIdsWithBudget,
  editingBudget,
  initialViewOnly = false,
  onSuccess,
  currency = "USD",
}: BudgetFormSheetProps) {
  const [isSaving, setIsSaving] = useState(false);
  const [editUnlocked, setEditUnlocked] = useState(false);
  const [formTitle, setFormTitle] = useState("");
  const [formDescription, setFormDescription] = useState("");
  const [selectedEventId, setSelectedEventId] = useState("");
  const [totalBudget, setTotalBudget] = useState("");
  /** Snapshot when entering edit mode — used to detect dirty state for Save. */
  const [editBaseline, setEditBaseline] = useState<{
    title: string;
    description: string;
    total: string;
  } | null>(null);

  const sym = getCurrencySymbol(currency) || currency;

  const linkedIdsNormalized = useMemo(
    () => new Set([...eventIdsWithBudget].map((id) => String(id))),
    [eventIdsWithBudget],
  );

  const availableEvents = useMemo(() => {
    const list = Array.isArray(events) ? events : [];
    const editingEventId =
      editingBudget?.event != null && editingBudget.event !== ""
        ? String(editingBudget.event)
        : null;
    return list.filter((e) => {
      if (e == null || e.id == null) return false;
      const eid = String(e.id);
      if (editingEventId && eid === editingEventId) return true;
      return !linkedIdsNormalized.has(eid);
    });
  }, [events, linkedIdsNormalized, editingBudget]);

  useEffect(() => {
    if (open) {
      setEditUnlocked(!initialViewOnly);
      if (editingBudget) {
        const title = editingBudget.title || "";
        const description = editingBudget.description || "";
        const total = String(editingBudget.total_budget ?? "0");
        setFormTitle(title);
        setFormDescription(description);
        setSelectedEventId(editingBudget.event || "");
        setTotalBudget(total);
        setEditBaseline({ title, description, total });
      } else {
        setFormTitle("");
        setFormDescription("");
        setSelectedEventId("");
        setTotalBudget("");
        setEditBaseline(null);
      }
    } else {
      setEditBaseline(null);
    }
  }, [open, editingBudget, initialViewOnly]);

  const handleEventSelect = (eventId: string) => {
    setSelectedEventId(eventId);
    const ev = availableEvents.find((e) => e.id === eventId);
    if (!editingBudget) {
      setTotalBudget(ev?.allocated_budget ? String(ev.allocated_budget) : "");
    }
  };

  const isViewOnly = !!editingBudget && initialViewOnly && !editUnlocked;

  const hasEditChanges = useMemo(() => {
    if (!editingBudget || isViewOnly) return true;
    if (!editBaseline) return false;
    if ((formTitle || "") !== (editBaseline.title || "")) return true;
    if ((formDescription || "") !== (editBaseline.description || "")) return true;
    const a = Number(totalBudget);
    const b = Number(editBaseline.total);
    if (Number.isFinite(a) && Number.isFinite(b) && a !== b) return true;
    if (!Number.isFinite(a) || !Number.isFinite(b)) {
      return String(totalBudget).trim() !== String(editBaseline.total).trim();
    }
    return false;
  }, [
    editingBudget,
    isViewOnly,
    editBaseline,
    formTitle,
    formDescription,
    totalBudget,
  ]);

  const handleSave = async () => {
    if (!workspaceId) return;
    if (!selectedEventId) return toast.error("Please select an event");
    if (!totalBudget || Number(totalBudget) <= 0)
      return toast.error("Enter a valid budget amount");

    const payload = {
      event: selectedEventId,
      title: formTitle,
      description: formDescription,
      total_budget: Number(totalBudget),
      currency,
      category_allocations: {},
    };

    try {
      setIsSaving(true);
      let result;
      if (editingBudget) {
        result = await expenseService.updateBudget(
          workspaceId,
          editingBudget.id,
          payload,
        );
        toast.success("Budget updated!");
      } else {
        result = await expenseService.createBudget(workspaceId, payload);
        toast.success("Budget created!");
      }
      onOpenChange(false);
      onSuccess?.(result);
    } catch (e: any) {
      toast.error(e?.message || "Failed to save budget");
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="flex h-full max-h-[100dvh] w-full flex-col gap-0 overflow-hidden border-l border-gray-200 bg-white p-0 sm:max-w-[420px]"
        onInteractOutside={(event) => {
          if (isNestedPickerTarget(event.target)) {
            event.preventDefault();
          }
        }}
      >
        <SheetHeader className="shrink-0 space-y-1 border-b border-gray-100 px-6 pb-4 pt-6 pr-12 text-left">
          <SheetTitle className="text-lg font-semibold tracking-tight text-gray-900">
            {editingBudget
              ? isViewOnly
                ? "Budget details"
                : "Edit budget"
              : "Create budget"}
          </SheetTitle>
          <SheetDescription className="text-sm leading-relaxed text-gray-500">
            {editingBudget
              ? isViewOnly
                ? "Review this budget. Click Edit to make changes."
                : "Update the title, description, or total for this budget."
              : "Choose an event and set a spending limit. You can refine categories later."}
          </SheetDescription>
        </SheetHeader>

        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
          <div className="space-y-5">
            <div className="space-y-2">
              <Label
                htmlFor="budget-title"
                className="text-sm font-medium text-gray-700"
              >
                Budget title
              </Label>
              <Input
                id="budget-title"
                placeholder="e.g. Q4 marketing summit"
                value={formTitle}
                onChange={(e) => setFormTitle(e.target.value)}
                readOnly={isViewOnly}
                disabled={isViewOnly}
                className="h-10 rounded-lg border-gray-200 bg-white text-sm focus-visible:ring-primary/25 focus-visible:ring-offset-0 read-only:bg-gray-50"
              />
            </div>

            <div className="space-y-2">
              <Label
                htmlFor="budget-description"
                className="text-sm font-medium text-gray-700"
              >
                Description
              </Label>
              <Textarea
                id="budget-description"
                placeholder="Purpose, scope, or notes for your team…"
                value={formDescription}
                onChange={(e) => setFormDescription(e.target.value)}
                readOnly={isViewOnly}
                disabled={isViewOnly}
                rows={3}
                className="min-h-[88px] resize-none rounded-lg border-gray-200 text-sm focus-visible:ring-primary/25 focus-visible:ring-offset-0 read-only:bg-gray-50"
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label className="text-sm font-medium text-gray-700">
                  Linked event
                </Label>
                <Select
                  value={selectedEventId}
                  onValueChange={handleEventSelect}
                  disabled={!!editingBudget || isViewOnly}
                >
                  <SelectTrigger className="h-10 rounded-lg border-gray-200 bg-white text-sm focus:ring-primary/20 disabled:opacity-100">
                    <SelectValue placeholder="Select an event" />
                  </SelectTrigger>
                  <SelectContent>
                    {availableEvents.length === 0 ? (
                      <div className="px-2 py-3 text-center text-xs text-gray-500">
                        No events available to link.
                      </div>
                    ) : (
                      availableEvents.map((ev) => (
                        <SelectItem key={ev.id} value={ev.id}>
                          {ev.name}
                        </SelectItem>
                      ))
                    )}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label
                  htmlFor="budget-total"
                  className="text-sm font-medium text-gray-700"
                >
                  Total limit ({currency})
                </Label>
                <CurrencyInput
                  id="budget-total"
                  symbol={sym}
                  placeholder="0.00"
                  value={totalBudget}
                  onValueChange={setTotalBudget}
                  readOnly={isViewOnly}
                  disabled={isViewOnly}
                />
              </div>
            </div>
          </div>
        </div>

        <div className="shrink-0 border-t border-gray-100 bg-gray-50/80 p-2">
          {isViewOnly ? (
            <div className="flex justify-end gap-2 sm:flex-row sm:justify-end">
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
                className="h-10 w-full border-gray-200 bg-white text-sm font-medium text-gray-700 sm:w-auto sm:min-w-[100px]"
              >
                Close
              </Button>
              <Button
                type="button"
                onClick={() => setEditUnlocked(true)}
                className="h-10 w-full bg-primary text-sm font-semibold text-white hover:bg-primary/90 sm:w-auto sm:min-w-[160px]"
              >
                Edit
              </Button>
            </div>
          ) : (
            <div className="flex  gap-2 sm:flex-row sm:justify-end">
              <Button
                type="button"
                variant="outline"
                disabled={isSaving}
                onClick={() => onOpenChange(false)}
                className="h-10 w-full border-gray-200 bg-white text-sm font-medium text-gray-700 sm:w-auto sm:min-w-[100px]"
              >
                Cancel
              </Button>
              <Button
                type="button"
                onClick={handleSave}
                disabled={
                  isSaving ||
                  (!!editingBudget && !isViewOnly && !hasEditChanges)
                }
                className="h-10 w-full bg-primary text-sm font-semibold text-white hover:bg-primary/90 disabled:opacity-50 sm:w-auto sm:min-w-[160px]"
              >
                {isSaving ? (
                  <>
                    <ButtonLoader className="mr-2" />
                    Saving…
                  </>
                ) : editingBudget ? (
                  "Save changes"
                ) : (
                  "Create budget"
                )}
              </Button>
            </div>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
