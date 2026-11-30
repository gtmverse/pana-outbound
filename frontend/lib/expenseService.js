import apiClient from "./apiClient";

const expenseService = {
  // Expense Categories — /v1/{workspaceId}/expenses/categories/
  getCategories: async (workspaceId, params = {}) => {
    const response = await apiClient.get(
      `/v1/${workspaceId}/expenses/categories/`,
      { params },
    );
    return response.results || response;
  },

  createExpenseCategory: async (workspaceId, data) => {
    return await apiClient.post(
      `/v1/${workspaceId}/expenses/categories/`,
      data,
    );
  },

  updateExpenseCategory: async (workspaceId, categoryId, data) => {
    return await apiClient.patch(
      `/v1/${workspaceId}/expenses/categories/${categoryId}/`,
      data,
    );
  },

  deleteExpenseCategory: async (workspaceId, categoryId) => {
    return await apiClient.delete(
      `/v1/${workspaceId}/expenses/categories/${categoryId}/`,
    );
  },

  // Invoices — /v1/{workspaceId}/expenses/invoices/
  getInvoices: async (workspaceId) => {
    const response = await apiClient.get(
      `/v1/${workspaceId}/expenses/invoices/`,
    );
    return response.results || response;
  },

  getInvoice: async (workspaceId, invoiceId) => {
    return await apiClient.get(
      `/v1/${workspaceId}/expenses/invoices/${invoiceId}/`,
    );
  },

  getInvoiceOcrResult: async (workspaceId, invoiceId) => {
    return await apiClient.get(
      `/v1/${workspaceId}/expenses/invoices/${invoiceId}/ocr-result/`,
    );
  },

  /**
   * Polls the OCR result endpoint until processing is complete or failed.
   * @param {string} workspaceId
   * @param {string} invoiceId
   * @param {object} options
   * @param {number} [options.intervalMs=3000]   - polling interval in ms
   * @param {number} [options.maxAttempts=20]    - max polls before giving up
   * @param {function} [options.onStatusChange]  - called with each status update
   * @returns {Promise<object>} resolved OCR result object
   */
  pollInvoiceOcr: (workspaceId, invoiceId, options = {}) => {
    const { intervalMs = 3000, maxAttempts = 20, onStatusChange } = options;
    return new Promise((resolve, reject) => {
      let attempts = 0;
      const poll = async () => {
        try {
          attempts += 1;
          const result = await expenseService.getInvoiceOcrResult(
            workspaceId,
            invoiceId,
          );
          onStatusChange?.(result.ocr_status);

          if (
            result.ocr_status === "completed" ||
            result.ocr_status === "failed"
          ) {
            resolve(result);
            return;
          }

          if (attempts >= maxAttempts) {
            reject(new Error("OCR processing timed out. Please try again."));
            return;
          }

          setTimeout(poll, intervalMs);
        } catch (err) {
          reject(err);
        }
      };
      setTimeout(poll, intervalMs);
    });
  },

  uploadInvoice: async (workspaceId, file, onProgress) => {
    // 1. Get presigned URL from the attachment endpoint
    const presignedResponse = await apiClient.post(
      `/v1/${workspaceId}/attachments/presigned-url/`,
      {
        workspaceId,
        fileName: file.name,
        fileType: file.type,
        groupId: "invoices",
      },
    );

    const { url: uploadUrl, s3Key, publicUrl } = presignedResponse;

    // 2. PUT file bytes directly to S3
    onProgress?.(10);
    const uploadResponse = await fetch(uploadUrl, {
      method: "PUT",
      headers: { "Content-Type": file.type },
      body: file,
    });
    if (!uploadResponse.ok) throw new Error("S3 Upload failed");
    onProgress?.(60);

    onProgress?.(70);

    // 3. Create invoice record — include s3_key so the backend never has to
    //    re-derive it from the public URL (avoids NoSuchKey parsing errors).
    const newInvoice = await apiClient.post(
      `/v1/${workspaceId}/expenses/invoices/`,
      {
        file_url: publicUrl,
        s3_key: s3Key,
        file_type: file.type.includes("pdf") ? "pdf" : "image",
        file_size: file.size,
      },
    );

    onProgress?.(90);

    // 4. Register an Attachment record with the correct invoice ID so the
    //    file is tracked in the attachment system and shows up on the expense
    //    detail page (module="expense_invoice", module_id=invoice.id).
    const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
    const broadType = ["jpg", "jpeg", "png", "gif", "webp"].includes(ext)
      ? "image"
      : ["pdf", "doc", "docx", "txt"].includes(ext)
        ? "document"
        : "other";

    const attachmentForm = new FormData();
    attachmentForm.append("module", "expense_invoice");
    attachmentForm.append("module_id", newInvoice.id);
    attachmentForm.append("file_name", file.name);
    attachmentForm.append("file_size", String(file.size));
    attachmentForm.append("mime_type", file.type);
    attachmentForm.append("s3_key", s3Key);
    attachmentForm.append("type", broadType);
    attachmentForm.append("extension_type", ext);

    // Fire-and-forget — don't block OCR on attachment registration
    apiClient
      .post(`/v1/${workspaceId}/attachments/`, attachmentForm)
      .catch(() => {
        /* non-critical */
      });

    onProgress?.(100);
    return newInvoice;
  },

  // Expense field choices (status, payment_method enums from backend)
  getExpenseFieldChoices: async (workspaceId) => {
    return await apiClient.get(
      `/v1/${workspaceId}/expenses/items/field-choices/`,
    );
  },

  // Expenses — /v1/{workspaceId}/expenses/items/
  /**
   * All matching expenses (fetches every page). Use for dashboards / event totals.
   * For paged UI, use getExpensesPage.
   */
  getExpenses: async (workspaceId, params = {}) => {
    const page_size = 100;
    const first = await apiClient.get(`/v1/${workspaceId}/expenses/items/`, {
      params: { ...params, page: 1, page_size },
    });
    if (Array.isArray(first)) return first;
    if (!first?.results) return [];
    const merged = [...first.results];
    const total =
      typeof first.count === "number" ? first.count : merged.length;
    let page = 2;
    while (merged.length < total) {
      const r = await apiClient.get(`/v1/${workspaceId}/expenses/items/`, {
        params: { ...params, page, page_size },
      });
      const batch = Array.isArray(r?.results) ? r.results : [];
      merged.push(...batch);
      if (batch.length < page_size) break;
      page += 1;
      if (page > 500) break;
    }
    return merged;
  },

  /** Single page for list UI: `{ results, count }`. */
  getExpensesPage: async (workspaceId, params = {}, options = {}) => {
    const response = await apiClient.get(`/v1/${workspaceId}/expenses/items/`, {
      params,
      ...options,
    });
    if (response && Array.isArray(response.results)) {
      return {
        results: response.results,
        count: typeof response.count === "number" ? response.count : 0,
      };
    }
    const flat = Array.isArray(response) ? response : [];
    return { results: flat, count: flat.length };
  },

  getExpense: async (workspaceId, expenseId) => {
    return await apiClient.get(
      `/v1/${workspaceId}/expenses/items/${expenseId}/`,
    );
  },

  createExpense: async (workspaceId, data) => {
    return await apiClient.post(`/v1/${workspaceId}/expenses/items/`, data);
  },

  updateExpense: async (workspaceId, expenseId, data) => {
    return await apiClient.patch(
      `/v1/${workspaceId}/expenses/items/${expenseId}/`,
      data,
    );
  },

  deleteExpense: async (workspaceId, expenseId) => {
    return await apiClient.delete(
      `/v1/${workspaceId}/expenses/items/${expenseId}/`,
    );
  },

  getActivityLog: async (workspaceId, expenseId) => {
    const response = await apiClient.get(
      `/v1/${workspaceId}/expenses/items/${expenseId}/activity-log/`,
    );
    return Array.isArray(response)
      ? response
      : (response?.data ?? response?.results ?? []);
  },

  deleteInvoice: async (workspaceId, invoiceId) => {
    return await apiClient.delete(
      `/v1/${workspaceId}/expenses/invoices/${invoiceId}/`,
    );
  },

  deleteExpenseItem: async (workspaceId, expenseId, itemId) => {
    return await apiClient.delete(
      `/v1/${workspaceId}/expenses/items/${expenseId}/line-items/${itemId}/`,
    );
  },

  approveExpense: async (workspaceId, expenseId) => {
    return await apiClient.post(
      `/v1/${workspaceId}/expenses/items/${expenseId}/approve/`,
    );
  },

  rejectExpense: async (workspaceId, expenseId, reason = "") => {
    return await apiClient.post(
      `/v1/${workspaceId}/expenses/items/${expenseId}/reject/`,
      { reason },
    );
  },

  bulkApproveExpenses: async (workspaceId, expenseIds) => {
    return await apiClient.post(`/v1/${workspaceId}/expenses/bulk-approve/`, {
      expense_ids: expenseIds,
    });
  },

  bulkRejectExpenses: async (workspaceId, expenseIds, reason = "") => {
    return await apiClient.post(`/v1/${workspaceId}/expenses/bulk-reject/`, {
      expense_ids: expenseIds,
      reason,
    });
  },

  bulkDeleteExpenses: async (workspaceId, expenseIds) => {
    return await apiClient.post(`/v1/${workspaceId}/expenses/bulk-delete/`, {
      expense_ids: expenseIds,
    });
  },

  bulkDeleteBudgets: async (workspaceId, budgetIds) => {
    return await apiClient.post(
      `/v1/${workspaceId}/expenses/budgets/bulk-delete/`,
      { budget_ids: budgetIds },
    );
  },

  // Budgets — /v1/{workspaceId}/expenses/budgets/
  /**
   * All budgets (every page). For charts, ROI, and rare fallbacks — not for list UI.
   */
  getBudgets: async (workspaceId, params = {}) => {
    const page_size = 100;
    const first = await apiClient.get(`/v1/${workspaceId}/expenses/budgets/`, {
      params: { ...params, page: 1, page_size },
    });
    if (Array.isArray(first)) return first;
    if (!first?.results) return [];
    const merged = [...first.results];
    const total =
      typeof first.count === "number" ? first.count : merged.length;
    let page = 2;
    while (merged.length < total) {
      const r = await apiClient.get(`/v1/${workspaceId}/expenses/budgets/`, {
        params: { ...params, page, page_size },
      });
      const batch = Array.isArray(r?.results) ? r.results : [];
      merged.push(...batch);
      if (batch.length < page_size) break;
      page += 1;
      if (page > 500) break;
    }
    return merged;
  },

  /** Single page for budgets table: `{ results, count }`. */
  getBudgetsPage: async (workspaceId, params = {}, options = {}) => {
    const response = await apiClient.get(
      `/v1/${workspaceId}/expenses/budgets/`,
      { params, ...options },
    );
    if (response && Array.isArray(response.results)) {
      return {
        results: response.results,
        count: typeof response.count === "number" ? response.count : 0,
      };
    }
    const flat = Array.isArray(response) ? response : [];
    return { results: flat, count: flat.length };
  },

  getBudget: async (workspaceId, budgetId) => {
    return await apiClient.get(
      `/v1/${workspaceId}/expenses/budgets/${budgetId}/`,
    );
  },

  getBudgetLinkedEventIds: async (workspaceId) => {
    const r = await apiClient.get(
      `/v1/${workspaceId}/expenses/budgets/linked-event-ids/`,
    );
    return Array.isArray(r.event_ids) ? r.event_ids : [];
  },

  getBudgetSummary: async (workspaceId, budgetId) => {
    return await apiClient.get(
      `/v1/${workspaceId}/expenses/budgets/${budgetId}/summary/`,
    );
  },

  createBudget: async (workspaceId, data) => {
    return await apiClient.post(`/v1/${workspaceId}/expenses/budgets/`, data);
  },

  updateBudget: async (workspaceId, budgetId, data) => {
    return await apiClient.patch(
      `/v1/${workspaceId}/expenses/budgets/${budgetId}/`,
      data,
    );
  },

  getWorkspaceSummary: async (workspaceId) => {
    return await apiClient.get(
      `/v1/${workspaceId}/expenses/budgets/workspace-summary/`,
    );
  },

  // ROI endpoints
  getEventExpenseRoi: async (workspaceId, eventId) => {
    return await apiClient.get(
      `/v1/${workspaceId}/expenses/roi/event/${eventId}/`,
    );
  },

  getExpensesWithoutEventRoi: async (workspaceId) => {
    return await apiClient.get(
      `/v1/${workspaceId}/expenses/roi/general/`,
    );
  },

  getWorkspaceExpenseRoi: async (workspaceId) => {
    return await apiClient.get(
      `/v1/${workspaceId}/expenses/roi/workspace/`,
    );
  },

  getCategoryTotals: async (workspaceId, eventId = null) => {
    const params = eventId ? { event_id: eventId } : {};
    return await apiClient.get(
      `/v1/${workspaceId}/expenses/roi/categories/`,
      { params },
    );
  },

  deleteBudget: async (workspaceId, budgetId) => {
    return await apiClient.delete(
      `/v1/${workspaceId}/expenses/budgets/${budgetId}/`,
    );
  },

  /**
   * Download expense report as PDF (generated on backend).
   */
  downloadExpenseReportPdf: async (workspaceId) => {
    const blob = await apiClient.getBlob(
      `/v1/${workspaceId}/expenses/report/pdf/`,
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `expense-report-${new Date().toISOString().split("T")[0]}.pdf`;
    a.click();
    URL.revokeObjectURL(url);
  },
};

export default expenseService;
