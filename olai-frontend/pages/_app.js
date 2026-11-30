import { useState } from "react";
import Head from "next/head";
import { useRouter } from "next/router";
import { SessionProvider, useSession } from "next-auth/react";
import useSWR from "swr";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "react-hot-toast";
import { WorkspaceAccentProvider } from "@/components/WorkspaceAccentProvider";
import { PostHogIdentify } from "@/components/PostHogIdentify";
import apiClient from "@/lib/apiClient";
import { getPlanSegmentFromMe } from "@/lib/authConfig";
import { fontVariables, geistSans } from "@/lib/fonts";
import { isPublicPath } from "@/lib/publicPaths";
import "../styles/globals.css";

function PlanFavicon() {
  const router = useRouter();
  const { status, data: session } = useSession();
  const onPublicRoute = isPublicPath(router.pathname);
  const shouldLoadProfile =
    status === "authenticated" && !session?.error && !onPublicRoute;
  const { data: userData } = useSWR(
    shouldLoadProfile ? "user-profile" : null,
    () => apiClient.getMe(),
  );
  const isTeam =
    Boolean(shouldLoadProfile && userData) &&
    getPlanSegmentFromMe(userData) === "team";

  if (!isTeam) return null;

  return (
    <Head>
      <link
        key="icon-svg"
        rel="icon"
        type="image/svg+xml"
        href="/pana-space-icon.svg"
      />
      <link key="icon" rel="icon" href="/pana-space-favicon.ico" sizes="any" />
      <link
        key="apple-touch-icon"
        rel="apple-touch-icon"
        href="/pana-space-icon.svg"
      />
    </Head>
  );
}

export default function App({ Component, pageProps }) {
  // Create QueryClient inside component to avoid sharing between requests
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            refetchOnWindowFocus: false,
            retry: 1,
          },
        },
      })
  );

  // Use the layout defined at the page level, if available
  const getLayout = Component.getLayout || ((page) => page);
  const { session, ...restPageProps } = pageProps || {};
  const page = <Component {...restPageProps} />;

  return (
    <>
      <Head>
        <link key="icon" rel="icon" href="/images/pana-olai-favicon.ico" sizes="any" />
        <link
          key="apple-touch-icon"
          rel="apple-touch-icon"
          href="/images/pana-olai-collapse.svg"
        />
        <link
          rel="preload"
          href="/fonts/geist/Geist-Variable.woff2"
          as="font"
          type="font/woff2"
          crossOrigin="anonymous"
        />
      </Head>
      <div className={`${geistSans.className} ${fontVariables} h-full`}>
        <SessionProvider
          session={session}
          refetchOnWindowFocus={false}
        >
          <PostHogIdentify />
          <PlanFavicon />
          <QueryClientProvider client={queryClient}>
            <WorkspaceAccentProvider>
              {getLayout(page)}
            </WorkspaceAccentProvider>
            <Toaster position="top-right" />
          </QueryClientProvider>
        </SessionProvider>
      </div>
    </>
  );
}
