/**
 * Root layout required when using the App Router alongside the Pages Router.
 * Page routes continue to use pages/_app.js; this only wraps `app/` routes (e.g. API handlers).
 */
export default function RootLayout({ children }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body>{children}</body>
    </html>
  );
}
