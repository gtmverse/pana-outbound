import { CircleHelp } from "lucide-react";
import { cn } from "@/lib/utils";

export function FieldHelpText({
  children,
  centered,
}: {
  children: React.ReactNode;
  centered?: boolean;
}) {
  return (
    <div
      className={cn(
        "mt-0.5 flex gap-1.5 text-xs text-gray-500 leading-snug items-start",
        centered && "justify-center text-center"
      )}
      role="note"
    >
      <CircleHelp className="w-3.5 h-3.5 shrink-0 text-gray-400 mt-0.5" aria-hidden />
      <span>{children}</span>
    </div>
  );
}
