import type { LeadCaptureField } from "./types";

interface LeadCaptureFormFieldsProps {
  fields: LeadCaptureField[];
  values: Record<string, string>;
  onChange: (fieldId: string, value: string) => void;
  /** Editor / preview: fields look interactive but don’t accept input. */
  disabled?: boolean;
}

export default function LeadCaptureFormFields({
  fields,
  values,
  onChange,
  disabled = false,
}: LeadCaptureFormFieldsProps) {
  const renderField = (f: LeadCaptureField) => {
    const v = values[f.id] ?? "";
    const set = (val: string) => onChange(f.id, val);

    if (f.type === "description") {
      return (
        <textarea
          required={f.required}
          value={v}
          onChange={(e) => set(e.target.value)}
          rows={3}
          className="w-full rounded-xl border border-gray-200 px-3 py-2 text-sm disabled:cursor-not-allowed disabled:bg-gray-50"
          placeholder={f.label}
          disabled={disabled}
        />
      );
    }
    if (f.type === "checkbox") {
      return (
        <label className="flex items-center gap-2 text-sm text-gray-700">
          <input
            type="checkbox"
            checked={v === "true" || v === "on"}
            disabled={disabled}
            onChange={(e) => set(e.target.checked ? "true" : "")}
          />
          {f.label}
        </label>
      );
    }
    if (f.type === "dropdown") {
      const opts = f.options || [];
      return (
        <select
          required={f.required}
          value={v}
          disabled={disabled}
          onChange={(e) => set(e.target.value)}
          className="w-full rounded-xl border border-gray-200 px-3 py-2 text-sm disabled:cursor-not-allowed disabled:bg-gray-50"
        >
          <option value="">Select…</option>
          {opts.map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
      );
    }
    if (f.type === "file") {
      return (
        <input
          type="url"
          required={f.required}
          value={v}
          disabled={disabled}
          onChange={(e) => set(e.target.value)}
          placeholder="https://… (link to your file)"
          className="w-full rounded-xl border border-gray-200 px-3 py-2 text-sm disabled:cursor-not-allowed disabled:bg-gray-50"
        />
      );
    }
    return (
      <input
        required={f.required}
        type={f.type === "email" ? "email" : "text"}
        inputMode={f.type === "number" ? "decimal" : undefined}
        value={v}
        disabled={disabled}
        onChange={(e) => set(e.target.value)}
        className="w-full rounded-xl border border-gray-200 px-3 py-2 text-sm disabled:cursor-not-allowed disabled:bg-gray-50"
        placeholder={f.label}
      />
    );
  };

  return (
    <div className="space-y-3">
      {fields.map((f) => (
        <div key={f.id}>
          {f.type !== "checkbox" ? (
            <label className="mb-1 block text-xs font-medium text-gray-600">
              {f.label}
              {f.required ? " *" : ""}
            </label>
          ) : null}
          {renderField(f)}
        </div>
      ))}
    </div>
  );
}
