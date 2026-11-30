// @ts-nocheck
import { useMemo, useState } from "react";
import useSWR, { mutate } from "swr";
import { InlineLoader } from "@/components/ui/loader";
import SettingsLayout from "@/components/settings/settings-layout";
import { apiClient } from "@/lib/apiClient";
import TemplatePreview from "@/components/email-templates/template-preview";
import {
  EmailTemplateEditorSheet,
} from "@/components/email-templates/email-template-editor-sheet";
import { DeleteDialog } from "@/components/ui/delete-dialog";
import { SettingsTableRowActions } from "@/components/settings/settings-table-row-actions";
import toast from "react-hot-toast";
import { useSettingsListControls } from "@/lib/useSettingsListControls";
import {
  formatSettingsDateTime,
  SettingsEntityPageHeader,
  SettingsEntitySearch,
  SettingsEntityTableShell,
  SettingsEntityTableHead,
  SettingsEntityTableCell,
  SettingsEntityEmptyRow,
  SettingsEntityLoadingRow,
  SettingsEntityPagination,
  SettingsPrimaryButton,
} from "@/components/settings/settings-entity-ui";
import { useWorkspaceAdminSettingsAccess } from "@/lib/permissions";
import { TableBody, TableHeader, TableRow } from "@/components/ui/table";
import { TooltipProvider } from "@/components/ui/tooltip";
import { MailboxRequiredBanner } from "@/components/integrations/MailboxRequiredBanner";
import { cn } from "@/lib/utils";

/** Olai: only external lead-created thank-you emails. */
const EXTERNAL_LEAD_TRIGGER = "lead_created";

function hasExternalLeadTrigger(template) {
  return (template?.triggers || []).some(
    (t) => t.trigger_type === EXTERNAL_LEAD_TRIGGER,
  );
}

function StatusBadge({ active }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium",
        active ? "bg-emerald-50 text-emerald-700" : "bg-gray-100 text-gray-600",
      )}
    >
      {active ? "Active" : "Inactive"}
    </span>
  );
}

