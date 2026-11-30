import { absoluteTeamUrl } from "@/lib/productConfig";

export function CrossProductNotice({ name, onUseDifferentEmail }) {
  const greeting = name ? `Hey there ${name}` : "Hey there";
  return (
    <div className="w-full rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950 space-y-3">
      <p>
        {greeting}, this email is a Pana Outbound account. You don&apos;t have a
        Pana Olai account yet.
      </p>
      <a
        href={absoluteTeamUrl("/login")}
        className="inline-flex w-full items-center justify-center rounded-lg bg-[#E56339] px-4 py-3 text-sm font-medium text-white hover:bg-[#ca5732]"
      >
        Log in to Pana Outbound
      </a>
      <p className="text-amber-900">
        Want your own Olai account?{" "}
        <button
          type="button"
          onClick={onUseDifferentEmail}
          className="font-medium underline"
        >
          Sign up with a different email address
        </button>
        .
      </p>
    </div>
  );
}
