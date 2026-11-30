import { useMemo } from "react";
import { Plus, X } from "lucide-react";
import { mutate } from "swr";
import { Button } from "@/components/ui/button";
import { EVENT_FORM_LABEL_CLASS } from "@/components/events/event-form-ui";
import { cn } from "@/lib/utils";
import {
  clearObjective,
  defaultEventGoals,
  filterObjectivesForEventGoals,
  isKeyResultSelected,
  isObjectiveActive,
  toggleKeyResult,
  type ApiObjective,
  type EventGoals,
} from "@/lib/eventGoals";
import { useEventObjectives } from "@/lib/useEventObjectives";
import ObjectiveForm from "@/components/settings/objective-form";

interface EventGoalsFormProps {
  value: EventGoals | null | undefined;
  onChange: (value: EventGoals) => void;
  workspaceId?: string;
  errors?: Record<string, string>;
}

function isBrandAwarenessObjective(objective: ApiObjective) {
  return (
    objective.slug === "brand_awareness" || objective.key === "brand_awareness"
  );
}

function selectAllKeyResults(
  goals: EventGoals,
  objective: ApiObjective,
): EventGoals {
  const keys = (objective.key_results || []).map((kr) => kr.key);
  return { ...goals, [objective.key]: keys };
}

function clearKeyResultsForObjective(
  goals: EventGoals,
  objectiveKey: string,
): EventGoals {
  return { ...goals, [objectiveKey]: [] };
}

function KeyResultChip({
  label,
  selected,
  accentColor,
  onToggle,
}: {
  label: string;
  selected: boolean;
  accentColor?: string;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      className={cn(
        "rounded-full border px-2.5 py-1 text-xs font-medium transition-colors",
        selected
          ? "border-violet-300 bg-violet-100 text-violet-800"
          : "border-gray-200 bg-white text-gray-700 hover:border-gray-300 hover:bg-gray-50",
      )}
      style={
        selected && accentColor
          ? {
              borderColor: accentColor,
              backgroundColor: `${accentColor}18`,
              color: accentColor,
            }
          : undefined
      }
    >
      {label}
    </button>
  );
}

