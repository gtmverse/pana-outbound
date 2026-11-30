import { Fragment, type ComponentType, type ReactNode } from "react";
import Link from "next/link";
import { ChevronDown, Loader2, Plus } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export type SplitActionItem = {
  label: ReactNode;
  icon: ComponentType<{ className?: string }>;
  onSelect: () => void;
  disabled?: boolean;
  loading?: boolean;
  separatorBefore?: boolean;
};

/** Top-bar primary action ("Add Lead") with its related actions in an attached dropdown. */
export function SplitActionButton({
  label,
  href,
  disabled,
  items,
}: {
  label: string;
  href: string;
  disabled?: boolean;
  items: SplitActionItem[];
}) {
  const main = (
    <Button size="sm" className="gap-1.5 rounded-r-none" disabled={disabled}>
      <Plus className="h-4 w-4" />
      {label}
    </Button>
  );

  return (
    <div className="inline-flex">
      {disabled ? main : <Link href={href}>{main}</Link>}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            size="sm"
            className="rounded-l-none border-l border-white/30 px-2"
            aria-label={`More ${label.toLowerCase()} options`}
          >
            <ChevronDown className="h-4 w-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          {items.map((item, i) => {
            const Icon = item.loading ? Loader2 : item.icon;
            return (
              <Fragment key={i}>
                {item.separatorBefore && <DropdownMenuSeparator />}
                <DropdownMenuItem disabled={item.disabled} onSelect={item.onSelect}>
                  <Icon className={`mr-2 h-4 w-4 text-gray-500${item.loading ? " animate-spin" : ""}`} />
                  {item.label}
                </DropdownMenuItem>
              </Fragment>
            );
          })}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
