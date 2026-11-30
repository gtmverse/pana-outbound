export function ModuleReportAccessDenied({
  moduleLabel = "reports",
}: {
  moduleLabel?: string;
}) {
  return (
    <div
      className="mx-auto max-w-lg rounded-lg border border-amber-200/80 bg-amber-50/90 px-5 py-8 text-center"
      role="status"
    >
      <p className="text-sm font-medium text-amber-950">Access restricted</p>
      <p className="mt-2 text-sm text-amber-900/90">
        You don&apos;t have permission to view {moduleLabel}. Contact a workspace
        admin if you need access.
      </p>
    </div>
  );
}
