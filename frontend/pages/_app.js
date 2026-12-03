import { useState, useEffect } from "react";
import Head from "next/head";
import { BRAND_DESCRIPTION, BRAND_NAME } from "@/lib/brand";
import { SessionProvider } from "next-auth/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "react-hot-toast";
import { WorkspaceAccentProvider } from "@/components/WorkspaceAccentProvider";
import { PostHogIdentify } from "@/components/PostHogIdentify";
import { FreshchatWidget } from "@/components/FreshchatWidget";
import { fontVariables, geistSans } from "@/lib/fonts";
import { getStoredTheme, applyTheme } from "@/lib/theme";
import "../styles/globals.css";

export default function App({ Component, pageProps }) {
  useEffect(() => {
    applyTheme(getStoredTheme());
  }, []);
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
        <title key="title">{BRAND_NAME}</title>
        <meta key="description" name="description" content={BRAND_DESCRIPTION} />
        <meta key="application-name" name="application-name" content={BRAND_NAME} />
        <link key="icon-svg" rel="icon" type="image/svg+xml" href="/pana-space-icon.svg" />
        <link key="icon" rel="icon" href="/favicon.ico" sizes="any" />
        <link key="apple-touch-icon" rel="apple-touch-icon" href="/pana-space-icon.svg" />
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
          <FreshchatWidget />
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
