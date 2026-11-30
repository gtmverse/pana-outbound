// @ts-nocheck
import { useEffect, type ReactNode } from "react";
import { useRouter } from "next/router";
import useSWR from "swr";
import apiClient from "@/lib/apiClient";
import { InlineLoader } from "@/components/ui/loader";

export default function PlatformRouteGuard({ children }: { children: ReactNode }) {
  const router = useRouter();
  const { data, error, isLoading } = useSWR("platform-access", () =>
    apiClient.getPlatformAccess(),
  );

  useEffect(() => {
    if (isLoading || !data) return;
    if (!data.portal_enabled || !data.has_access) {
      router.replace("/");
    }
  }, [data, isLoading, router]);

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <InlineLoader />
      </div>
    );
  }

  if (error || !data?.has_access) {
    return null;
  }

  return children;
}
