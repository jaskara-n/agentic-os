import { readFile } from "node:fs/promises";
import { screenshotFile } from "@aos/core";

const TYPES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
};

/** A screenshot a task kept as proof. Only names in that task's proof folder are served. */
export async function GET(_req: Request, ctx: RouteContext<"/api/proof/[id]/[file]">) {
  const { id, file } = await ctx.params;
  const path = screenshotFile(id, file);
  if (!path) return new Response("Not found", { status: 404 });
  const ext = file.split(".").pop()?.toLowerCase() ?? "";
  return new Response(await readFile(path), {
    headers: {
      "Content-Type": TYPES[ext] ?? "application/octet-stream",
      "Cache-Control": "private, max-age=3600",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
