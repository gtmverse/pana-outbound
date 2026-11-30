import { useEffect, useState, type FormEvent } from "react";
import { Trash2 } from "lucide-react";
import toast from "react-hot-toast";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { getCurrencyEnglishName, getCurrencySymbol } from "@/lib/currencyDisplay";
import {
  createIndividualExpense,
  deleteIndividualExpense,
  updateIndividualExpense,
  uploadIndividualExpenseBill,
  type IndividualExpense,
} from "@/lib/individualExpenses";

type LineDraft = { description: string; quantity: string; unit_price: string };

type Props = {
  open: boolean;
  workspaceId: string;
  expense: IndividualExpense | null;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
};

const EMPTY_LINE: LineDraft = { description: "", quantity: "1", unit_price: "" };

const LINE_GRID =
  "grid grid-cols-[minmax(0,1fr)_4.25rem_7.5rem_6.5rem_2.5rem] items-end gap-2";

function lineAmount(line: LineDraft) {
  const quantity = Number(line.quantity);
  const price = Number(line.unit_price);
  if (!Number.isFinite(quantity) || !Number.isFinite(price)) return 0;
  return Math.round(quantity * price * 100) / 100;
}

const EXPENSE_CURRENCIES = [
  "USD",
  "EUR",
  "GBP",
  "INR",
  "AED",
  "SGD",
  "AUD",
  "CAD",
  "JPY",
  "CNY",
  "CHF",
  "HKD",
  "NZD",
  "SAR",
  "QAR",
  "MYR",
  "THB",
  "IDR",
  "PHP",
  "KRW",
  "ZAR",
  "BRL",
  "MXN",
  "SEK",
  "NOK",
  "DKK",
  "TRY",
];

function currencyLabel(code: string) {
  const normalized = code.toUpperCase();
  const symbol = getCurrencySymbol(normalized);
  const name = getCurrencyEnglishName(normalized);
  const symbolPart = symbol && symbol !== normalized ? `${symbol}  ` : "";
  return name ? `${symbolPart}${normalized} — ${name}` : `${symbolPart}${normalized}`;
}

