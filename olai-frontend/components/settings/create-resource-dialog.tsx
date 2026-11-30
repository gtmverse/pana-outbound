import type { ReactNode } from "react";
import { ArrowLeft, ChevronRight, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

export const createResourceDialogContentClass =
  "flex max-h-[min(90vh,600px)] flex-col gap-0 overflow-hidden rounded-xl border border-gray-200 p-0 shadow-lg sm:max-w-[480px]";

export const createResourceDialogHeaderClass =
  "space-y-0 border-b border-gray-200 px-6 py-4 text-left";

export const createResourceDialogBodyClass =
  "min-h-0 flex-1 overflow-y-auto px-6 py-5";

export const createResourceDialogFooterClass =
  "flex shrink-0 justify-end gap-2 border-t border-gray-200 bg-gray-50/60 px-6 py-4 sm:space-x-0";

export function CreateResourceDialogHeader({
  title,
  showBack,
  onBack,
}: {
  title: string;
  showBack?: boolean;
  onBack?: () => void;
}) {
  return (
    <DialogHeader className={createResourceDialogHeaderClass}>
      <DialogTitle className="flex items-center gap-2 text-base font-semibold text-gray-900">
        {showBack ? (
          <button
            type="button"
            onClick={onBack}
            className="-ml-1 inline-flex h-8 w-8 items-center justify-center rounded-md text-gray-500 transition-colors hover:bg-gray-100 hover:text-gray-900"
            aria-label="Back"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
        ) : null}
        {title}
      </DialogTitle>
    </DialogHeader>
  );
}

export function CreateResourceDialogBody({
  children,
  centered = false,
}: {
  children: ReactNode;
  centered?: boolean;
}) {
  return (
    <div
      className={cn(
        createResourceDialogBodyClass,
        centered && "flex min-h-[240px] flex-col justify-center",
      )}
    >
      {children}
    </div>
  );
}

export function CreateResourceDialogFooter({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <DialogFooter className={createResourceDialogFooterClass}>
      {children}
    </DialogFooter>
  );
}

export function CreateResourceChoiceGrid({
  children,
}: {
  children: ReactNode;
}) {
  return <div className="grid gap-3 sm:grid-cols-2">{children}</div>;
}

export function CreateResourceChoiceCard({
  icon: Icon,
  title,
  description,
  disabled = false,
  onClick,
  iconClassName,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  disabled?: boolean;
  onClick: () => void;
  iconClassName?: string;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "group flex h-full flex-col rounded-lg border px-4 py-4 text-left transition-colors",
        disabled
          ? "cursor-not-allowed border-gray-100 bg-gray-50/80 opacity-60"
          : "border-gray-200 bg-white hover:border-gray-300 hover:bg-gray-50/80",
      )}
    >
      <span
        className={cn(
          "mb-3 flex h-9 w-9 items-center justify-center rounded-lg",
          iconClassName ?? "bg-gray-100 text-gray-600",
        )}
      >
        <Icon className="h-4 w-4" aria-hidden />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex items-center justify-between gap-2">
          <span className="text-sm font-semibold text-gray-900">{title}</span>
          {!disabled ? (
            <ChevronRight className="h-4 w-4 shrink-0 text-gray-300 transition-colors group-hover:text-gray-500" />
          ) : null}
        </span>
        <span className="mt-1.5 text-xs leading-relaxed text-gray-500">
          {description}
        </span>
      </span>
    </button>
  );
}

export function CreateResourceCancelButton({
  onClick,
  disabled,
}: {
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <Button
      type="button"
      variant="outline"
      className="h-9 rounded-lg px-4 text-sm"
      onClick={onClick}
      disabled={disabled}
    >
      Cancel
    </Button>
  );
}

export function CreateResourceSubmitButton({
  children,
  onClick,
  disabled,
}: {
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <Button
      type="button"
      className="h-9 rounded-lg px-4 text-sm"
      onClick={onClick}
      disabled={disabled}
    >
      {children}
    </Button>
  );
}

export function CreateResourceCheckboxField({
  id,
  checked,
  onChange,
  label,
  description,
}: {
  id: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  description: string;
}) {
  return (
    <label
      htmlFor={id}
      className="flex cursor-pointer items-start gap-3 rounded-lg border border-gray-200 bg-gray-50/50 px-4 py-3"
    >
      <input
        id={id}
        type="checkbox"
        className="mt-0.5 h-4 w-4 rounded border-gray-300 text-primary focus:ring-primary/30"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span>
        <span className="block text-sm font-medium text-gray-900">{label}</span>
        <span className="mt-0.5 block text-xs leading-relaxed text-gray-500">
          {description}
        </span>
      </span>
    </label>
  );
}
