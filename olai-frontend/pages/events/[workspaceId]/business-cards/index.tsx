import MainLayout from "@/components/main-layout";
import Link from "next/link";
import { useRouter } from "next/router";
import useSWR from "swr";
import apiClient from "@/lib/apiClient";
import { Plus, AlertCircle, UserPlus } from "lucide-react";
import {
  HiOutlineIdentification,
  HiOutlineRectangleStack,
} from "react-icons/hi2";
import { MdOutlineAssignmentInd } from "react-icons/md";
import { cn } from "@/lib/utils";
import { SectionLoader } from "@/components/ui/loader";
import { useState, useCallback, useEffect, useMemo, type ReactNode } from "react";
import {
  BusinessCard,
  BusinessCardConfiguration,
} from "@/components/business-cards/types";
import CreateCardModal from "@/components/business-cards/CreateCardModal";
import { BusinessCardListCard } from "@/components/business-cards/BusinessCardListCard";
import { WorkspaceTemplateCard } from "@/components/business-cards/WorkspaceTemplateCard";
import AssignTemplateModal from "@/components/business-cards/AssignTemplateModal";
import BusinessCardWelcomeReady from "@/components/business-cards/BusinessCardWelcomeReady";
import { workspacePath } from "@/lib/workspacePath";
import { getMeUserId } from "@/lib/meProfile";

function useBusinessCards(workspaceId?: string) {
  const { data, error, isLoading, mutate } = useSWR<BusinessCard[]>(
    workspaceId
      ? `/v1/users/workspaces/${workspaceId}/business-cards/batch/`
      : null,
    async (url: string) => {
      const result = await apiClient.get(url);
      return result as BusinessCard[];
    },
  );

  return {
    cards: data || [],
    error,
    isLoading,
    mutate,
  };
}

function welcomeStorageKey(userId: string | null | undefined) {
  return userId ? `pana_bc_welcome_seen_${userId}` : "pana_bc_welcome_seen";
}

