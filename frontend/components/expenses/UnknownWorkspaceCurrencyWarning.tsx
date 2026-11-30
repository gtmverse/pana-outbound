import Link from "next/link";
import { AlertTriangle } from "lucide-react";
import { workspacePath } from "@/lib/workspacePath";

type Props = {
  workspaceId: string;
  currencyCode: string;
  className?: string;
};

/**
 * Shown when an invoice (or form value) uses a currency that is not enabled
 * on the workspace — prompts the user to add it under Settings → Currencies.
 */
export function UnknownWorkspaceCurrencyWarning({
  workspaceId,
  currencyCode,
  className,
}: Props) {
  const code = (currencyCode || "").trim().toUpperCase();
  if (!workspaceId || !code) return null;

  const href = workspacePath(
    workspaceId,
    `/settings/currencies?add=${encodeURIComponent(code)}`,
  );

  return (
    <div
      className={
        className ||
        "flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-900"
      }
      role="status"
    >
      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
      <div className="min-w-0 space-y-1">
        <p>
          Invoice currency <span className="font-semibold">{code}</span> is not
          enabled in this workspace. Add it under Settings → Currencies, then
          select it here before saving.
        </p>
        <Link
          href={href}
          className="inline-flex font-medium text-amber-950 underline underline-offset-2 hover:text-amber-800"
        >
          Add {code} in settings
        </Link>
      </div>
    </div>
  );
}
