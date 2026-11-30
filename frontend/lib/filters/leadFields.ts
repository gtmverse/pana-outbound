import {
  Building2,
  Calendar,
  Globe,
  Hash,
  Linkedin,
  Mail,
  MapPin,
  Phone,
  ShieldCheck,
  StickyNote,
  Tag,
  User,
} from "lucide-react";
import type { FilterFieldDef, FilterOperator } from "./types";
import { PANA_LIFECYCLE_STAGES } from "@/lib/panaLifecycle";
import {
  DATE_OPERATORS,
  NUMBER_OPERATORS,
  SELECT_OPERATORS,
  TEXT_OPERATORS,
} from "./types";

/** Notes filter conditions (matched case-insensitively on the server). */
export const NOTES_OPERATORS: FilterOperator[] = [
  "contains",
  "not_contains",
  "empty",
  "not_empty",
];

export const LEAD_CONDITION_FIELDS: FilterFieldDef[] = [
  {
    key: "company",
    label: "Company",
    type: "text",
    icon: "building",
    operators: TEXT_OPERATORS,
  },
  {
    key: "email",
    label: "Email",
    type: "text",
    icon: "mail",
    operators: TEXT_OPERATORS,
  },
  {
    key: "display_name",
    label: "Name",
    type: "text",
    icon: "user",
    operators: TEXT_OPERATORS,
  },
  {
    key: "first_name",
    label: "First name",
    type: "text",
    icon: "user",
    operators: TEXT_OPERATORS,
  },
  {
    key: "last_name",
    label: "Last name",
    type: "text",
    icon: "user",
    operators: TEXT_OPERATORS,
  },
  {
    key: "job_title",
    label: "Job title",
    type: "text",
    icon: "tag",
    operators: TEXT_OPERATORS,
  },
  {
    key: "phone",
    label: "Phone",
    type: "text",
    icon: "phone",
    operators: TEXT_OPERATORS,
  },
  {
    key: "has_linkedin",
    label: "LinkedIn",
    type: "select",
    icon: "linkedin",
    operators: ["is"],
    options: [
      { value: "true", label: "Has LinkedIn" },
      { value: "false", label: "No LinkedIn" },
    ],
  },
  {
    key: "city",
    label: "City",
    type: "text",
    icon: "map",
    operators: TEXT_OPERATORS,
  },
  {
    key: "country",
    label: "Country",
    type: "text",
    icon: "globe",
    operators: TEXT_OPERATORS,
  },
  {
    key: "industry",
    label: "Industry",
    type: "text",
    icon: "building",
    operators: TEXT_OPERATORS,
  },
  {
    // Legacy notes text + the notes thread; blank/whitespace-only counts as empty.
    key: "notes",
    label: "Notes",
    type: "text",
    icon: "note",
    operators: NOTES_OPERATORS,
    operatorLabels: { empty: "is empty", not_empty: "is not empty" },
  },
  {
    key: "status",
    label: "Status",
    type: "select",
    icon: "tag",
    operators: SELECT_OPERATORS,
    options: [], // filled at runtime
  },
  {
    key: "source",
    label: "Source",
    type: "select",
    icon: "tag",
    operators: SELECT_OPERATORS,
    options: [], // filled at runtime
  },
  {
    key: "event_interest_level",
    label: "Lead type",
    type: "select",
    icon: "tag",
    operators: SELECT_OPERATORS, // "is empty" = Not rated
    options: [
      { value: "hot", label: "Hot" },
      { value: "warm", label: "Warm" },
      { value: "cold", label: "Cold" },
    ],
  },
  {
    key: "pana_lifecycle_stage",
    label: "Lifecycle",
    type: "select",
    icon: "tag",
    operators: ["is", "is_not"],
    options: PANA_LIFECYCLE_STAGES.map((s) => ({ value: s.value, label: s.label })),
  },
  {
    key: "event",
    label: "Event",
    type: "select",
    icon: "calendar",
    operators: SELECT_OPERATORS,
    options: [], // filled at runtime
  },
  {
    key: "lead_score",
    label: "Lead score",
    type: "number",
    icon: "hash",
    operators: NUMBER_OPERATORS,
  },
  {
    key: "created_at",
    label: "Created date",
    type: "date",
    icon: "calendar",
    operators: DATE_OPERATORS,
  },
  {
    key: "consent_given",
    label: "Marketing consent",
    type: "select",
    icon: "consent",
    operators: ["is"],
    options: [
      { value: "true", label: "Yes" },
      { value: "false", label: "No" },
    ],
  },
];

export function leadFieldIcon(icon?: FilterFieldDef["icon"]) {
  switch (icon) {
    case "building":
      return Building2;
    case "mail":
      return Mail;
    case "user":
      return User;
    case "tag":
      return Tag;
    case "globe":
      return Globe;
    case "phone":
      return Phone;
    case "map":
      return MapPin;
    case "hash":
      return Hash;
    case "calendar":
      return Calendar;
    case "consent":
      return ShieldCheck;
    case "note":
      return StickyNote;
    case "linkedin":
      return Linkedin;
    default:
      return Tag;
  }
}
