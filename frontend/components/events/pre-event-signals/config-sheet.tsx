// @ts-nocheck
import { useState } from "react";
import { Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";

function TagInput({ label, values, onChange, placeholder, hint }) {
  const [input, setInput] = useState("");
  const add = () => {
    const trimmed = input.trim();
    if (!trimmed || values.includes(trimmed)) return;
    onChange([...values, trimmed]);
    setInput("");
  };
  return (
    <div>
      <label className="block text-sm font-medium text-gray-900 mb-1">{label}</label>
      {hint && <p className="text-xs text-gray-500 mb-2">{hint}</p>}
      <div className="flex flex-wrap gap-2 mb-2">
        {values.map((value) => (
          <span
            key={value}
            className="inline-flex items-center gap-1 rounded-full bg-gray-100 px-3 py-1 text-sm"
          >
            {value}
            <button type="button" onClick={() => onChange(values.filter((v) => v !== value))}>
              <X className="h-3 w-3" />
            </button>
          </span>
        ))}
      </div>
      <div className="flex gap-2">
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), add())}
          placeholder={placeholder}
          className="flex-1 rounded-lg border border-gray-300 px-3 py-2 text-sm"
        />
        <Button type="button" variant="outline" size="sm" onClick={add}>
          <Plus className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
}

export function ConfigSheet({
  open,
  onOpenChange,
  configForm,
  setConfigForm,
  saving,
  onSave,
  onSaveEnable,
}) {
  const scheduleEnabled = Boolean(configForm.is_active);

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full sm:max-w-lg overflow-y-auto">
        <SheetHeader>
          <SheetTitle>Configure signal sources</SheetTitle>
          <SheetDescription>
            Set hashtags to scan. Scrapes are one-time by default — turn on scheduled
            monitoring only if you want recurring runs (uses credits).
          </SheetDescription>
        </SheetHeader>

        <div className="mt-6 space-y-8 pb-24">
          <section>
            <p className="text-xs font-semibold uppercase tracking-wide text-primary mb-3">
              Sources
            </p>
            <TagInput
              label="Hashtags"
              values={configForm.hashtags}
              onChange={(hashtags) => setConfigForm((f) => ({ ...f, hashtags }))}
              placeholder="#YourEvent2026"
              hint="Posts using these hashtags will be scanned for potential attendees."
            />
          </section>

          <section className="border-t pt-6">
            <p className="text-xs font-semibold uppercase tracking-wide text-primary mb-3">
              Settings
            </p>
            <div className="space-y-4">
              <label className="flex items-start gap-3 rounded-lg border border-gray-200 p-3 cursor-pointer">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={scheduleEnabled}
                  onChange={(e) =>
                    setConfigForm((f) => ({ ...f, is_active: e.target.checked }))
                  }
                />
                <span>
                  <span className="block text-sm font-medium text-gray-900">
                    Schedule recurring scrapes
                  </span>
                  <span className="block text-xs text-gray-500 mt-0.5">
                    Off by default. When on, scrapes run automatically until the event ends
                    and consume Apify credits each run.
                  </span>
                </span>
              </label>

              {scheduleEnabled ? (
                <div>
                  <label className="block text-sm font-medium text-gray-900 mb-1">
                    Scrape frequency
                  </label>
                  <select
                    value={configForm.scrape_frequency_hours}
                    onChange={(e) =>
                      setConfigForm((f) => ({
                        ...f,
                        scrape_frequency_hours: Number(e.target.value),
                      }))
                    }
                    className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                  >
                    <option value={6}>Every 6 hours</option>
                    <option value={12}>Every 12 hours</option>
                    <option value={24}>Every 24 hours</option>
                    <option value={48}>Every 48 hours</option>
                  </select>
                </div>
              ) : null}

              <div>
                <label className="block text-sm font-medium text-gray-900 mb-1">
                  Auto-dismiss ICP score below
                </label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={configForm.auto_dismiss_below_icp}
                  placeholder="Leave blank to review all"
                  onChange={(e) =>
                    setConfigForm((f) => ({
                      ...f,
                      auto_dismiss_below_icp: e.target.value,
                    }))
                  }
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                />
              </div>
            </div>
          </section>
        </div>

        <SheetFooter className="fixed bottom-0 right-0 w-full sm:max-w-lg border-t bg-background p-4 flex-row gap-2">
          <Button
            variant="outline"
            onClick={() => onSave(false)}
            disabled={saving}
          >
            Save (manual only)
          </Button>
          <Button onClick={() => onSaveEnable(true)} disabled={saving}>
            {scheduleEnabled ? "Save schedule" : "Save & schedule"}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
