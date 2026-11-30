import { useCallback, useState } from "react";
import toast from "react-hot-toast";
import apiClient from "@/lib/apiClient";
import { downloadModuleReportCsv } from "@/components/reports/lib/module-report-csv-export";

export type ModuleReportExportModule =
  | "demo-bookings"
  | "leads"
  | "expenses"
  | "budgets"
  | "events";

type UseModuleReportExportOptions = {
  workspaceId: string;
  module: ModuleReportExportModule;
  reportTitle: string;
  data: unknown;
  filters: Record<string, string>;
};

export function useModuleReportExport({
  workspaceId,
  module,
  reportTitle,
  data,
  filters,
}: UseModuleReportExportOptions) {
  const [exportingCsv, setExportingCsv] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);

  const exportCsv = useCallback(() => {
    if (!data) {
      toast.error("Report data is not loaded yet");
      return;
    }
    setExportingCsv(true);
    try {
      downloadModuleReportCsv(reportTitle, data as Parameters<typeof downloadModuleReportCsv>[1]);
      toast.success("Report exported to CSV");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "CSV export failed");
    } finally {
      setExportingCsv(false);
    }
  }, [data, reportTitle]);

  const exportPdf = useCallback(async () => {
    if (!workspaceId) return;
    setExportingPdf(true);
    try {
      await apiClient.downloadModuleReportPdf(workspaceId, module, filters);
      toast.success("Report downloaded as PDF");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "PDF export failed");
    } finally {
      setExportingPdf(false);
    }
  }, [workspaceId, module, filters]);

  return {
    exportCsv,
    exportPdf,
    exportingCsv,
    exportingPdf,
    isExporting: exportingCsv || exportingPdf,
  };
}
