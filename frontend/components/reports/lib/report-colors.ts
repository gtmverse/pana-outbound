/** Shared chart palette (matches demo bookings / expense overviews). */
export const REPORT_CHART_COLORS = [
  "#8061FF",
  "#00C350",
  "#3B82F6",
  "#F97316",
  "#EF4444",
  "#14B8A6",
  "#8B5CF6",
  "#EC4899",
] as const;

export function reportChartColor(index: number): string {
  return REPORT_CHART_COLORS[index % REPORT_CHART_COLORS.length];
}
