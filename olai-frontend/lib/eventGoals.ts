export type EventGoals = Record<string, string[]>;

export type ApiKeyResult = {
  id: string;
  key: string;
  slug?: string | null;
  name: string;
  is_system_default?: boolean;
  is_active?: boolean;
  created_at?: string;
  updated_at?: string;
};

export type ApiObjective = {
  id: string;
  key: string;
  slug?: string | null;
  name: string;
  description?: string;
  color?: string;
  icon?: string;
  is_system_default?: boolean;
  is_active?: boolean;
  created_by_name?: string | null;
  created_at?: string;
  updated_at?: string;
  key_results: ApiKeyResult[];
};

export function defaultEventGoals(): EventGoals {
  return {};
}

export function objectivesFromApi(raw: unknown): ApiObjective[] {
  if (Array.isArray(raw)) return raw as ApiObjective[];
  if (raw && typeof raw === "object") {
    const row = raw as { results?: ApiObjective[]; data?: ApiObjective[] };
    return row.results || row.data || [];
  }
  return [];
}

export function buildObjectiveIndex(objectives: ApiObjective[]) {
  const byKey: Record<string, ApiObjective> = {};
  for (const objective of objectives) {
    byKey[objective.key] = objective;
    if (objective.slug) byKey[objective.slug] = objective;
    byKey[objective.id] = objective;
  }
  return byKey;
}

export function normalizeEventGoalsForSave(
  goals: EventGoals | null | undefined,
  objectives: ApiObjective[],
): EventGoals {
  if (!goals || typeof goals !== "object") return defaultEventGoals();
  const index = buildObjectiveIndex(objectives);
  const normalized: EventGoals = {};

  for (const [objectiveKey, keyResults] of Object.entries(goals)) {
    const objective = index[objectiveKey];
    if (!objective || !Array.isArray(keyResults)) continue;

    const allowed = new Set(
      (objective.key_results || []).map((kr) => kr.key),
    );
    const valid = keyResults.filter(
      (kr): kr is string => typeof kr === "string" && allowed.has(kr),
    );
    const unique = [...new Set(valid)];
    if (unique.length > 0) {
      normalized[objective.key] = unique;
    }
  }
  return normalized;
}

export function isObjectiveActive(
  goals: EventGoals | null | undefined,
  objectiveKey: string,
): boolean {
  if (!goals || typeof goals !== "object" || Array.isArray(goals)) {
    return false;
  }
  return Array.isArray(goals[objectiveKey]);
}

export function isKeyResultSelected(
  goals: EventGoals | null | undefined,
  objectiveKey: string,
  keyResultKey: string,
): boolean {
  if (!goals || !Array.isArray(goals[objectiveKey])) return false;
  return goals[objectiveKey].includes(keyResultKey);
}

export function toggleKeyResult(
  goals: EventGoals | null | undefined,
  objectiveKey: string,
  keyResultKey: string,
  selected: boolean,
): EventGoals {
  const base = goals && typeof goals === "object" ? { ...goals } : {};
  const current = [...(base[objectiveKey] ?? [])];

  if (selected) {
    if (!current.includes(keyResultKey)) {
      current.push(keyResultKey);
    }
    return { ...base, [objectiveKey]: current };
  }

  const next = current.filter((key) => key !== keyResultKey);
  if (next.length === 0) {
    const { [objectiveKey]: _removed, ...rest } = base;
    return rest;
  }
  return { ...base, [objectiveKey]: next };
}

export function clearObjective(
  goals: EventGoals | null | undefined,
  objectiveKey: string,
): EventGoals {
  if (!goals || typeof goals !== "object") return defaultEventGoals();
  const { [objectiveKey]: _removed, ...rest } = goals;
  return rest;
}

export function eventGoalsPayload(
  goals: EventGoals | null | undefined,
  objectives: ApiObjective[] = [],
): EventGoals {
  return normalizeEventGoalsForSave(goals, objectives);
}

export function eventGoalsSummary(
  goals: EventGoals | null | undefined,
  objectives: ApiObjective[] = [],
): { objective: string; keyResults: string[]; color?: string }[] {
  if (!goals || !objectives.length) return [];
  const index = buildObjectiveIndex(objectives);
  const rows: { objective: string; keyResults: string[]; color?: string }[] = [];

  for (const [objectiveKey, keyResults] of Object.entries(goals)) {
    if (!Array.isArray(keyResults) || keyResults.length === 0) continue;
    const objective = index[objectiveKey];
    if (!objective) continue;
    const krLabels = keyResults.map((krKey) => {
      const kr = objective.key_results?.find((item) => item.key === krKey);
      return kr?.name || krKey;
    });
    rows.push({
      objective: objective.name,
      keyResults: krLabels,
      color: objective.color,
    });
  }
  return rows;
}

export function hasEventGoals(goals: EventGoals | null | undefined): boolean {
  if (!goals || typeof goals !== "object") return false;
  return Object.values(goals).some(
    (krs) => Array.isArray(krs) && krs.length > 0,
  );
}

function isObjectiveSelectedInGoals(
  goals: EventGoals | null | undefined,
  objective: ApiObjective,
): boolean {
  if (!goals || typeof goals !== "object" || Array.isArray(goals)) {
    return false;
  }
  const keys = [objective.key, objective.id, objective.slug].filter(Boolean);
  return keys.some((key) => Array.isArray(goals[key as string]));
}

/**
 * Event goal picker: show all active objectives (system + workspace custom).
 */
export function filterObjectivesForEventGoals(
  objectives: ApiObjective[],
  _goals?: EventGoals | null,
): ApiObjective[] {
  return objectives;
}

export type FlatKeyResultRow = ApiKeyResult & {
  objective_id: string;
  objective_name: string;
  objective_is_system_default?: boolean;
};

export function keyResultsFromObjectives(
  objectives: ApiObjective[],
): FlatKeyResultRow[] {
  const rows: FlatKeyResultRow[] = [];
  for (const objective of objectives) {
    for (const kr of objective.key_results || []) {
      if (kr.is_active === false) continue;
      rows.push({
        ...kr,
        objective_id: objective.id,
        objective_name: objective.name,
        objective_is_system_default: objective.is_system_default,
      });
    }
  }
  return rows;
}
