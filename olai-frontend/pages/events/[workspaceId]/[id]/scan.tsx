// @ts-nocheck
import { useEffect } from "react";
import { useRouter } from "next/router";

/** Legacy route — opens staff scanner on the event QR tab. */
export default function EventScanRedirectPage() {
  const router = useRouter();
  const { workspaceId, id: eventId } = router.query;

  useEffect(() => {
    if (typeof workspaceId !== "string" || typeof eventId !== "string") return;
    void router.replace(
      `/events/${workspaceId}/${eventId}?tab=qr&scanner=1`,
    );
  }, [workspaceId, eventId, router]);

  return null;
}