export default function EmailTemplatesPage() {
  const { data: userProfile } = useSWR("user-profile", () => apiClient.getMe());
  const workspaceId = userProfile?.active_workspace?.id;
  const { canManage } = useWorkspaceAdminSettingsAccess(userProfile, workspaceId);

  const [isEditorOpen, setIsEditorOpen] = useState(false);
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const [templateToDelete, setTemplateToDelete] = useState(null);
  const [editingTemplate, setEditingTemplate] = useState(null);
  const [editorInitialValues, setEditorInitialValues] = useState(null);
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  const [previewTemplate, setPreviewTemplate] = useState(null);

  const {
    data: templatesData,
    isLoading: templatesLoading,
  } = useSWR(
    workspaceId ? `email-templates-${workspaceId}-lead` : null,
    () => apiClient.getEmailTemplates(workspaceId, "lead"),
  );

  const templates = useMemo(() => {
    const all = Array.isArray(templatesData)
      ? templatesData
      : templatesData?.results || [];
    return all.filter(hasExternalLeadTrigger);
  }, [templatesData]);

  const {
    search: listSearch,
    setSearch: setListSearch,
    paginatedItems: paginatedTemplates,
    totalCount: templatesTotalCount,
    currentPage: templatesPage,
    setCurrentPage: setTemplatesPage,
    pageSize: templatesPageSize,
    setPageSize: setTemplatesPageSize,
    totalPages: templatesTotalPages,
    rangeStart: templatesRangeStart,
    rangeEnd: templatesRangeEnd,
    isSearching: isTemplatesSearching,
  } = useSettingsListControls(templates, {
    searchAccessor: (template) =>
      [template.name, template.subject].filter(Boolean).join(" "),
  });

  const handleCreateNew = () => {
    setEditingTemplate(null);
    setEditorInitialValues({
      category: "lead",
      trigger_type: EXTERNAL_LEAD_TRIGGER,
      name: "Lead follow-up",
    });
    setIsEditorOpen(true);
  };

  const handleEdit = (template) => {
    setEditingTemplate(template);
    setEditorInitialValues(null);
    setIsEditorOpen(true);
  };

  const handlePreview = (template) => {
    setPreviewTemplate(template);
    setIsPreviewOpen(true);
  };

  const handleDeleteClick = (template) => {
    setTemplateToDelete(template);
    setIsDeleteDialogOpen(true);
  };

  const handleDeleteConfirm = async () => {
    if (!templateToDelete) return;
    try {
      await apiClient.deleteEmailTemplate(workspaceId, templateToDelete.id);
      toast.success("Template deleted");
      mutate(`email-templates-${workspaceId}-lead`);
      setIsDeleteDialogOpen(false);
      setTemplateToDelete(null);
    } catch (err) {
      toast.error(err.message || "Failed to delete template");
    }
  };

  const handleEditorSuccess = () => {
    mutate(`email-templates-${workspaceId}-lead`);
  };

  const colSpan = canManage ? 5 : 4;

  return (
    <SettingsLayout activeSection="/settings/email-templates">
      <TooltipProvider delayDuration={200}>
        <div className="mx-auto max-w-5xl px-8 py-8">
          <SettingsEntityPageHeader
            title="Email templates"
            subtitle="External follow-up email sent to a lead when they are captured."
            canManage={canManage}
            action={
              <SettingsPrimaryButton onClick={handleCreateNew}>
                Create template
              </SettingsPrimaryButton>
            }
          />

          <MailboxRequiredBanner
            workspaceId={workspaceId}
            className="mb-4"
            canManage={canManage}
            title="Mailbox required to email leads"
            description="Lead follow-up emails are sent from your connected workspace mailbox. Connect one or these emails will not send."
          />

          <SettingsEntitySearch
            value={listSearch}
            onChange={setListSearch}
            placeholder="Search templates…"
          />

          <SettingsEntityTableShell>
            <TableHeader>
              <TableRow className="border-b border-gray-100 bg-gray-50/80 hover:bg-gray-50/80">
                <SettingsEntityTableHead>Name</SettingsEntityTableHead>
                <SettingsEntityTableHead>Trigger</SettingsEntityTableHead>
                <SettingsEntityTableHead>Status</SettingsEntityTableHead>
                <SettingsEntityTableHead>Updated</SettingsEntityTableHead>
                {canManage ? (
                  <SettingsEntityTableHead className="w-[5.5rem] text-right">
                    <span className="sr-only">Actions</span>
                  </SettingsEntityTableHead>
                ) : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {templatesLoading ? (
                <SettingsEntityLoadingRow
                  colSpan={colSpan}
                  label={
                    <div className="flex items-center justify-center gap-2">
                      <InlineLoader />
                      <span>Loading templates…</span>
                    </div>
                  }
                />
              ) : null}
              {!templatesLoading && templates.length === 0 ? (
                <SettingsEntityEmptyRow colSpan={colSpan}>
                  No lead follow-up templates yet. Create one to email leads when
                  they are captured.
                </SettingsEntityEmptyRow>
              ) : null}
              {!templatesLoading &&
              templates.length > 0 &&
              paginatedTemplates.length === 0 ? (
                <SettingsEntityEmptyRow colSpan={colSpan}>
                  {isTemplatesSearching
                    ? "No templates match your search."
                    : "No templates on this page."}
                </SettingsEntityEmptyRow>
              ) : null}
              {!templatesLoading &&
                paginatedTemplates.map((template) => (
                  <TableRow
                    key={template.id}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        handlePreview(template);
                      }
                    }}
                    onClick={() => handlePreview(template)}
                    className="group cursor-pointer border-b border-gray-100 last:border-0 hover:bg-gray-50/60"
                  >
                    <SettingsEntityTableCell>
                      <div>
                        <span className="font-medium text-gray-900">
                          {template.name}
                        </span>
                        <p className="mt-0.5 max-w-xs truncate text-xs text-gray-500">
                          {template.subject}
                        </p>
                      </div>
                    </SettingsEntityTableCell>
                    <SettingsEntityTableCell>
                      Lead created (external)
                    </SettingsEntityTableCell>
                    <SettingsEntityTableCell>
                      <StatusBadge active={template.is_active} />
                    </SettingsEntityTableCell>
                    <SettingsEntityTableCell className="whitespace-nowrap tabular-nums">
                      {formatSettingsDateTime(template.updated_at)}
                    </SettingsEntityTableCell>
                    {canManage ? (
                      <SettingsEntityTableCell className="text-right">
                        <div onClick={(e) => e.stopPropagation()}>
                          <SettingsTableRowActions
                            onEdit={() => handleEdit(template)}
                            onDelete={
                              template.is_default
                                ? undefined
                                : () => handleDeleteClick(template)
                            }
                            editLabel="Edit"
                            deleteLabel="Delete"
                          />
                        </div>
                      </SettingsEntityTableCell>
                    ) : null}
                  </TableRow>
                ))}
            </TableBody>
          </SettingsEntityTableShell>

          <SettingsEntityPagination
            show={!templatesLoading}
            rangeStart={templatesRangeStart}
            rangeEnd={templatesRangeEnd}
            totalCount={templatesTotalCount}
            currentPage={templatesPage}
            totalPages={templatesTotalPages}
            onPageChange={setTemplatesPage}
            pageSize={templatesPageSize}
            onPageSizeChange={setTemplatesPageSize}
            itemLabel="template"
          />
        </div>
      </TooltipProvider>

      <EmailTemplateEditorSheet
        open={isEditorOpen}
        onOpenChange={setIsEditorOpen}
        workspaceId={workspaceId}
        template={editingTemplate}
        initialValues={editorInitialValues}
        lockCategory
        lockTrigger
        allowedTriggerTypes={[EXTERNAL_LEAD_TRIGGER]}
        onSuccess={handleEditorSuccess}
      />

      <DeleteDialog
        open={isDeleteDialogOpen}
        onOpenChange={setIsDeleteDialogOpen}
        onConfirm={handleDeleteConfirm}
        title="Delete template?"
        description={
          templateToDelete
            ? `"${templateToDelete.name}" will be permanently deleted.`
            : ""
        }
      />

      <TemplatePreview
        template={previewTemplate}
        workspaceId={workspaceId}
        isOpen={isPreviewOpen}
        onClose={() => {
          setIsPreviewOpen(false);
          setPreviewTemplate(null);
        }}
      />
    </SettingsLayout>
  );
}

EmailTemplatesPage.getLayout = function getLayout(page) {
  return page;
};
