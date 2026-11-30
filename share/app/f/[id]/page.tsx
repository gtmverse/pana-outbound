import type { Metadata } from "next";
import { fetchPublicForm } from "@/lib/api.server";
import { eventsFavicon } from "@/lib/shareFavicon";
import PublicFormPageClient from "./PublicFormPageClient";

export const dynamic = "force-dynamic";

type PageProps = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ embed?: string; event_id?: string }>;
};

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { id } = await params;
  const result = await fetchPublicForm(id);

  if (!result.ok) {
    return {
      title:
        result.reason === "api_unreachable"
          ? "Unable to load form"
          : "Form not found",
      icons: eventsFavicon,
    };
  }

  const form = result.data;
  const s = (form.settings as Record<string, string> | undefined) ?? {};
  const pageTitle =
    s.form_title || (typeof form.name === "string" ? form.name : "Form");
  const pageDesc =
    s.form_description ??
    (typeof form.description === "string" ? form.description : "") ??
    "";

  return {
    title: pageTitle,
    description: pageDesc || pageTitle,
    icons: eventsFavicon,
  };
}

export default async function PublicFormPage({
  params,
  searchParams,
}: PageProps) {
  const [{ id }, { embed, event_id: eventId }] = await Promise.all([
    params,
    searchParams,
  ]);
  const result = await fetchPublicForm(id);

  return (
    <PublicFormPageClient
      formId={id}
      initialForm={result.ok ? result.data : null}
      loadError={result.ok ? null : result.reason}
      isEmbed={embed === "1"}
      eventId={eventId?.trim() || null}
    />
  );
}
