// @ts-nocheck
import { useState, useMemo } from "react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import expenseService from "@/lib/expenseService";
import { getCurrencySymbol } from "@/lib/currencyDisplay";
import toast from "react-hot-toast";
import {
  BudgetFormSection,
  BUDGET_FORM_LABEL_CLASS,
  budgetFormInputClass,
} from "@/components/expenses/budgets/budget-form-ui";
import { cn } from "@/lib/utils";

export default function BudgetForm({
  workspaceId,
  events,
  eventIdsWithBudget,
  currency = "USD",
  onSuccess,
  formId = "budget-form-inner",
  onSavingChange,
}: {
  workspaceId: string;
  events: any[];
  eventIdsWithBudget: Set<string>;
  currency?: string;
  onSuccess: (budget: any) => void;
  formId?: string;
  onSavingChange?: (saving: boolean) => void;
}) {
  const [isSaving, setIsSaving] = useState(false);
  const [formTitle, setFormTitle] = useState("");
  const [formDescription, setFormDescription] = useState("");
  const [selectedEventId, setSelectedEventId] = useState("");
  const [totalBudget, setTotalBudget] = useState("");

  const sym = getCurrencySymbol(currency) || currency;

  const linkedIds = useMemo(
    () => new Set([...eventIdsWithBudget].map((id) => String(id))),
    [eventIdsWithBudget],
  );

  const availableEvents = useMemo(() => {
    const list = Array.isArray(events) ? events : [];
    return list.filter(
      (e) => e?.id != null && !linkedIds.has(String(e.id)),
    );
  }, [events, linkedIds]);

  const handleEventSelect = (eventId: string) => {
    setSelectedEventId(eventId);
    const ev = availableEvents.find((e) => String(e.id) === eventId);
    if (ev?.allocated_budget) {
      setTotalBudget(String(ev.allocated_budget));
    }
    if (!formTitle && ev?.name) {
      setFormTitle(`${ev.name} budget`);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEventId) {
      toast.error("Select an event");
      return;
    }
    const amount = Number(totalBudget);
    if (!amount || amount <= 0) {
      toast.error("Enter a valid budget amount");
      return;
    }

    try {
      setIsSaving(true);
      onSavingChange?.(true);
      const result = await expenseService.createBudget(workspaceId, {
        event: selectedEventId,
        title: formTitle.trim(),
        description: formDescription.trim(),
        total_budget: amount,
        currency,
        category_allocations: {},
      });
      toast.success("Budget created");
      onSuccess(result);
    } catch (err: any) {
      toast.error(err?.message || "Failed to create budget");
    } finally {
      setIsSaving(false);
      onSavingChange?.(false);
    }
  };

  return (
    <form id={formId} onSubmit={handleSubmit} className="space-y-6">
      <BudgetFormSection title="Event">
        <div>
          <label htmlFor="budget-event" className={BUDGET_FORM_LABEL_CLASS}>
            Linked event <span className="text-red-500">*</span>
          </label>
          <Select value={selectedEventId} onValueChange={handleEventSelect}>
            <SelectTrigger
              id="budget-event"
              className={cn(budgetFormInputClass(), "h-9")}
            >
              <SelectValue placeholder="Select an event" />
            </SelectTrigger>
            <SelectContent>
              {availableEvents.length === 0 ? (
                <div className="px-2 py-3 text-center text-xs text-gray-500">
                  All events already have a budget
                </div>
              ) : (
                availableEvents.map((ev) => (
                  <SelectItem key={ev.id} value={String(ev.id)}>
                    {ev.name}
                  </SelectItem>
                ))
              )}
            </SelectContent>
          </Select>
        </div>
      </BudgetFormSection>

      <BudgetFormSection title="Budget details">
        <div>
          <label htmlFor="budget-title" className={BUDGET_FORM_LABEL_CLASS}>
            Title
          </label>
          <input
            id="budget-title"
            type="text"
            placeholder="e.g. Q4 summit budget"
            value={formTitle}
            onChange={(e) => setFormTitle(e.target.value)}
            className={budgetFormInputClass()}
          />
        </div>

        <div>
          <label htmlFor="budget-description" className={BUDGET_FORM_LABEL_CLASS}>
            Description
          </label>
          <textarea
            id="budget-description"
            placeholder="Purpose or notes for your team…"
            value={formDescription}
            onChange={(e) => setFormDescription(e.target.value)}
            rows={3}
            className={cn(
              budgetFormInputClass(),
              "min-h-[88px] resize-none py-2",
            )}
          />
        </div>
      </BudgetFormSection>

      <BudgetFormSection title="Amount">
        <div>
          <label htmlFor="budget-total" className={BUDGET_FORM_LABEL_CLASS}>
            Total budget ({currency}) <span className="text-red-500">*</span>
          </label>
          <div className="relative">
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-gray-500">
              {sym}
            </span>
            <input
              id="budget-total"
              type="number"
              min="0"
              step="0.01"
              placeholder="0.00"
              value={totalBudget}
              onChange={(e) => setTotalBudget(e.target.value)}
              className={cn(budgetFormInputClass(), "pl-8 tabular-nums")}
            />
          </div>
        </div>
      </BudgetFormSection>
    </form>
  );
}
