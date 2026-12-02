import type { FilterFieldDef } from "./types";
import {
  DATE_OPERATORS,
  NUMBER_OPERATORS,
  SELECT_OPERATORS,
  TEXT_OPERATORS,
} from "./types";

export const DEMO_BOOKING_CONDITION_FIELDS: FilterFieldDef[] = [
  {
    key: "lead_name",
    label: "Lead name",
    type: "text",
    icon: "user",
    operators: TEXT_OPERATORS,
  },
  {
    key: "lead_email",
    label: "Email",
    type: "text",
    icon: "mail",
    operators: TEXT_OPERATORS,
  },
  {
    key: "company",
    label: "Company",
    type: "text",
    icon: "building",
    operators: TEXT_OPERATORS,
  },
  {
    key: "status",
    label: "Status",
    type: "select",
    icon: "tag",
    operators: SELECT_OPERATORS,
    options: [
      { value: "scheduled", label: "Scheduled" },
      { value: "completed", label: "Attended" },
      { value: "cancelled", label: "Cancelled" },
      { value: "no-show", label: "No-show" },
      { value: "rescheduled", label: "Rescheduled" },
    ],
  },
  {
    key: "source",
    label: "Source",
    type: "select",
    icon: "hash",
    operators: SELECT_OPERATORS,
    options: [
      { value: "calendly", label: "Calendly" },
      { value: "hubspot", label: "HubSpot" },
      { value: "manual", label: "Manual" },
      { value: "qr_form", label: "QR form" },
      { value: "badge_scan", label: "Badge scan" },
      { value: "imported", label: "Imported" },
    ],
  },
  {
    key: "mode",
    label: "Mode",
    type: "select",
    icon: "tag",
    operators: SELECT_OPERATORS,
    options: [
      { value: "virtual", label: "Virtual" },
      { value: "in_person", label: "In person" },
    ],
  },
  {
    key: "event_name",
    label: "Event",
    type: "text",
    icon: "calendar",
    operators: TEXT_OPERATORS,
  },
  {
    key: "start_time",
    label: "Start date",
    type: "date",
    icon: "calendar",
    operators: DATE_OPERATORS,
  },
];
