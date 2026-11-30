import * as Sentry from "@sentry/nextjs";

const isProd = process.env.NODE_ENV === "production";

Sentry.init({
  dsn: process.env.SENTRY_DSN,
  enabled: isProd,

  sendDefaultPii: true,
  tracesSampleRate: isProd ? 0.1 : 0,
  includeLocalVariables: true,
  enableLogs: isProd,
});
