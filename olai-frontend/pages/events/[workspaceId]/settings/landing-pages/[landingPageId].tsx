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

export default function LandingPageEditorPage() {
  const router = useRouter();
  const { landingPageId } = router.query;

  if (!router.isReady || !landingPageId || typeof landingPageId !== "string") {
    return (
      <div className="flex h-screen items-center justify-center bg-slate-100 text-slate-500">
        Loading editor…
      </div>
    );
  }

  return <LandingPageEditor landingPageId={landingPageId} />;
}

LandingPageEditorPage.getLayout = function getLayout(page) {
  return page;
};
