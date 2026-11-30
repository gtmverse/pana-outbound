// @ts-nocheck
import { Info, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";

function EnrichInfoPopover() {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="inline-flex text-gray-400 hover:text-gray-600 align-middle"
          aria-label="What enrichment includes"
        >
          <Info className="h-4 w-4" />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-72 text-sm" align="start">
        <p className="font-medium text-gray-900 mb-2">What you&apos;ll get</p>
        <ul className="list-disc pl-4 space-y-1 text-gray-600">
          <li>Work email and phone where available</li>
          <li>Company, title, industry, and profile link</li>
          <li>Employee count, company size, revenue, and funding stage when available</li>
          <li>Post content and profile links in review tab</li>
          <li>You approve which enriched contacts become leads</li>
        </ul>
      </PopoverContent>
    </Popover>
  );
}

export function EnrichDialog({
  open,
  onOpenChange,
  count,
  creditsAvailable,
  onConfirm,
  confirming,
  singleName,
}) {
  const required = count;
  const enough = creditsAvailable >= required;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-primary" />
            {count === 1 && singleName
              ? `Enrich ${singleName}`
              : `Enrich ${count} signal${count !== 1 ? "s" : ""}`}
              <EnrichInfoPopover />
          </DialogTitle>
          <DialogDescription className="flex items-start gap-1.5 !mt-2">
            <span>
              Enriched contacts are sent to <strong>Enriched &amp; review</strong> for approval before being added as leads.
            </span>
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 py-1">
          <div className="rounded-lg border bg-gray-50 px-3 py-2.5 text-sm flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
            <span className="text-gray-600">
              <span className="font-medium text-gray-900">{required}</span> credit
              {required !== 1 ? "s" : ""} required
            </span>
            <span className="text-gray-600">
              <span
                className={
                  enough ? "font-medium text-green-700" : "font-medium text-red-600"
                }
              >
                {creditsAvailable}
              </span>{" "}
              available
            </span>
          </div>

          {!enough && (
            <p className="text-sm text-amber-700 bg-amber-50 rounded-md p-2">
              Not enough credits. Contact your admin to add enrichment credits.
            </p>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={onConfirm} disabled={confirming || !enough}>
            {confirming ? "Enriching…" : `Enrich ${count} signal${count !== 1 ? "s" : ""} →`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
