/**
 * Resolving "the form for this event".
 *
 * A `Form` is workspace-scoped and has no FK to `Event` — the only link is the
 * form the event's landing page registers through. So the id lives in one of
 * three places, checked newest-shape-first.
 */

type EventLike = {
  id?: string;
  landing_page?: unknown;
  landing_document?: unknown;
  registration_form?: { id?: string } | null;
} | null | undefined;

/** Registration form id linked to this event, or null when none is linked. */
export function formIdFromEvent(event: EventLike): string | null {
  const lp = event?.landing_page as { registration_form_id?: string } | undefined;
  if (lp && typeof lp === "object" && lp.registration_form_id) {
    return String(lp.registration_form_id);
  }

  const doc = event?.landing_document as
    | { sections?: { props?: { form_id?: string } }[] }
    | undefined;
  if (doc && typeof doc === "object" && Array.isArray(doc.sections)) {
    for (const sec of doc.sections) {
      const fid = sec?.props?.form_id;
      if (fid) return String(fid);
    }
  }

  if (event?.registration_form?.id) {
    return String(event.registration_form.id);
  }

  return null;
}
