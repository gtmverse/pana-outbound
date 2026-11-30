import { absoluteOlaiUrl } from "@/lib/productConfig";

export function CrossProductNotice({
  code,
  name,
  workspaceName,
  onUseDifferentEmail,
  onRequestAccess,
  requestAccessLoading,
  accessRequestSent,
}) {
  const greeting = name ? `Hey there ${name}` : "Hey there";
  const demoUrl = (process.env.NEXT_PUBLIC_EVENTS_DEMO_URL || "").trim();

  if (code === "REQUEST_ACCESS") {
    return (
      <div className="w-full rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950 space-y-3">
        <p>
          {greeting}, this email is a Pana Olai account. You don&apos;t have a
          Pana Outbound account yet.
          {workspaceName
            ? ` Your team is already on Pana Outbound in ${workspaceName}.`
            : " Your team is already on Pana Outbound."}
        </p>
        {accessRequestSent ? (
          <p className="font-medium text-amber-900">
            Request sent. You&apos;ll hear back once your admin approves.
          </p>
        ) : (
          <button
            type="button"
            onClick={onRequestAccess}
            disabled={requestAccessLoading}
            className="w-full rounded-lg bg-[#E56339] px-4 py-3 text-sm font-medium text-white hover:bg-[#ca5732] disabled:opacity-50"
          >
            {requestAccessLoading ? "Sending…" : "Request access"}
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="w-full rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950 space-y-3">
      <p>
        {greeting}, this email is a Pana Olai account. You don&apos;t have a
        Pana Outbound account yet.
      </p>
      <a
        href={absoluteOlaiUrl("/login")}
        className="inline-flex w-full items-center justify-center rounded-lg bg-[#E56339] px-4 py-3 text-sm font-medium text-white hover:bg-[#ca5732]"
      >
        Go to my Olai account
      </a>
      <p className="text-amber-900">
        {demoUrl ? (
          <a href={demoUrl} className="font-medium underline">
            Book a demo
          </a>
        ) : (
          <>
            Want Pana Outbound?{" "}
            <button
              type="button"
              onClick={onUseDifferentEmail}
              className="font-medium underline"
            >
              Sign up with a different email address
            </button>
            .
          </>
        )}
      </p>
    </div>
  );
}
