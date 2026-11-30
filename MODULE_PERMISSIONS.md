# Module Permissions Configuration

This file defines the role permission matrix and defaults that are managed through Settings > Permissions.

## Current Phase Scope

This document describes the **role permission matrix** stored on `Role.permissions` and managed in Settings → Roles & Permissions.

| Layer | Status |
|-------|--------|
| **Database** | `Role.permissions` JSON per workspace role |
| **Backend** | Enforced via `common/permissions_service.py` and DRF mixins (`common/mixins.py`) |
| **Frontend** | `usePermissions()` in `frontend/lib/permissions.ts` — UX only (hide buttons/tabs); backend is source of truth |

Frontend alignment:
- Global **403 toast** in `apiClient` (`silent403` to opt out)
- Module **Reports** tabs hidden without `{module}.read`
- Settings **event content** (categories, types, tags, forms, landing pages) gated on `event.edit` / `event.create`
- Settings **admin write** (custom fields, lead statuses, email templates, domains) gated on workspace admin
- Event detail tabs filtered by `event_scoped.*.read`; QR/social cards use `event_scoped.assets.*`

Legacy note: the original permissions phase was UI configuration only; backend enforcement is complete on branch `security/expense-approval`.

## 1) Roles

Current workspace roles:
- `admin`
- `event_manager`
- `sales_rep`
- `finance`
- `viewer`

## 2) Permission Key Catalog

Use action keys in `module.action` style.

### Event
- `event.view_list`
- `event.view_detail`
- `event.create`
- `event.update`
- `event.delete`
- `event.publish`
- `event.unpublish`
- `event.sync_calendar`
- `event.manage_assets`
- `event.view_activity`

### Lead
- `lead.view_list`
- `lead.view_detail`
- `lead.create`
- `lead.update`
- `lead.delete`
- `lead.assign_owner`
- `lead.change_status`
- `lead.import_csv`
- `lead.ocr_capture`
- `lead.enrich_apollo`
- `lead.view_activity`
- `lead.view_tasks`
- `lead.manage_tasks`
- `lead.view_demo_bookings`
- `lead.manage_demo_bookings`

### Demo Booking
- `demo.view_list`
- `demo.view_detail`
- `demo.create`
- `demo.update`
- `demo.delete`
- `demo.assign_sales_rep`
- `demo.change_status`
- `demo.convert_to_lead`

### Expense
- `expense.view_list`
- `expense.view_detail`
- `expense.create`
- `expense.update`
- `expense.delete`
- `expense.approve`
- `expense.manage_invoices`
- `expense.view_activity`
- `expense.view_roi_summary`
- `expense.download_report_pdf`

### Budget
- `budget.view_list`
- `budget.view_detail`
- `budget.create`
- `budget.update`
- `budget.delete`
- `budget.view_summary`
- `budget.view_linked_event_ids`

### Event-Scoped Submodules

#### Event -> Leads
- `event.leads.view`
- `event.leads.create`
- `event.leads.update`
- `event.leads.delete`
- `event.leads.assign`
- `event.leads.import_csv`
- `event.leads.ocr`
- `event.leads.enrich`
- `event.leads.view_activity`

#### Event -> Expenses
- `event.expenses.view`
- `event.expenses.create`
- `event.expenses.update`
- `event.expenses.delete`
- `event.expenses.approve`
- `event.expenses.manage_invoices`
- `event.expenses.view_activity`
- `event.expenses.view_roi`

#### Event -> Tasks
- `event.tasks.view`
- `event.tasks.create`
- `event.tasks.update`
- `event.tasks.delete`
- `event.tasks.bulk_update`
- `event.tasks.bulk_delete`
- `event.tasks.assign`
- `event.tasks.change_status`
- `event.tasks.manage_groups`

#### Event -> Assets
- `event.assets.view`
- `event.assets.upload`
- `event.assets.delete`
- `event.assets.manage_folders`

## 3) Default Permission Presets

### Admin
- All permission keys: `true`

### Event Manager
- Event + Lead + Demo + Event Leads/Tasks/Assets: mostly `true`
- Expense/Budget: mostly view-only

### Sales Rep
- Lead + Demo: mostly `true`
- Event: mostly view/update limited
- Event Expenses/Budgets: mostly `false` or view-only

### Finance
- Expense + Budget + Event Expenses: mostly `true`
- Event/Lead/Demo/Event Tasks/Assets: mostly view-only

### Viewer
- View permissions only: `true`
- Create/update/delete/approve/import/convert/sync: `false`

## 4) Suggested Storage Shape (`Role.permissions`)

```json
{
  "event": {
    "view_list": true,
    "view_detail": true,
    "create": false,
    "update": false,
    "delete": false,
    "publish": false,
    "unpublish": false,
    "sync_calendar": false,
    "manage_assets": false,
    "view_activity": true
  },
  "lead": {
    "view_list": true,
    "view_detail": true,
    "create": false,
    "update": false,
    "delete": false,
    "assign_owner": false,
    "change_status": false,
    "import_csv": false,
    "ocr_capture": false,
    "enrich_apollo": false,
    "view_activity": true,
    "view_tasks": true,
    "manage_tasks": false,
    "view_demo_bookings": true,
    "manage_demo_bookings": false
  },
  "demo": {
    "view_list": true,
    "view_detail": true,
    "create": false,
    "update": false,
    "delete": false,
    "assign_sales_rep": false,
    "change_status": false,
    "convert_to_lead": false
  },
  "expense": {
    "view_list": true,
    "view_detail": true,
    "create": false,
    "update": false,
    "delete": false,
    "approve": false,
    "manage_invoices": false,
    "view_activity": true,
    "view_roi_summary": true,
    "download_report_pdf": false
  },
  "budget": {
    "view_list": true,
    "view_detail": true,
    "create": false,
    "update": false,
    "delete": false,
    "view_summary": true,
    "view_linked_event_ids": true
  },
  "event_scoped": {
    "leads": {
      "view": true,
      "create": false,
      "update": false,
      "delete": false,
      "assign": false,
      "import_csv": false,
      "ocr": false,
      "enrich": false,
      "view_activity": true
    },
    "expenses": {
      "view": true,
      "create": false,
      "update": false,
      "delete": false,
      "approve": false,
      "manage_invoices": false,
      "view_activity": true,
      "view_roi": true
    },
    "tasks": {
      "view": true,
      "create": false,
      "update": false,
      "delete": false,
      "bulk_update": false,
      "bulk_delete": false,
      "assign": false,
      "change_status": false,
      "manage_groups": false
    },
    "assets": {
      "view": true,
      "upload": false,
      "delete": false,
      "manage_folders": false
    }
  }
}
```

## 5) Settings > Permissions UI Requirements (Current Phase)

- Add `Permissions` tab under Settings sidebar.
- Right panel should include:
  - Page title.
  - Short description.
  - Role selector (or role list).
  - Permission matrix with checkbox at right end for each permission.
- Checking/unchecking must update and persist `Role.permissions` immediately (or on explicit Save button, depending on final UX decision).
- Load defaults for:
  - Existing roles when `permissions` is empty/missing.
  - Newly created roles using preset mapping.

## 6) Deferred to Next Phase

- Module/API-level enforcement checks and 403 responses.
- Frontend route/action guards.
- Permission middleware/decorators.
- Scoped ownership checks (`own/team/all`) and ABAC conditions.
- Permission versioning/rollback and advanced simulation tooling.
