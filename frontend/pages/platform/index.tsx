// @ts-nocheck
import { useEffect } from "react";
import { useRouter } from "next/router";

export default function PlatformIndexPage() {
  const router = useRouter();
  useEffect(() => {
    router.replace("/platform/event-directory");
  }, [router]);
  return null;
}

PlatformIndexPage.getLayout = function getLayout(page) {
  return page;
};
