/** Sample text for the template preview (header + bio). Contact rows use the Links tab. */
export type AboutSampleContent = {
  full_name: string;
  designation: string;
  company_name: string;
  bio: string;
};

interface AboutDetailsTabProps {
  sample: AboutSampleContent;
  onSampleChange: (patch: Partial<AboutSampleContent>) => void;
}

export default function AboutDetailsTab({
  sample,
  onSampleChange,
}: AboutDetailsTabProps) {
  const row = (
    label: string,
    key: keyof AboutSampleContent,
    type: "text" | "textarea" = "text",
  ) => (
    <div>
      <label className="mb-1 block text-xs font-medium text-gray-600">
        {label}
      </label>
      {type === "textarea" ? (
        <textarea
          value={sample[key] as string}
          onChange={(e) => onSampleChange({ [key]: e.target.value })}
          rows={3}
          className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
        />
      ) : (
        <input
          type="text"
          value={sample[key] as string}
          onChange={(e) => onSampleChange({ [key]: e.target.value })}
          className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
        />
      )}
    </div>
  );

  return (
    <div className="p-6">
      <h2 className="text-lg font-semibold text-gray-900">About</h2>
      <p className="mt-1 text-sm text-gray-600">
        Edit sample name, role, company, and bio for the preview. Phone,
        email, website, location, and address appear only when you add them in
        the <span className="font-medium text-gray-800">Links</span> tab.
      </p>

      <div className="mt-6">
        <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">
          Layout
        </p>
        <div className="mt-2 inline-flex rounded-lg border border-gray-200 bg-white p-0.5 shadow-sm">
          <span className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground">
            Left
          </span>
        </div>
      </div>

      <div className="mt-8 space-y-4">
        <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">
          Sample content
        </p>
        {row("Full name", "full_name")}
        {row("Job title", "designation")}
        {row("Company", "company_name")}
        {row("Bio", "bio", "textarea")}
      </div>
    </div>
  );
}
