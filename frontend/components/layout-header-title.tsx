// @ts-nocheck
import { useEffect, useRef, useState } from "react";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

export default function LayoutHeaderTitle({
  title,
  className,
}: {
  title: string;
  className?: string;
}) {
  const ref = useRef<HTMLHeadingElement>(null);
  const [truncated, setTruncated] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const measure = () => {
      setTruncated(el.scrollWidth > el.clientWidth + 1);
    };

    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    window.addEventListener("resize", measure);

    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [title]);

  const heading = (
    <h1
      ref={ref}
      className={cn(
        "max-w-[min(100%,14rem)] truncate text-base font-semibold leading-tight text-gray-900 dark:text-gray-100 sm:max-w-[18rem] md:max-w-[24rem] lg:max-w-[32rem] xl:max-w-[40rem]",
        className,
      )}
    >
      {title}
    </h1>
  );

  if (!title || title === "Loading..." || title === "Loading…" || !truncated) {
    return heading;
  }

  return (
    <TooltipProvider delayDuration={200}>
      <Tooltip>
        <TooltipTrigger asChild>{heading}</TooltipTrigger>
        <TooltipContent
          side="bottom"
          align="start"
          className="max-w-md break-words text-left"
        >
          {title}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
