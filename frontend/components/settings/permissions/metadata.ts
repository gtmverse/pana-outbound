// ─── Category & action metadata ──────────────────────────────────────────────

export interface SubmoduleMeta {
  key: string;
  label: string;
  description: string;
}

export interface CategoryMeta {
  key: string;
  label: string;
  description: string;
  submodules?: SubmoduleMeta[];
}

/**
 * Top-level sidebar categories.
 * "event_scoped" sub-modules are rendered as collapsible children
 * under the "event" entry via the `submodules` field.
 */
export const CATEGORIES: CategoryMeta[] = [
  {
    key: "event",
    label: "Events",
    description: "Control who can view, create, edit, and delete events.",
    submodules: [
      {
        key: "event_scoped.leads",
        label: "Leads",
        description: "Leads captured or linked within a specific event.",
      },
      {
        key: "event_scoped.expenses",
        label: "Expenses",
        description: "Expense records attached to a specific event.",
      },
      {
        key: "event_scoped.tasks",
        label: "Tasks",
        description: "Tasks assigned within the context of an event.",
      },
      {
        key: "event_scoped.assets",
        label: "Assets",
        description: "Files and assets uploaded to a specific event.",
      },
    ],
  },
  {
    key: "lead",
    label: "Leads",
    description: "Control who can view, create, edit, and delete leads.",
  },
  {
    key: "demo",
    label: "Demo Bookings",
    description: "Control who can view, create, edit, and delete demo bookings.",
  },
  {
    key: "expense",
    label: "Expenses",
    description: "Control who can view, create, edit, and delete expenses.",
  },
  {
    key: "budget",
    label: "Budgets",
    description: "Control who can view, create, edit, and delete budgets.",
  },
];

/** The 4 generic actions every module supports. */
export const ACTIONS = [
  {
    key: "read",
    label: "Read",
    description: "View and browse records in this module.",
    icon: "eye",
  },
  {
    key: "create",
    label: "Create",
    description: "Add new records to this module.",
    icon: "plus",
  },
  {
    key: "edit",
    label: "Edit",
    description: "Modify existing records in this module.",
    icon: "pencil",
  },
  {
    key: "delete",
    label: "Delete",
    description: "Permanently remove records from this module.",
    icon: "trash",
  },
] as const;

export type ActionKey = (typeof ACTIONS)[number]["key"];
