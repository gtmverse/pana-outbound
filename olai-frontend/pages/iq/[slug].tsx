import { useRouter } from "next/router";
import HostedIndividualQrPage from "@/components/individual-qr/HostedIndividualQrPage";

export default function IndividualQrHostRoute() {
  const router = useRouter();
  const slug = Array.isArray(router.query.slug) ? router.query.slug[0] : router.query.slug;
  if (!router.isReady || !slug) return null;
  return <HostedIndividualQrPage slug={slug} />;
}