export default function BusinessCardsListPage() {
  const router = useRouter();
  const { data: userProfile } = useSWR("user-profile", () => apiClient.getMe());
  const workspaceId = userProfile?.active_workspace?.id;
  const currentUserId = getMeUserId(userProfile);
  const isWorkspaceAdmin =
    userProfile?.permissions?.is_workspace_admin === true;
  const workspaceRole = userProfile?.permissions?.workspace_role as
    | string
    | undefined;
  const canAssignTemplates =
    isWorkspaceAdmin || workspaceRole === "event_manager";

  const {
    data: templates,
    isLoading: templatesLoading,
    mutate: mutateTemplates,
  } = useSWR<BusinessCardConfiguration[]>(
    workspaceId
      ? `/v1/users/workspaces/${workspaceId}/business-card-templates/`
      : null,
    async (url) => apiClient.get(url) as Promise<BusinessCardConfiguration[]>,
  );

  const { cards, error, isLoading, mutate } = useBusinessCards(workspaceId);

  const refreshTemplates = useCallback(async () => {
    await mutateTemplates();
  }, [mutateTemplates]);

  const configuredTemplate = templates?.find((t) => t.is_active) ?? null;
  const hasTemplatesInDb = !!templates && templates.length > 0;
  const canCreateCard = hasTemplatesInDb;

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [modalMode, setModalMode] = useState<"create" | "edit" | "share">(
    "create",
  );
  const [selectedCard, setSelectedCard] = useState<BusinessCard | null>(null);
  const [createFlowTemplate, setCreateFlowTemplate] =
    useState<BusinessCardConfiguration | null>(null);
  const [editFlowTemplate, setEditFlowTemplate] =
    useState<BusinessCardConfiguration | null>(null);

  const [mainTab, setMainTab] = useState<"templates" | "cards">("templates");
  const [assignModalOpen, setAssignModalOpen] = useState(false);
  const [showWelcome, setShowWelcome] = useState(false);

  // One-shot welcome after individual onboarding (?welcome=1)
  useEffect(() => {
    if (!router.isReady) return;
    const raw = router.query.welcome;
    const welcome = Array.isArray(raw) ? raw[0] : raw;
    if (welcome !== "1") return;

    let alreadySeen = false;
    try {
      alreadySeen =
        typeof window !== "undefined" &&
        window.localStorage.getItem(welcomeStorageKey(currentUserId)) === "1";
    } catch {
      alreadySeen = false;
    }

    if (!alreadySeen) {
      setShowWelcome(true);
    }

    const nextQuery = { ...router.query };
    delete nextQuery.welcome;
    void router.replace(
      { pathname: router.pathname, query: nextQuery },
      undefined,
      { shallow: true },
    );
    // Intentionally depend on welcome query only — avoid re-running on every router identity change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router.isReady, router.query.welcome, currentUserId]);

  const myCard = useMemo(() => {
    if (!cards?.length) return null;
    if (currentUserId) {
      const mine = cards.find(
        (c) => c.user && String(c.user) === String(currentUserId),
      );
      if (mine) return mine;
    }
    return cards[0] || null;
  }, [cards, currentUserId]);

  const welcomeTemplate = useMemo(() => {
    if (!myCard) return configuredTemplate;
    return (
      templates?.find((t) => t.id === myCard.template) ||
      configuredTemplate ||
      templates?.[0] ||
      null
    );
  }, [myCard, templates, configuredTemplate]);

  const dismissWelcome = useCallback(() => {
    setShowWelcome(false);
    setMainTab("cards");
  }, []);

  // Persist "seen" only after the welcome screen is actually shown with a card.
  useEffect(() => {
    if (!showWelcome || !myCard) return;
    try {
      window.localStorage.setItem(welcomeStorageKey(currentUserId), "1");
    } catch {
      // ignore
    }
  }, [showWelcome, myCard, currentUserId]);

  // If welcome was requested but no card exists after load, fall back to the list.
  useEffect(() => {
    if (showWelcome && !isLoading && !myCard) {
      setShowWelcome(false);
      setMainTab("cards");
    }
  }, [showWelcome, isLoading, myCard]);
  const modalTemplateForEditShare =
    selectedCard && (modalMode === "edit" || modalMode === "share")
      ? templates?.find((t) => t.id === selectedCard.template) ||
        configuredTemplate ||
        templates?.[0]
      : null;

  const effectiveModalTemplate =
    modalMode === "create"
      ? createFlowTemplate || configuredTemplate || templates?.[0] || null
      : modalMode === "edit"
        ? editFlowTemplate ?? modalTemplateForEditShare
        : modalTemplateForEditShare;

  const handleCreate = () => {
    setSelectedCard(null);
    setModalMode("create");
    setEditFlowTemplate(null);
    setCreateFlowTemplate(configuredTemplate || templates?.[0] || null);
    setIsModalOpen(true);
  };

  const handleEdit = (card: BusinessCard) => {
    setShowWelcome(false);
    setSelectedCard(card);
    setModalMode("edit");
    const initialTemplate =
      templates?.find((t) => t.id === card.template) ||
      configuredTemplate ||
      templates?.[0] ||
      null;
    setEditFlowTemplate(initialTemplate);
    setIsModalOpen(true);
  };

  const handleShare = (card: BusinessCard) => {
    setShowWelcome(false);
    setSelectedCard(card);
    setModalMode("share");
    setEditFlowTemplate(null);
    setIsModalOpen(true);
  };

  const handleLeadCapture = (card: BusinessCard) => {
    setShowWelcome(false);
    const templateId =
      card.template || configuredTemplate?.id || templates?.[0]?.id;
    if (workspaceId && templateId && isWorkspaceAdmin) {
      router.push(
        workspacePath(
          workspaceId,
          `/business-cards/editor?id=${encodeURIComponent(String(templateId))}&section=lead_form`,
        ),
      );
      return;
    }
    // Members: open card edit — lead capture is configured on the workspace template
    handleEdit(card);
  };

  const closeCardModal = useCallback(() => {
    setIsModalOpen(false);
    setEditFlowTemplate(null);
  }, []);

  const showNoTemplatesForMember =
    !templatesLoading &&
    !isWorkspaceAdmin &&
    (!templates || templates.length === 0);

  if (showWelcome && !isLoading && myCard) {
    return (
      <div className="flex h-full flex-col overflow-y-auto">
        <BusinessCardWelcomeReady
          card={myCard}
          workspaceTemplate={welcomeTemplate}
          onShare={() => handleShare(myCard)}
          onEdit={() => handleEdit(myCard)}
          onLeadCapture={() => handleLeadCapture(myCard)}
          onDismiss={dismissWelcome}
        />
        {isModalOpen && effectiveModalTemplate && workspaceId ? (
          <CreateCardModal
            isOpen={isModalOpen}
            onClose={closeCardModal}
            workspaceId={workspaceId}
            workspaceName={userProfile?.active_workspace?.name || ""}
            workspaceLogoUrl={userProfile?.active_workspace?.logo_url}
            workspaceSlug={userProfile?.active_workspace?.slug}
            subdomainEnabled={
              userProfile?.active_workspace?.subdomain_enabled !== false
            }
            template={effectiveModalTemplate}
            onSuccess={(updated) => {
              void mutate();
              if (
                updated?.id &&
                selectedCard?.id &&
                String(updated.id) === String(selectedCard.id)
              ) {
                setSelectedCard(updated);
              }
            }}
            initialData={selectedCard}
            mode={modalMode}
          />
        ) : null}
      </div>
    );
  }

  if (showWelcome && isLoading) {
    return (
      <div className="flex h-full items-center justify-center p-6">
        <SectionLoader />
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col gap-6 p-6 overflow-y-auto">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center sm:gap-3">
        <div className="-mx-1 overflow-x-auto px-1 pb-0.5">
          <div
            className="flex shrink-0 items-center gap-0.5"
            role="tablist"
            aria-label="Business cards section"
          >
            {(
              [
                {
                  id: "cards" as const,
                  label: "Business cards",
                  icon: HiOutlineIdentification,
                },
                {
                  id: "templates" as const,
                  label: "Templates",
                  icon: HiOutlineRectangleStack,
                },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              const isActive = mainTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => setMainTab(tab.id)}
                  className={cn(
                    "flex items-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition-colors",
                    isActive
                      ? "bg-gray-100 text-gray-900"
                      : "text-gray-500 hover:bg-gray-50 hover:text-gray-800",
                  )}
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden />
                  <span className="whitespace-nowrap">{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {mainTab === "templates" ? (
          <div className="flex flex-wrap items-center gap-2">
            {canAssignTemplates && hasTemplatesInDb && workspaceId ? (
              <button
                type="button"
                onClick={() => setAssignModalOpen(true)}
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-gray-200 bg-white px-4 py-2.5 text-sm font-semibold text-gray-800 hover:bg-gray-50 transition-all shadow-sm whitespace-nowrap"
              >
                <MdOutlineAssignmentInd className="h-4 w-4 shrink-0" />
                Assign template
              </button>
            ) : null}
            {isWorkspaceAdmin ? (
              <Link
                href={
                  workspaceId
                    ? workspacePath(workspaceId, "/business-cards/editor")
                    : "/"
                }
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-sm font-bold text-primary-foreground hover:bg-primary/90 transition-all shadow-md shadow-primary/20 active:scale-[0.98] whitespace-nowrap"
              >
                <Plus className="h-4 w-4 shrink-0" />
                New template
              </Link>
            ) : null}
          </div>
        ) : null}

        {mainTab === "cards" ? (
          <div className="flex flex-wrap items-center gap-2">
            {canAssignTemplates && hasTemplatesInDb && workspaceId ? (
              <button
                type="button"
                onClick={() => setAssignModalOpen(true)}
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-gray-200 bg-white px-4 py-2.5 text-sm font-semibold text-gray-800 hover:bg-gray-50 transition-all shadow-sm whitespace-nowrap"
              >
                <MdOutlineAssignmentInd className="h-4 w-4 shrink-0" />
                Assign template
              </button>
            ) : null}
            <button
              type="button"
              onClick={handleCreate}
              disabled={!canCreateCard}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-sm font-bold text-primary-foreground hover:bg-primary/90 transition-all shadow-md shadow-primary/20 active:scale-[0.98] disabled:opacity-60 disabled:pointer-events-none whitespace-nowrap"
            >
              <Plus className="h-4 w-4 shrink-0" />
              New business card
            </button>
          </div>
        ) : null}
      </div>

      {mainTab === "templates" && (
        <section
          className={`flex flex-col gap-4${
            !templatesLoading && isWorkspaceAdmin && !hasTemplatesInDb
              ? " flex-1"
              : ""
          }`}
        >
          <h2 className="text-lg font-bold text-gray-900 sr-only">
            Workspace templates
          </h2>

          {(templatesLoading || showNoTemplatesForMember) &&
            userProfile ? (
              <SectionLoader />
          ) : null}

          {!templatesLoading &&
            templates &&
            templates.length > 0 &&
            workspaceId && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                {templates.map((t) => (
                  <WorkspaceTemplateCard
                    key={t.id}
                    template={t}
                    workspaceId={workspaceId}
                    isDefault={t.is_active}
                    isAdmin={isWorkspaceAdmin}
                    onRefresh={refreshTemplates}
                    workspaceName={userProfile?.active_workspace?.name ?? ""}
                    workspaceLogoUrl={userProfile?.active_workspace?.logo_url}
                  />
                ))}
              </div>
            )}

          {!templatesLoading && isWorkspaceAdmin && !hasTemplatesInDb && (
            <div className="flex flex-1 flex-col items-center justify-center px-4 py-12 text-center">
              <p className="max-w-xs text-xs text-gray-500">
                No templates yet. Click <strong>New template</strong>, save from
                the editor, then your templates will appear here.
              </p>
            </div>
          )}

          {!templatesLoading &&
            isWorkspaceAdmin &&
            hasTemplatesInDb &&
            !configuredTemplate && (
              <div className="rounded-xl border border-amber-200 bg-amber-50/80 px-4 py-3 text-sm text-amber-950">
                <p>
                  None of your templates is set as the workspace{" "}
                  <strong>default</strong> (
                  <code className="rounded bg-white/80 px-1">is_active</code>
                  ). Use <strong>Set as default</strong> on a template&apos;s
                  menu, or edit a template and check{" "}
                  <strong>Set as workspace default</strong> when saving.
                </p>
              </div>
            )}
        </section>
      )}

      {mainTab === "cards" && (
        <section
          className={`flex flex-col gap-4${!isLoading && !error && cards.length === 0 ? " flex-1" : ""}`}
        >
          <h2 className="text-lg font-bold text-gray-900 sr-only">
            Workspace business cards
          </h2>

          {!canCreateCard && !templatesLoading && (
            <div className="flex items-start gap-3 rounded-xl bg-amber-50 p-4 border border-amber-100">
              <AlertCircle className="h-5 w-5 flex-shrink-0 text-amber-600 mt-0.5" />
              <div className="flex flex-col gap-1">
                <span className="text-sm font-bold text-amber-900">
                  Add a template first
                </span>
                <p className="text-xs text-amber-800">
                  {isWorkspaceAdmin
                    ? "Open the Templates tab and use New template to add at least one template, then you can add business cards."
                    : "A workspace admin must add a template before cards can be created."}
                </p>
              </div>
            </div>
          )}

          {isLoading && <SectionLoader />}

          {error && !isLoading && (
            <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
              <AlertCircle className="h-4 w-4" />
              <span>Failed to load business cards. Please try again.</span>
            </div>
          )}

          {!isLoading && !error && (
            <>
              {cards.length > 0 ? (
                <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
                  {cards.map((card) => (
                    <BusinessCardListCard
                      key={card.id}
                      card={card}
                      onDelete={() => mutate()}
                      onEdit={() => handleEdit(card)}
                      onShare={() => handleShare(card)}
                    />
                  ))}
                </div>
              ) : (
                <div className="flex flex-1 flex-col items-center justify-center px-4 py-12 text-center">
                  <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10">
                    <UserPlus className="h-5 w-5 text-primary" />
                  </div>
                  <h2 className="mb-1 text-sm font-semibold text-gray-900">
                    Start with your first card
                  </h2>
                  <p className="max-w-xs text-xs text-gray-500">
                    Create digital business cards for your team using the
                    workspace template. Use{" "}
                    <span className="font-medium text-gray-600">
                      New business card
                    </span>{" "}
                    at the top when you&apos;re ready.
                  </p>
                </div>
              )}
            </>
          )}
        </section>
      )}

      {assignModalOpen && workspaceId && templates && templates.length > 0 ? (
        <AssignTemplateModal
          isOpen={assignModalOpen}
          onClose={() => setAssignModalOpen(false)}
          workspaceId={workspaceId}
          templates={templates}
          onSuccess={() => {
            void mutate();
            void mutateTemplates();
          }}
        />
      ) : null}

      {isModalOpen && effectiveModalTemplate && workspaceId && (
        <CreateCardModal
          isOpen={isModalOpen}
          onClose={closeCardModal}
          workspaceId={workspaceId}
          workspaceName={userProfile?.active_workspace?.name || ""}
          workspaceLogoUrl={userProfile?.active_workspace?.logo_url}
          workspaceSlug={userProfile?.active_workspace?.slug}
          subdomainEnabled={
            userProfile?.active_workspace?.subdomain_enabled !== false
          }
          template={effectiveModalTemplate}
          alternateTemplates={
            templates &&
            templates.length > 1 &&
            (modalMode === "create" || modalMode === "edit")
              ? templates
              : undefined
          }
          onTemplateChange={
            modalMode === "create"
              ? setCreateFlowTemplate
              : modalMode === "edit"
                ? setEditFlowTemplate
                : undefined
          }
          onSuccess={(updated) => {
            void mutate();
            if (
              updated?.id &&
              selectedCard?.id &&
              String(updated.id) === String(selectedCard.id)
            ) {
              setSelectedCard(updated);
            }
          }}
          initialData={selectedCard}
          mode={modalMode}
        />
      )}
    </div>
  );
}

BusinessCardsListPage.getLayout = function getLayout(page: ReactNode) {
  return <MainLayout className="h-full">{page}</MainLayout>;
};
