import {
  createContext,
  useContext,
  useState,
  type ReactNode,
} from "react";
import { PanelLeft, PanelLeftClose } from "lucide-react";
import { cn } from "@/lib/utils";

type RecordSidebarCollapseContextValue = {
  collapse: () => void;
};

const RecordSidebarCollapseContext =
  createContext<RecordSidebarCollapseContextValue | null>(null);

export function RecordSidebarShell({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  const [collapsed, setCollapsed] = useState(false);

  return (
    <RecordSidebarCollapseContext.Provider
      value={{ collapse: () => setCollapsed(true) }}
    >
      <aside
        className={cn(
          "flex w-full shrink-0 flex-col border-b border-[rgb(242,239,237)] bg-white dark:border-border dark:bg-card lg:min-h-0 lg:border-b-0 lg:transition-[width] lg:duration-200",
          collapsed
            ? "lg:h-auto lg:w-11 lg:self-start lg:border-0 lg:bg-transparent"
            : "lg:h-full lg:w-96 lg:border-r",
          className,
        )}
      >
        {collapsed ? (
          <div className="hidden pt-3 lg:flex lg:justify-center">
            <button
              type="button"
              onClick={() => setCollapsed(false)}
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-[rgb(242,239,237)] bg-white text-gray-500 shadow-sm hover:bg-gray-50 hover:text-gray-700 dark:border-border dark:bg-card dark:text-gray-400 dark:hover:bg-accent dark:hover:text-gray-200"
              aria-label="Expand sidebar"
            >
              <PanelLeft className="h-4 w-4" />
            </button>
          </div>
        ) : (
          children
        )}
      </aside>
    </RecordSidebarCollapseContext.Provider>
  );
}

export function RecordSidebarDetailsTitle({
  children = "Record details",
  className,
}: {
  children?: ReactNode;
  className?: string;
}) {
  const ctx = useContext(RecordSidebarCollapseContext);

  return (
    <div
      className={cn(
        "mb-1 flex items-center justify-between gap-2",
        className,
      )}
    >
      <p className="text-sm font-medium text-gray-900 dark:text-gray-100">{children}</p>
      {ctx ? (
        <button
          type="button"
          onClick={ctx.collapse}
          className="hidden h-7 w-7 shrink-0 items-center justify-center rounded-md text-gray-500 hover:bg-gray-100 hover:text-gray-700 dark:text-gray-400 dark:hover:bg-accent dark:hover:text-gray-200 lg:inline-flex"
          aria-label="Collapse sidebar"
        >
          <PanelLeftClose className="h-4 w-4" />
        </button>
      ) : null}
    </div>
  );
}
