export type BudgetHealth = {
  label: string;
  color: string;
  dot: string;
  bar: string;
};

export function getBudgetHealth(utilization: number): BudgetHealth {
  if (utilization >= 100) {
    return {
      label: "Over budget",
      color: "text-red-700 bg-red-50 border-red-200",
      dot: "bg-red-500",
      bar: "bg-gradient-to-r from-red-500 to-red-600",
    };
  }
  if (utilization >= 80) {
    return {
      label: "At risk",
      color: "text-amber-700 bg-amber-50 border-amber-200",
      dot: "bg-amber-400",
      bar: "bg-gradient-to-r from-amber-400 to-amber-500",
    };
  }
  return {
    label: "On track",
    color: "text-green-700 bg-green-50 border-green-200",
    dot: "bg-green-500",
    bar: "bg-gradient-to-r from-emerald-400 to-emerald-500",
  };
}