function SelectedObjectiveCard({
  objective,
  goals,
  onChange,
}: {
  objective: ApiObjective;
  goals: EventGoals;
  onChange: (value: EventGoals) => void;
}) {
  const keyResults = objective.key_results || [];
  const selectedKeys = goals[objective.key] ?? [];
  const selectedCount = selectedKeys.length;
  const totalCount = keyResults.length;
  const accentColor = objective.color || "#7c3aed";

  return (
    <div
      className="overflow-hidden rounded-lg border border-violet-200 bg-violet-50/30"
      style={{ borderLeftWidth: 4, borderLeftColor: accentColor }}
    >
      <div className="flex items-start justify-between gap-3 px-3 py-2.5">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            {objective.color ? (
              <span
                className="h-2 w-2 shrink-0 rounded-full"
                style={{ backgroundColor: objective.color }}
              />
            ) : null}
            <span className="text-sm font-medium text-gray-900">
              {objective.name}
            </span>
            {totalCount > 0 ? (
              <span className="rounded-full bg-white/80 px-2 py-0.5 text-[11px] font-medium text-violet-700 ring-1 ring-violet-100">
                {selectedCount}/{totalCount} key results
              </span>
            ) : null}
          </div>
          {objective.description ? (
            <p className="mt-0.5 text-xs text-gray-500">{objective.description}</p>
          ) : null}
          {isBrandAwarenessObjective(objective) ? (
            <p className="mt-1 text-xs text-gray-500">
              Use measurable proxies such as reach, traffic, and engagement.
            </p>
          ) : null}
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-7 w-7 shrink-0 text-gray-400 hover:text-gray-600"
          onClick={() => onChange(clearObjective(goals, objective.key))}
          aria-label={`Remove ${objective.name}`}
        >
          <X className="h-3.5 w-3.5" />
        </Button>
      </div>

      <div className="border-t border-violet-100 bg-white/60 px-3 py-2.5">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <p className={EVENT_FORM_LABEL_CLASS}>Expected key results</p>
          {keyResults.length > 0 ? (
            <div className="flex items-center gap-2 text-[11px] font-medium">
              <button
                type="button"
                className="text-violet-700 hover:underline"
                onClick={() => onChange(selectAllKeyResults(goals, objective))}
              >
                Select all
              </button>
              <span className="text-gray-300">·</span>
              <button
                type="button"
                className="text-gray-500 hover:underline"
                onClick={() =>
                  onChange(clearKeyResultsForObjective(goals, objective.key))
                }
              >
                Clear
              </button>
            </div>
          ) : null}
        </div>

        {keyResults.length === 0 ? (
          <p className="text-xs text-gray-500">
            No key results defined for this objective yet.
          </p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {keyResults.map((keyResult) => {
              const selected = isKeyResultSelected(
                goals,
                objective.key,
                keyResult.key,
              );
              return (
                <KeyResultChip
                  key={keyResult.id}
                  label={keyResult.name}
                  selected={selected}
                  accentColor={accentColor}
                  onToggle={() =>
                    onChange(
                      toggleKeyResult(
                        goals,
                        objective.key,
                        keyResult.key,
                        !selected,
                      ),
                    )
                  }
                />
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

function AvailableObjectiveRow({
  objective,
  onAdd,
}: {
  objective: ApiObjective;
  onAdd: () => void;
}) {
  const keyResultCount = objective.key_results?.length ?? 0;

  return (
    <button
      type="button"
      onClick={onAdd}
      className="flex w-full items-start gap-2.5 rounded-lg border border-gray-200 bg-white px-3 py-2 text-left transition-colors hover:border-violet-200 hover:bg-violet-50/30"
    >
      {objective.color ? (
        <span
          className="mt-1.5 h-2 w-2 shrink-0 rounded-full"
          style={{ backgroundColor: objective.color }}
        />
      ) : (
        <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-gray-300" />
      )}
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium text-gray-900">
          {objective.name}
        </span>
        {objective.description ? (
          <span className="mt-0.5 line-clamp-1 block text-xs text-gray-500">
            {objective.description}
          </span>
        ) : null}
        {keyResultCount > 0 ? (
          <span className="mt-1 block text-[11px] text-gray-400">
            {keyResultCount} key result{keyResultCount === 1 ? "" : "s"}
          </span>
        ) : null}
      </span>
      <Plus className="mt-0.5 h-4 w-4 shrink-0 text-gray-400" />
    </button>
  );
}

export function EventGoalsForm({
  value,
  onChange,
  workspaceId,
  errors = {},
}: EventGoalsFormProps) {
  const goals =
    value && typeof value === "object" && !Array.isArray(value)
      ? (value as EventGoals)
      : defaultEventGoals();

  const { objectives, isLoading, error } = useEventObjectives(workspaceId);
  const visibleObjectives = filterObjectivesForEventGoals(objectives, goals);

  const { selectedObjectives, availableObjectives, summary } = useMemo(() => {
    const selected = visibleObjectives.filter((objective) =>
      isObjectiveActive(goals, objective.key),
    );
    const available = visibleObjectives.filter(
      (objective) => !isObjectiveActive(goals, objective.key),
    );
    const keyResultCount = selected.reduce(
      (sum, objective) => sum + (goals[objective.key]?.length ?? 0),
      0,
    );
    return {
      selectedObjectives: selected,
      availableObjectives: available,
      summary: {
        objectiveCount: selected.length,
        keyResultCount,
      },
    };
  }, [visibleObjectives, goals]);

  const handleObjectiveCreated = (savedObjective?: ApiObjective) => {
    if (!workspaceId) return;
    void mutate(`/v1/${workspaceId}/event-objectives/`);
    if (!savedObjective?.key) return;
    onChange({
      ...goals,
      [savedObjective.key]:
        savedObjective.key_results?.map((kr) => kr.key) ?? [],
    });
  };

  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-sm font-medium text-gray-900">
          Objectives & key results
        </h3>
        <p className="mt-0.5 text-xs text-gray-500">
          Choose objectives for this event, then pick the key results you expect
          to achieve.
        </p>
      </div>

      {summary.objectiveCount > 0 ? (
        <div className="rounded-lg border border-violet-100 bg-violet-50/40 px-3 py-2">
          <p className="text-xs font-medium text-violet-900">
            {summary.objectiveCount} objective
            {summary.objectiveCount === 1 ? "" : "s"} · {summary.keyResultCount}{" "}
            key result{summary.keyResultCount === 1 ? "" : "s"} selected
          </p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {selectedObjectives.map((objective) => {
              const count = goals[objective.key]?.length ?? 0;
              return (
                <span
                  key={objective.id}
                  className="inline-flex items-center gap-1 rounded-full bg-white px-2 py-0.5 text-[11px] font-medium text-gray-700 ring-1 ring-violet-100"
                >
                  {objective.color ? (
                    <span
                      className="h-1.5 w-1.5 rounded-full"
                      style={{ backgroundColor: objective.color }}
                    />
                  ) : null}
                  {objective.name}
                  {count > 0 ? (
                    <span className="text-violet-600">({count})</span>
                  ) : null}
                </span>
              );
            })}
          </div>
        </div>
      ) : null}

      {isLoading ? (
        <p className="text-sm text-gray-500">Loading objectives…</p>
      ) : null}
      {error ? (
        <p className="text-sm text-red-500">Could not load objectives.</p>
      ) : null}

      {selectedObjectives.length > 0 ? (
        <div className="space-y-2">
          <p className={EVENT_FORM_LABEL_CLASS}>Selected for this event</p>
          <div className="space-y-2">
            {selectedObjectives.map((objective) => (
              <SelectedObjectiveCard
                key={objective.id}
                objective={objective}
                goals={goals}
                onChange={onChange}
              />
            ))}
          </div>
        </div>
      ) : null}

      {availableObjectives.length > 0 ? (
        <div className="space-y-2">
          <p className={EVENT_FORM_LABEL_CLASS}>
            {selectedObjectives.length > 0 ? "Add more objectives" : "Objectives"}
          </p>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {availableObjectives.map((objective) => (
              <AvailableObjectiveRow
                key={objective.id}
                objective={objective}
                onAdd={() =>
                  onChange({
                    ...goals,
                    [objective.key]: goals[objective.key] ?? [],
                  })
                }
              />
            ))}
          </div>
        </div>
      ) : null}

      {workspaceId ? (
        <ObjectiveForm
          workspaceId={workspaceId}
          includeKeyResults
          onSuccess={handleObjectiveCreated}
          trigger={
            <button
              type="button"
              className="flex w-full items-center justify-center gap-2 rounded-lg border border-dashed border-gray-200 px-3 py-2.5 text-sm font-medium text-gray-500 transition-colors hover:border-gray-300 hover:bg-gray-50 hover:text-gray-800"
            >
              <Plus className="h-4 w-4" />
              Add custom objective
            </button>
          }
        />
      ) : null}

      {errors.event_goals ? (
        <p className="text-xs text-red-500">{errors.event_goals}</p>
      ) : null}
    </div>
  );
}
