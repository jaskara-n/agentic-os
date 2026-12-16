"use client";

import { setProjectAgents } from "@/lib/actions";

/** How many build tasks may run at once in a project; saves as soon as you pick. */
export function AgentsAtOnce({
  domain,
  project,
  value,
}: {
  domain: string;
  project: string;
  value: number;
}) {
  return (
    <form action={setProjectAgents.bind(null, domain, project)}>
      <select
        name="agents"
        defaultValue={value}
        aria-label={`Build tasks at once in ${project}`}
        onChange={(e) => e.currentTarget.form?.requestSubmit()}
        className="rounded-md bg-transparent py-0.5 text-sm ring-1 ring-line"
      >
        {[1, 2, 3, 5].map((n) => (
          <option key={n} value={n}>
            {n === 1 ? "1, in order" : `${n} at once`}
          </option>
        ))}
      </select>
    </form>
  );
}
