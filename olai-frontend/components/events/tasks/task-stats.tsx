// @ts-nocheck
import {
  HiOutlineCheckCircle,
  HiOutlineClipboardDocumentList,
  HiOutlineClock,
  HiOutlineExclamationTriangle,
  HiOutlineMinusCircle,
} from "react-icons/hi2";
import type { IconType } from "react-icons";

interface TaskStatsProps {
  totalTasks: number;
  inProgressTasks: number;
  completedTasks: number;
  overdueTasks: number;
  pendingTasks: number;
}

const METRICS: {
  key: "total" | "inProgress" | "completed" | "overdue" | "pending";
  label: string;
  icon: IconType;
}[] = [
  { key: "total", label: "Total", icon: HiOutlineClipboardDocumentList },
  { key: "inProgress", label: "In progress", icon: HiOutlineClock },
  { key: "completed", label: "Completed", icon: HiOutlineCheckCircle },
  { key: "overdue", label: "Overdue", icon: HiOutlineExclamationTriangle },
  { key: "pending", label: "Pending", icon: HiOutlineMinusCircle },
];

/**
 * Compact task summary — neutral inline metrics, Attio-style.
 */
export default function TaskStats({
  totalTasks,
  inProgressTasks,
  completedTasks,
  overdueTasks,
  pendingTasks,
}: TaskStatsProps) {
  const values = {
    total: totalTasks,
    inProgress: inProgressTasks,
    completed: completedTasks,
    overdue: overdueTasks,
    pending: pendingTasks,
  };

  return (
    <div className="flex flex-wrap divide-x divide-[#e5e7eb] overflow-hidden rounded-lg border border-[#e5e7eb] bg-white">
      {METRICS.map(({ key, label, icon: Icon }) => (
        <div
          key={key}
          className="flex min-w-[7rem] flex-1 items-start justify-between gap-3 px-4 py-3"
        >
          <div className="min-w-0">
            <p className="text-xs font-medium text-gray-500">{label}</p>
            <p
              className={`mt-0.5 text-xl font-semibold tabular-nums tracking-tight ${
                key === "overdue" && values[key] > 0
                  ? "text-red-600"
                  : "text-gray-900"
              }`}
            >
              {values[key]}
            </p>
          </div>
          <Icon
            className={`mt-0.5 h-4 w-4 shrink-0 ${
              key === "overdue" && values[key] > 0
                ? "text-red-400"
                : "text-gray-400"
            }`}
            aria-hidden
          />
        </div>
      ))}
    </div>
  );
}
