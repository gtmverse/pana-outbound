import { useMemo, useRef, type ReactElement } from "react";
import { useRouter } from "next/router";
import useSWR from "swr";
import MainLayout from "@/components/main-layout";
import { IndividualPageLoading } from "@/components/individual/IndividualWorkspacePage";
import {
  IndividualBusinessCardEditor,
  type CardProfileSeed,
} from "@/components/individual/IndividualBusinessCardEditor";
import type { BusinessCard } from "@/components/business-cards/types";
import { INDIVIDUAL_BUSINESS_CARD_TEMPLATES } from "@/components/business-cards/templates-config";
import apiClient from "@/lib/apiClient";
import { getMeUserId } from "@/lib/meProfile";
import { parsePhoneForForm } from "@/lib/phoneDialCodes";
import { workspacePath } from "@/lib/workspacePath";

function profileSeedFromMe(me: unknown): CardProfileSeed {
  const user =
    me && typeof me === "object" && "user" in me
      ? (me as { user?: Record<string, unknown> }).user
      : null;
  if (!user) return {};
  const first = typeof user.first_name === "string" ? user.first_name.trim() : "";
  const last = typeof user.last_name === "string" ? user.last_name.trim() : "";
  const combined = [first, last].filter(Boolean).join(" ");
  const name =
    combined || (typeof user.name === "string" ? user.name.trim() : "");
  const phone = parsePhoneForForm(
    user.phone == null ? "" : String(user.phone),
  );
  const avatar = typeof user.avatar === "string" ? user.avatar.trim() : "";
  return {
    full_name: name,
    designation: typeof user.role === "string" ? user.role.trim() : "",
    company_name: typeof user.company === "string" ? user.company.trim() : "",
    work_email: typeof user.email === "string" ? user.email.trim() : "",
    phone_country_code: phone.national ? phone.dial : "",
    phone_number: phone.national,
    bio: typeof user.bio === "string" ? user.bio.trim() : "",
    avatar_url: avatar,
  };
}

function IndividualBusinessCardEditorPage() {
  const router = useRouter();
  const queryWorkspaceId = Array.isArray(router.query.workspaceId)
    ? router.query.workspaceId[0]
    : router.query.workspaceId;
  const workspaceIdRef = useRef(queryWorkspaceId);
  const sessionKeyRef = useRef<string | null>(null);
  const createdIdRef = useRef<string | null>(null);
  if (queryWorkspaceId) workspaceIdRef.current = queryWorkspaceId;
  const workspaceId = queryWorkspaceId || workspaceIdRef.current;

  const layoutQuery = Array.isArray(router.query.layout)
    ? router.query.layout[0]
    : router.query.layout;
  const cardQuery = Array.isArray(router.query.card)
    ? router.query.card[0]
    : router.query.card;
  const draftQuery = Array.isArray(router.query.draft)
    ? router.query.draft[0]
    : router.query.draft;
  const newQuery = Array.isArray(router.query.new)
    ? router.query.new[0]
    : router.query.new;
  const isNewCard = newQuery === "1" || (Boolean(layoutQuery) && !cardQuery);

  const { data: userProfile } = useSWR(
    "user-profile",
    () => apiClient.getMe(),
    { revalidateOnFocus: false, revalidateOnReconnect: false },
  );
  const currentUserId = getMeUserId(userProfile);
  const currentUserEmail =
    typeof userProfile?.user?.email === "string"
      ? userProfile.user.email
      : "";

  const { data, isLoading, mutate } = useSWR(
    workspaceId ? ["individual-business-card", workspaceId] : null,
    () =>
      apiClient.get(
        `/v1/users/workspaces/${workspaceId}/business-cards/batch/`,
      ) as Promise<BusinessCard[]>,
    {
      revalidateOnFocus: false,
      revalidateOnReconnect: false,
      revalidateIfStale: false,
      keepPreviousData: true,
    },
  );

  const cards = currentUserId
    ? (Array.isArray(data) ? data : []).filter(
        (row) => String(row.user) === String(currentUserId),
      )
    : [];
  // Admins also get teammates' cards from the batch endpoint and may open them by id.
  const allCards = Array.isArray(data) ? data : [];
  const card = isNewCard
    ? null
    : allCards.find((row) => cardQuery && String(row.id) === String(cardQuery)) ||
      (!cardQuery
        ? cards.find((row) => row.is_default) || cards[0]
        : null) ||
      null;

  const initialLayoutId = useMemo(() => {
    const match = INDIVIDUAL_BUSINESS_CARD_TEMPLATES.some(
      (row) => row.id === layoutQuery,
    );
    return match ? layoutQuery : null;
  }, [layoutQuery]);

  const shownRef = useRef(false);
  const firstLoad = Boolean(workspaceId) && !(isLoading && data === undefined);
  if (firstLoad) shownRef.current = true;

  if (!router.isReady || !shownRef.current || !workspaceId || !currentUserId) {
    return <IndividualPageLoading />;
  }

  const routeKey = isNewCard
    ? `new:${draftQuery || initialLayoutId || "blank"}`
    : `card:${cardQuery || card?.id || "missing"}`;
  if (sessionKeyRef.current == null) {
    sessionKeyRef.current = routeKey;
  } else if (createdIdRef.current && cardQuery === createdIdRef.current) {
    // Keep the editor mounted after the first save rewrites ?new=1 to ?card=.
  } else if (sessionKeyRef.current !== routeKey) {
    sessionKeyRef.current = routeKey;
    createdIdRef.current = null;
  }

  return (
    <IndividualBusinessCardEditor
      key={sessionKeyRef.current}
      workspaceId={workspaceId}
      currentUserId={currentUserId}
      currentUserEmail={currentUserEmail}
      profileSeed={profileSeedFromMe(userProfile)}
      card={card}
      initialLayoutId={initialLayoutId}
      createNew={isNewCard}
      onBack={() =>
        router.push(workspacePath(workspaceId, "/business-card"))
      }
      onSaved={async (saved) => {
        if (saved?.id) {
          createdIdRef.current = String(saved.id);
          await mutate(
            (current) => {
              const list = Array.isArray(current) ? current : [];
              return [
                saved,
                ...list.filter((row) => String(row.id) !== String(saved.id)),
              ];
            },
            { revalidate: false },
          );
          if (isNewCard && workspaceId) {
            await router.replace(
              workspacePath(
                workspaceId,
                `/business-card/editor?card=${encodeURIComponent(String(saved.id))}`,
              ),
              undefined,
              { shallow: true },
            );
          }
          return;
        }
        await mutate();
      }}
    />
  );
}

IndividualBusinessCardEditorPage.getLayout = function getLayout(
  page: ReactElement,
) {
  return <MainLayout>{page}</MainLayout>;
};

export default IndividualBusinessCardEditorPage;
