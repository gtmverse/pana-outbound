import { Lock } from "lucide-react";

/** Shown above settings a user can see but not change. */
export function ViewOnlyNotice({ who = "admins" }: { who?: string }) {
  return (
    <div className="flex items-center gap-2 rounded-xl border border-gray-200 bg-gray-50 px-3.5 py-2.5 text-sm text-gray-600 dark:border-border dark:bg-muted/40 dark:text-muted-foreground">
      <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden />
      Only {who} can change these settings. You can view them.
    </div>
  );
}
