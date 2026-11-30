export type ModuleReportDatePreset =
  | "last7"
  | "last30"
  | "quarter"
  | "year"
  | "custom";

export type ModuleReportBreakdownItem = {
  key: string;
  label: string;
  count: number;
};

export type ModuleReportSeriesPoint = {
  date: string;
  label?: string;
  count: number;
};

export type SavedReportView = {
  id: string;
  title: string;
  filters: Record<string, string>;
  createdAt?: string;
};

export type DemoBookingsReportResponse = {
  kpis: {
    total: number;
    completed: number;
    converted: number;
    conversion_rate_percent: number;
    no_show_count: number;
    no_show_rate_percent: number;
  };
  breakdowns: {
    by_status: ModuleReportBreakdownItem[];
    by_source: ModuleReportBreakdownItem[];
    by_mode: ModuleReportBreakdownItem[];
  };
  series: ModuleReportSeriesPoint[];
  meta: {
    start: string;
    end: string;
    workspace_event_id?: string | null;
    status?: string | null;
    source?: string | null;
    mode?: string | null;
    sales_rep?: string | null;
  };
};

export type LeadsReportResponse = {
  kpis: {
    total: number;
    qualified: number;
    won: number;
    win_rate_percent: number;
    total_attendees?: number;
    new_attendees?: number;
    returning_attendees?: number;
    new_pct?: number;
    returning_pct?: number;
  };
  breakdowns: {
    by_status: ModuleReportBreakdownItem[];
    by_source: ModuleReportBreakdownItem[];
    by_audience?: ModuleReportBreakdownItem[];
  };
  series: ModuleReportSeriesPoint[];
  meta: {
    start: string;
    end: string;
    status?: string | null;
    source?: string | null;
    event_id?: string | null;
    team_id?: string | null;
  };
};

export type ExpensesBudgetVsActualItem = {
  key: string;
  label: string;
  budget: number;
  spent: number;
};

export type ExpensesReportResponse = {
  kpis: {
    total_count: number;
    total_spend: number;
    approved_spend: number;
    pending_count: number;
  };
  breakdowns: {
    by_category: ModuleReportBreakdownItem[];
    by_status: ModuleReportBreakdownItem[];
  };
  series: ModuleReportSeriesPoint[];
  budget_vs_actual: ExpensesBudgetVsActualItem[];
  meta: {
    start: string;
    end: string;
    currency?: string;
    status?: string | null;
    category?: string | null;
    event?: string | null;
  };
};

export type BudgetsReportResponse = {
  kpis: {
    budget_count: number;
    total_budget: number;
    total_spent: number;
    total_remaining: number;
    total_committed: number;
    utilization_percent: number;
  };
  breakdowns: {
    by_health: ModuleReportBreakdownItem[];
  };
  series: ModuleReportSeriesPoint[];
  budget_vs_actual: ExpensesBudgetVsActualItem[];
  meta: {
    start: string;
    end: string;
    currency?: string;
    event?: string | null;
    health?: string | null;
  };
};

export type EventsReportResponse = {
  kpis: {
    total_events: number;
    active_count: number;
    completed_count: number;
    total_allocated_budget: number;
    total_leads: number;
    total_demo_bookings: number;
  };
  breakdowns: {
    by_status: ModuleReportBreakdownItem[];
    by_category: ModuleReportBreakdownItem[];
    by_event_type: ModuleReportBreakdownItem[];
    by_company_participation?: ModuleReportBreakdownItem[];
  };
  series: ModuleReportSeriesPoint[];
  meta: {
    start: string;
    end: string;
    currency?: string;
    segment?: string | null;
    category?: string | null;
    event_type?: string | null;
    team_id?: string | null;
  };
};
