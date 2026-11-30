import { useState } from "react";
import useSWR from "swr";
import apiClient from "@/lib/apiClient";
import { formatMoney } from "@/lib/formatMoney";
import { eventGoalsSummary, hasEventGoals } from "@/lib/eventGoals";
import { useEventObjectives } from "@/lib/useEventObjectives";

const GOAL_COLLAPSE_LIMIT = 2;
const KEY_RESULT_COLLAPSE_LIMIT = 3;

interface GoalRow {
  objective: string;
  keyResults: string[];
}

interface EventOverviewGoalsTargetsProps {
  event: any;
  workspaceId: string;
}

function GoalsExpandToggle({
  expanded,
  hiddenCount,
  onToggle,
}: {
  expanded: boolean;
  hiddenCount: number;
  onToggle: () => void;
}) {
  if (hiddenCount <= 0) return null;
  return (
    <button
      type="button"
      onClick={onToggle}
      className="mt-2 text-xs font-medium text-[#8061FF] hover:underline"
    >
      {expanded ? "Show less" : `View all (${hiddenCount})`}
    </button>
  );
}

function totalKeyResults(goalsSummary: GoalRow[]) {
  return goalsSummary.reduce((sum, row) => sum + row.keyResults.length, 0);
}

function buildCollapsedGoalsView(
  goalsSummary: GoalRow[],
  goalLimit = GOAL_COLLAPSE_LIMIT,
  keyResultLimit = KEY_RESULT_COLLAPSE_LIMIT,
): GoalRow[] {
  const result: GoalRow[] = [];
  let keyResultsShown = 0;

  for (const row of goalsSummary) {
    if (result.length >= goalLimit || keyResultsShown >= keyResultLimit) {
      break;
    }

    const remainingKrSlots = keyResultLimit - keyResultsShown;
    const visibleKeyResults = row.keyResults.slice(0, remainingKrSlots);
    if (visibleKeyResults.length === 0) continue;

    result.push({
      objective: row.objective,
      keyResults: visibleKeyResults,
    });
    keyResultsShown += visibleKeyResults.length;
  }

  return result;
}

function shouldCollapseGoals(goalsSummary: GoalRow[]) {
  return (
    goalsSummary.length > GOAL_COLLAPSE_LIMIT ||
    totalKeyResults(goalsSummary) > KEY_RESULT_COLLAPSE_LIMIT
  );
}

function countHiddenGoals(goalsSummary: GoalRow[]) {
  const collapsed = buildCollapsedGoalsView(goalsSummary);
  const hiddenGoals = goalsSummary.length - collapsed.length;
  const hiddenKeyResults =
    totalKeyResults(goalsSummary) - totalKeyResults(collapsed);
  return hiddenGoals + hiddenKeyResults;
}

export default function EventOverviewGoalsTargets({
  event,
  workspaceId,
}: EventOverviewGoalsTargetsProps) {
  const [goalsExpanded, setGoalsExpanded] = useState(false);
  const { data: userData } = useSWR("user-profile", () => apiClient.getMe());
  const workspaceCurrency = userData?.active_workspace?.currency || "USD";
  const { objectives } = useEventObjectives(workspaceId);
  const goalsSummary = eventGoalsSummary(event.event_goals, objectives);
  const collapseGoals = shouldCollapseGoals(goalsSummary);
  const hiddenGoalsCount = collapseGoals ? countHiddenGoals(goalsSummary) : 0;
  const visibleObjectives =
    !goalsExpanded && collapseGoals
      ? buildCollapsedGoalsView(goalsSummary)
      : goalsSummary;

  return (
    <>
      {hasEventGoals(event.event_goals) ? (
        <div className="mb-4 space-y-3">
          {visibleObjectives.map((row) => (
            <div key={row.objective}>
              <p className="text-xs font-medium text-gray-700">{row.objective}</p>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {row.keyResults.map((label) => (
                  <span
                    key={label}
                    className="inline-flex items-center rounded-full bg-violet-50 px-2.5 py-0.5 text-xs font-medium text-violet-700 ring-1 ring-violet-200"
                  >
                    {label}
                  </span>
                ))}
              </div>
            </div>
          ))}
          <GoalsExpandToggle
            expanded={goalsExpanded}
            hiddenCount={hiddenGoalsCount}
            onToggle={() => setGoalsExpanded((open) => !open)}
          />
        </div>
      ) : null}
      <dl className="grid grid-cols-1 gap-3">
        <div>
          <dt className="text-xs text-gray-500 dark:text-gray-400">Target ICP</dt>
          <dd className="mt-0.5 whitespace-pre-wrap text-sm text-gray-900 dark:text-gray-100">
            {event.target_icp || "—"}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-gray-500 dark:text-gray-400">Expected leads</dt>
          <dd className="mt-0.5 text-sm text-gray-900 dark:text-gray-100">
            {event.expected_leads ?? 0}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-gray-500 dark:text-gray-400">Expected demo bookings</dt>
          <dd className="mt-0.5 text-sm text-gray-900 dark:text-gray-100">
            {event.expected_demo_bookings ?? 0}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-gray-500 dark:text-gray-400">Expected revenue</dt>
          <dd className="mt-0.5 text-sm text-gray-900 dark:text-gray-100">
            {formatMoney(event.expected_revenue || 0, workspaceCurrency)}
          </dd>
        </div>
      </dl>
    </>
  );
}
