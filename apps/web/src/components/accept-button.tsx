"use client";

import { ThumbsUp } from "lucide-react";
import { useActionState } from "react";
import { acceptTask } from "@/lib/actions";
import { Button } from "./ui";

/** Accept a finished task: merges its branch into your code, or says why it couldn't. */
export function AcceptButton({
  id,
  label = "Accept and merge",
  variant = "primary",
  size,
  wide = false,
}: {
  id: string;
  label?: string;
  variant?: "primary" | "quiet";
  size?: "sm";
  wide?: boolean;
}) {
  const [error, act, pending] = useActionState(() => acceptTask(id), null);
  return (
    <form action={act} className={wide ? "space-y-2" : "space-y-1"}>
      <Button variant={variant} size={size} disabled={pending} className={wide ? "w-full" : ""}>
        {variant === "primary" && <ThumbsUp className="size-4" aria-hidden />}
        {pending ? "Merging…" : label}
      </Button>
      {error && (
        <p role="alert" className="max-w-sm text-xs text-fail">
          {error}
        </p>
      )}
    </form>
  );
}
