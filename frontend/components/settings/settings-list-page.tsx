import { cn } from "@/lib/utils";

type SettingsListPageProps = {
  title: string;
  description?: string;
  actions?: React.ReactNode;
  toolbar?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
};

export function SettingsListPage({
  title,
  description,
  actions,
  toolbar,
  children,
  className,
}: SettingsListPageProps) {
  return (
    <div className={cn("min-h-full p-8", className)}>
      <div className="sticky top-0 z-30 -mx-8 border-b border-gray-100 bg-white/95 px-8 pb-5 pt-0 backdrop-blur supports-[backdrop-filter]:bg-white/85">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <h1 className="text-2xl font-semibold tracking-tight text-foreground">
              {title}
            </h1>
            {description ? (
              <p className="mt-1 text-sm text-muted-foreground">{description}</p>
            ) : null}
          </div>
          {actions ? <div className="shrink-0">{actions}</div> : null}
        </div>
        {toolbar ? <div className="mt-4">{toolbar}</div> : null}
      </div>

      <div className="mt-6 flex flex-col gap-6">{children}</div>
    </div>
  );
}