export function IndividualExpenseForm({
  open,
  workspaceId,
  expense,
  onOpenChange,
  onSaved,
}: Props) {
  const [title, setTitle] = useState("");
  const [spentOn, setSpentOn] = useState("");
  const [currency, setCurrency] = useState("USD");
  const [category, setCategory] = useState("");
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<LineDraft[]>([{ ...EMPTY_LINE }]);
  const [billUrl, setBillUrl] = useState("");
  const [billName, setBillName] = useState("");
  const [billType, setBillType] = useState("");
  const [billFile, setBillFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setTitle(expense?.title || "");
    setSpentOn(expense?.spent_on || new Date().toISOString().slice(0, 10));
    setCurrency(expense?.currency || "USD");
    setCategory(expense?.category || "");
    setNotes(expense?.notes || "");
    setLines(
      expense?.line_items?.length
        ? expense.line_items.map((item) => ({
            description: item.description,
            quantity: item.quantity || "1",
            unit_price: item.unit_price || item.amount,
          }))
        : [{ ...EMPTY_LINE }],
    );
    setBillUrl(expense?.bill_file_url || "");
    setBillName(expense?.bill_file_name || "");
    setBillType(expense?.bill_content_type || "");
    setBillFile(null);
  }, [open, expense]);

  function updateLine(index: number, patch: Partial<LineDraft>) {
    setLines((current) =>
      current.map((line, lineIndex) => (lineIndex === index ? { ...line, ...patch } : line)),
    );
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!title.trim() || !spentOn) {
      toast.error("Title and date are required");
      return;
    }
    const lineItems = lines
      .map((line) => {
        const amount = lineAmount(line);
        return {
          description: line.description.trim(),
          quantity: line.quantity.trim() || "1",
          unit_price: line.unit_price.trim(),
          amount: amount.toFixed(2),
        };
      })
      .filter((line) => line.description || line.unit_price);
    if (!lineItems.length || lineItems.some((line) => line.unit_price === "" || Number(line.quantity) <= 0)) {
      toast.error("Each line needs a quantity and a unit price");
      return;
    }

    setSaving(true);
    try {
      let bill = {
        bill_file_url: billUrl,
        bill_file_name: billName,
        bill_content_type: billType,
      };
      if (billFile) {
        bill = await uploadIndividualExpenseBill(workspaceId, billFile);
      }
      const body = {
        title: title.trim(),
        spent_on: spentOn,
        currency: currency.trim() || "USD",
        category: category.trim(),
        notes: notes.trim(),
        line_items: lineItems,
        ...bill,
      };
      if (expense) {
        await updateIndividualExpense(workspaceId, expense.id, body);
        toast.success("Expense updated");
      } else {
        await createIndividualExpense(workspaceId, body);
        toast.success("Expense added");
      }
      onOpenChange(false);
      onSaved();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save expense");
    } finally {
      setSaving(false);
    }
  }

  async function onDelete() {
    if (!expense) return;
    setSaving(true);
    try {
      await deleteIndividualExpense(workspaceId, expense.id);
      toast.success("Expense deleted");
      onOpenChange(false);
      onSaved();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not delete expense");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        aria-describedby={undefined}
        className="flex w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl"
      >
        <SheetHeader className="border-b px-6 py-4 pr-12 text-left">
          <SheetTitle>{expense ? "Edit expense" : "New expense"}</SheetTitle>
        </SheetHeader>
        <form className="flex min-h-0 flex-1 flex-col" onSubmit={onSubmit}>
          <div className="grid flex-1 gap-4 overflow-y-auto px-6 py-4">
          <div className="grid gap-2">
            <Label htmlFor="expense-title">Title</Label>
            <Input
              id="expense-title"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              required
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-2">
              <Label htmlFor="expense-date">Date</Label>
              <Input
                id="expense-date"
                type="date"
                value={spentOn}
                onChange={(event) => setSpentOn(event.target.value)}
                required
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="expense-currency">Currency</Label>
              <Select value={currency || "USD"} onValueChange={setCurrency}>
                <SelectTrigger id="expense-currency">
                  <SelectValue placeholder="Currency" />
                </SelectTrigger>
                <SelectContent className="z-[200]">
                  {(EXPENSE_CURRENCIES.includes(currency)
                    ? EXPENSE_CURRENCIES
                    : [currency || "USD", ...EXPENSE_CURRENCIES]
                  ).map((code) => (
                    <SelectItem key={code} value={code}>
                      {currencyLabel(code)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="expense-category">Category</Label>
              <Input
                id="expense-category"
                value={category}
                placeholder="Meals, travel…"
                onChange={(event) => setCategory(event.target.value)}
              />
            </div>
          </div>
          <div className="grid gap-2">
            <div className="flex items-center justify-between">
              <Label>Line items</Label>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setLines((current) => [...current, { ...EMPTY_LINE }])}
              >
                Add line
              </Button>
            </div>
            <div className="grid gap-2">
              <div className={`${LINE_GRID} text-xs font-medium text-gray-500`}>
                <span className="pb-1">Description</span>
                <span className="pb-1">Qty</span>
                <span className="pb-1">Unit price</span>
                <span className="pb-1 text-right">Amount</span>
                <span />
              </div>
              {lines.map((line, index) => {
                const amount = lineAmount(line);
                const symbol = getCurrencySymbol(currency) || currency;
                return (
                  <div key={index} className={LINE_GRID}>
                    <Input
                      aria-label={`Line ${index + 1} description`}
                      value={line.description}
                      placeholder="Description"
                      onChange={(event) => updateLine(index, { description: event.target.value })}
                    />
                    <Input
                      aria-label={`Line ${index + 1} quantity`}
                      value={line.quantity}
                      inputMode="decimal"
                      placeholder="1"
                      onChange={(event) => updateLine(index, { quantity: event.target.value })}
                    />
                    <div className="relative">
                      <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-sm text-gray-500">
                        {symbol}
                      </span>
                      <Input
                        aria-label={`Line ${index + 1} unit price`}
                        className="pl-6"
                        value={line.unit_price}
                        inputMode="decimal"
                        placeholder="0.00"
                        onChange={(event) => updateLine(index, { unit_price: event.target.value })}
                      />
                    </div>
                    <div className="flex h-10 items-center justify-end rounded-md border border-input bg-gray-50 px-2 text-sm text-gray-900">
                      {symbol}
                      {amount.toFixed(2)}
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-10 w-10 text-gray-500"
                      aria-label="Delete line"
                      disabled={lines.length === 1}
                      onClick={() =>
                        setLines((current) => current.filter((_, lineIndex) => lineIndex !== index))
                      }
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                );
              })}
            </div>
            <div className="flex items-center justify-between border-t pt-3 text-sm">
              <span className="font-medium text-gray-700">Total</span>
              <span className="text-base font-semibold text-gray-900">
                {getCurrencySymbol(currency) || currency}
                {lines.reduce((sum, line) => sum + lineAmount(line), 0).toFixed(2)}
              </span>
            </div>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="expense-bill">Bill</Label>
            <Input
              id="expense-bill"
              type="file"
              accept="image/*,application/pdf"
              onChange={(event) => setBillFile(event.target.files?.[0] || null)}
            />
            {billName || billUrl ? (
              <div className="flex items-center justify-between gap-3 text-sm text-gray-600">
                <span className="truncate">{billFile?.name || billName || "Bill attached"}</span>
                <button
                  type="button"
                  className="shrink-0 text-gray-500 underline"
                  onClick={() => {
                    setBillFile(null);
                    setBillUrl("");
                    setBillName("");
                    setBillType("");
                  }}
                >
                  Remove bill
                </button>
              </div>
            ) : null}
          </div>
          <div className="grid gap-2">
            <Label htmlFor="expense-notes">Notes</Label>
            <Textarea
              id="expense-notes"
              value={notes}
              rows={3}
              onChange={(event) => setNotes(event.target.value)}
            />
          </div>
          </div>
          <SheetFooter className="gap-2 border-t px-6 py-4 sm:justify-between">
            {expense ? (
              <Button type="button" variant="outline" onClick={onDelete} disabled={saving}>
                Delete
              </Button>
            ) : (
              <span />
            )}
            <Button type="submit" disabled={saving}>
              {saving ? "Saving…" : expense ? "Save changes" : "Add expense"}
            </Button>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  );
}
