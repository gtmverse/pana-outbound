import type { LucideIcon } from "lucide-react";
import { Copy, Sparkles } from "lucide-react";
import { TableCell } from "@/components/ui/table";
import { ButtonLoader } from "@/components/ui/loader";
import { copyTextToClipboard } from "@/lib/copyToClipboard";
import { cn } from "@/lib/utils";

export function LeadCopyableContactCell({
  value,
  icon: Icon,
  copyLabel,
  emptyDisplay = "—",
  onEnrich,
  canEnrich = false,
  enriching = false,
  enrichDisabled = false,
  enrichPending = false,
  href,
  displayValue,
}: {
  colId?: string;
  value: string | null | undefined;
  icon: LucideIcon;
  copyLabel: string;
  emptyDisplay?: string;
  onEnrich?: () => void;
  canEnrich?: boolean;
  enriching?: boolean;
  enrichDisabled?: boolean;
  enrichPending?: boolean;
  /** Opens in a new tab when set (e.g. a LinkedIn profile). */
  href?: string | null;
  /** Shorter text to show instead of the raw value; copy still uses the full value. */
  displayValue?: string | null;
}) {
  const trimmed = value?.trim();

  if (!trimmed) {
    if (canEnrich && onEnrich) {
      return (
        <TableCell
          className="whitespace-nowrap text-gray-700"
          onClick={(e) => e.stopPropagation()}
        >
          {enrichPending && !enriching ? (
            <span className="inline-flex items-center gap-1.5 text-xs text-gray-500">
              <ButtonLoader />
              Finding…
            </span>
          ) : (
            <button
              type="button"
              onClick={() => onEnrich()}
              disabled={enriching || enrichDisabled}
              title={
                enrichDisabled
                  ? "Add a name, company, LinkedIn URL, or email first"
                  : `Find ${copyLabel.toLowerCase()}`
              }
              className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-primary/25 bg-primary/10 px-2 text-xs font-medium text-primary transition-colors hover:bg-primary/15 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {enriching ? (
                <ButtonLoader />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              {enriching ? "Enriching" : "Enrich"}
            </button>
          )}
        </TableCell>
      );
    }

    return (
      <TableCell className="whitespace-nowrap text-gray-700">
        {emptyDisplay}
      </TableCell>
    );
  }

  return (
    <TableCell
      className="whitespace-nowrap text-gray-700 group/copy"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="flex items-center gap-2 min-w-0 max-w-[14rem]">
        <Icon className="h-4 w-4 shrink-0 text-gray-400" />
        {href ? (
          <a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            title={trimmed}
            className="truncate min-w-0 text-gray-700 hover:text-primary hover:underline"
          >
            {displayValue || trimmed}
          </a>
        ) : (
          <span className="truncate min-w-0">{displayValue || trimmed}</span>
        )}
        <button
          type="button"
          className={cn(
            "shrink-0 rounded p-0.5 text-gray-400 transition-opacity",
            "opacity-0 group-hover/copy:opacity-100 hover:bg-gray-100 hover:text-gray-700",
            "focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40",
          )}
          aria-label={`Copy ${copyLabel}`}
          onClick={() => void copyTextToClipboard(trimmed, `${copyLabel} copied`)}
        >
          <Copy className="h-3.5 w-3.5" />
        </button>
      </div>
    </TableCell>
  );
}
