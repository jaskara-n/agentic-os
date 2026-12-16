"use client";

import { MODELS, type Model } from "@aos/core/client";

const LABEL: Record<Model, string> = {
  opus: "Opus: hardest work",
  sonnet: "Sonnet: most work",
  haiku: "Haiku: tiny changes",
};

/** A Claude model menu that saves as soon as you pick; "" offers "Project default". */
export function ModelSelect({
  action,
  value,
  label,
  allowDefault = false,
}: {
  action: (form: FormData) => Promise<void>;
  value: Model | "";
  label: string;
  allowDefault?: boolean;
}) {
  return (
    <form action={action}>
      <select
        name="model"
        defaultValue={value}
        aria-label={label}
        onChange={(e) => e.currentTarget.form?.requestSubmit()}
        className="rounded-md bg-transparent py-0.5 text-sm ring-1 ring-line"
      >
        {allowDefault && <option value="">Project default</option>}
        {MODELS.map((m) => (
          <option key={m} value={m}>
            {LABEL[m]}
          </option>
        ))}
      </select>
    </form>
  );
}
