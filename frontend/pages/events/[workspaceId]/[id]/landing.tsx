// @ts-nocheck
import { useRouter } from "next/router";
import dynamic from "next/dynamic";

const LandingPageEditor = dynamic(
  () => import("@/components/landing-pages/LandingPageEditor"),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-screen items-center justify-center bg-slate-100 text-slate-500">
        Loading editor…
      </div>
    ),
  },
);

export default function EventLandingEditorPage() {
  const router = useRouter();
  const { id: eventId } = router.query;

  if (!router.isReady || !eventId || typeof eventId !== "string") {
    return (
      <div className="flex h-screen items-center justify-center bg-slate-100 text-slate-500">
        Loading editor…
      </div>
    );
  }

  return <LandingPageEditor eventId={eventId} />;
}

EventLandingEditorPage.getLayout = function getLayout(page) {
  return page;
};
