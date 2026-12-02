import { HiOutlineChevronLeft } from "react-icons/hi2";
import Link from "next/link";
import { cn } from "@/lib/utils";

const backButtonClass =
  "flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-gray-500 transition-colors hover:bg-gray-100 hover:text-gray-900";

type FormShellBackButtonProps = {
  backHref: string;
  onBack?: () => void;
};

export function FormShellBackButton({ backHref, onBack }: FormShellBackButtonProps) {
  if (onBack) {
    return (
      <button
        type="button"
        onClick={onBack}
        className={cn(backButtonClass)}
        aria-label="Go back"
      >
        <HiOutlineChevronLeft className="h-4 w-4" />
      </button>
    );
  }

  return (
    <Link href={backHref} className={cn(backButtonClass)} aria-label="Go back">
      <HiOutlineChevronLeft className="h-4 w-4" />
    </Link>
  );
}
