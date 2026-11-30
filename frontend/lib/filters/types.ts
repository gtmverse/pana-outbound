export type FilterFieldType = "text" | "select" | "number" | "date";

export type FilterOperator =
  | "contains"
  | "not_contains"
  | "starts_with"
  | "ends_with"
  | "is"
  | "is_not"
  | "empty"
  | "not_empty"
  | "eq"
  | "neq"
  | "gt"
  | "gte"
  | "lt"
  | "lte"
  | "before"
  | "after"
  | "between";

export type FilterFieldOption = {
  value: string;
  label: string;
};

export type FilterFieldDef = {
  key: string;
  label: string;
  type: FilterFieldType;
  /** Lucide icon name hint for UI (optional) */
  icon?:
    | "building"
    | "linkedin"
    | "mail"
    | "user"
    | "tag"
    | "globe"
    | "phone"
    | "map"
    | "hash"
    | "calendar"
    | "consent"
    | "note";
  operators: FilterOperator[];
  /** Per-field wording for operators (e.g. "is empty"); falls back to OPERATOR_LABELS. */
  operatorLabels?: Partial<Record<FilterOperator, string>>;
  options?: FilterFieldOption[];
};

export type FilterCondition = {
  id: string;
  field: string;
  operator: FilterOperator;
  value: string;
};

export const TEXT_OPERATORS: FilterOperator[] = [
  "contains",
  "not_contains",
  "starts_with",
  "ends_with",
  "is",
  "is_not",
  "empty",
  "not_empty",
];

export const SELECT_OPERATORS: FilterOperator[] = [
  "is",
  "is_not",
  "empty",
  "not_empty",
];

export const NUMBER_OPERATORS: FilterOperator[] = [
  "eq",
  "neq",
  "gt",
  "gte",
  "lt",
  "lte",
  "empty",
  "not_empty",
];

export const DATE_OPERATORS: FilterOperator[] = [
  "is",
  "before",
  "after",
  "between",
  "empty",
  "not_empty",
];

export const OPERATOR_LABELS: Record<FilterOperator, string> = {
  contains: "contains",
  not_contains: "does not contain",
  starts_with: "starts with",
  ends_with: "ends with",
  is: "is",
  is_not: "is not",
  empty: "empty",
  not_empty: "not empty",
  eq: "=",
  neq: "≠",
  gt: ">",
  gte: "≥",
  lt: "<",
  lte: "≤",
  before: "before",
  after: "after",
  between: "between",
};

export function operatorsForType(type: FilterFieldType): FilterOperator[] {
  switch (type) {
    case "text":
      return TEXT_OPERATORS;
    case "select":
      return SELECT_OPERATORS;
    case "number":
      return NUMBER_OPERATORS;
    case "date":
      return DATE_OPERATORS;
    default:
      return TEXT_OPERATORS;
  }
}

export function operatorNeedsValue(operator: FilterOperator): boolean {
  return operator !== "empty" && operator !== "not_empty";
}

export function defaultOperatorForType(type: FilterFieldType): FilterOperator {
  if (type === "text") return "contains";
  if (type === "number") return "eq";
  if (type === "date") return "is";
  return "is";
}
