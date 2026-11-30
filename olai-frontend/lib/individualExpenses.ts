import apiClient from "@/lib/apiClient";

const GROUP_ID = "individual-expense-bills";
const MAX_BYTES = 20 * 1024 * 1024;

export type IndividualExpenseLineItem = {
  id?: string;
  description: string;
  quantity: string;
  unit_price: string;
  amount: string;
};

export type IndividualExpense = {
  id: string;
  title: string;
  spent_on: string;
  currency: string;
  category: string;
  notes: string;
  amount: string;
  bill_file_url: string;
  bill_file_name: string;
  bill_content_type: string;
  line_items: IndividualExpenseLineItem[];
  created_by: string;
  created_by_email: string;
  created_at: string;
  updated_at: string;
};

export type IndividualExpenseSummary = {
  count: number;
  month_count: number;
  month_total: string;
  currency: string;
  mixed_currency: boolean;
  by_category: { category: string; total: string }[];
};

export type IndividualExpenseInput = {
  title: string;
  spent_on: string;
  currency: string;
  category: string;
  notes: string;
  bill_file_url: string;
  bill_file_name: string;
  bill_content_type: string;
  line_items: { description: string; quantity: string; unit_price: string; amount: string }[];
};

function base(workspaceId: string) {
  return `/v1/users/workspaces/${workspaceId}/expenses`;
}

export async function listIndividualExpenses(workspaceId: string) {
  return apiClient.get(base(workspaceId) + "/") as Promise<{
    results: IndividualExpense[];
    count: number;
  }>;
}

export async function getIndividualExpenseSummary(workspaceId: string) {
  return apiClient.get(base(workspaceId) + "/summary/") as Promise<IndividualExpenseSummary>;
}

export async function createIndividualExpense(
  workspaceId: string,
  body: IndividualExpenseInput,
) {
  return apiClient.post(base(workspaceId) + "/", body) as Promise<IndividualExpense>;
}

export async function updateIndividualExpense(
  workspaceId: string,
  expenseId: string,
  body: IndividualExpenseInput,
) {
  return apiClient.patch(
    `${base(workspaceId)}/${expenseId}/`,
    body,
  ) as Promise<IndividualExpense>;
}

export async function deleteIndividualExpense(workspaceId: string, expenseId: string) {
  return apiClient.delete(`${base(workspaceId)}/${expenseId}/`);
}

export async function uploadIndividualExpenseBill(workspaceId: string, file: File) {
  if (file.size > MAX_BYTES) {
    throw new Error("Bill must be 20 MB or smaller");
  }
  const contentType = file.type || "application/octet-stream";
  const presigned = (await apiClient.post(`/v1/${workspaceId}/attachments/presigned-url/`, {
    workspaceId,
    fileName: file.name,
    fileType: contentType,
    groupId: GROUP_ID,
  })) as { url: string; publicUrl: string };

  const uploaded = await fetch(presigned.url, {
    method: "PUT",
    headers: { "Content-Type": contentType },
    body: file,
  });
  if (!uploaded.ok) throw new Error("Bill upload failed");
  return {
    bill_file_url: presigned.publicUrl.split("?")[0],
    bill_file_name: file.name,
    bill_content_type: contentType,
  };
}
