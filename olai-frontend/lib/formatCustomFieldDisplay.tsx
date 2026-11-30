import type { ReactNode } from "react";

export type CustomFieldDefinition = {
  name: string;
  label: string;
  type: string;
  options?: string[];
  is_active?: boolean;
};

function isEmptyValue(value: unknown, type: string): boolean {
  if (type === "checkbox") {
    return value === null || value === undefined;
  }
  if (Array.isArray(value)) return value.length === 0;
  if (value == null || value === "") return true;
  return false;
}

/** Read-only display for custom field values on detail/overview pages. */
export function formatCustomFieldDisplayValue(
  field: CustomFieldDefinition,
  raw: unknown,
): ReactNode {
  if (isEmptyValue(raw, field.type)) {
    return "Not set";
  }

  switch (field.type) {
    case "checkbox":
      return raw ? "Yes" : "No";
    case "rating": {
      const n = Number(raw);
      if (!Number.isFinite(n) || n <= 0) return "Not set";
      return `${n} / 5`;
    }
    case "date": {
      const d = new Date(String(raw));
      if (Number.isNaN(d.getTime())) return String(raw);
      return d.toLocaleDateString(undefined, { dateStyle: "medium" });
    }
    case "multi_select":
      return Array.isArray(raw) ? raw.join(", ") : String(raw);
    case "url":
      return (
        <a
          href={String(raw)}
          target="_blank"
          rel="noopener noreferrer"
          className="text-blue-600 hover:underline break-all"
        >
          {String(raw).replace(/^https?:\/\//, "")}
        </a>
      );
    case "email":
      return (
        <a
          href={`mailto:${raw}`}
          className="text-blue-600 hover:underline break-all"
        >
          {String(raw)}
        </a>
      );
    case "phone":
      return (
        <a href={`tel:${raw}`} className="text-blue-600 hover:underline">
          {String(raw)}
        </a>
      );
    case "number":
      return Number(raw).toLocaleString();
    default:
      return String(raw);
  }
}
