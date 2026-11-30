import { useState } from "react";

export default function SentryExamplePage() {
  const [clicked, setClicked] = useState(false);

  return (
    <div className="mx-auto flex min-h-screen max-w-lg flex-col items-center justify-center gap-4 px-6 text-center">
      <h1 className="text-2xl font-semibold text-gray-900">Sentry test page</h1>
      <p className="text-sm text-gray-600">
        Click the button to send a test error to Sentry, then check your Issues
        dashboard.
      </p>
      <button
        type="button"
        className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
        onClick={() => {
          setClicked(true);
          throw new Error("Sentry test error — delete me");
        }}
      >
        {clicked ? "Sending..." : "Trigger test error"}
      </button>
    </div>
  );
}
