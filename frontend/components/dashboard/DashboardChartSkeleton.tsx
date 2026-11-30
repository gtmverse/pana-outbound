export default function DashboardChartSkeleton({
  minHeight = 320,
}: {
  minHeight?: number;
}) {
  return (
    <div
      className="w-full animate-pulse rounded-2xl border border-gray-200/80 bg-gray-50"
      style={{ minHeight }}
    />
  );
}
