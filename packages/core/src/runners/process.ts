import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { type RunResult, short } from "./types.ts";

export interface ProcessOutcome {
  code: number | null;
  aborted: boolean;
  stderr: string;
}

/** Spawn a CLI, feed each stdout line to `onLine`, kill it when `signal` aborts. */
export function runLines(
  cmd: string,
  args: string[],
  opts: { cwd: string; env: NodeJS.ProcessEnv; signal?: AbortSignal },
  onLine: (line: string) => void,
): Promise<ProcessOutcome> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      cwd: opts.cwd,
      env: opts.env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stderr = "";
    let aborted = false;
    const abort = () => {
      aborted = true;
      child.kill("SIGTERM");
      setTimeout(() => child.kill("SIGKILL"), 5000).unref();
    };
    if (opts.signal?.aborted) abort();
    opts.signal?.addEventListener("abort", abort, { once: true });
    child.stderr.on("data", (chunk: Buffer) => {
      stderr = (stderr + chunk.toString()).slice(-4000);
    });
    createInterface({ input: child.stdout }).on("line", (line) => {
      if (line.trim()) onLine(line);
    });
    child.on("error", reject);
    child.on("close", (code) => {
      opts.signal?.removeEventListener("abort", abort);
      resolve({ code, aborted, stderr });
    });
  });
}

export function parseJson(line: string): Record<string, unknown> | undefined {
  try {
    const value: unknown = JSON.parse(line);
    return value && typeof value === "object" ? (value as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
}

/** Combine what the stream reported with how the process ended. */
export function finishRun(result: RunResult, outcome: ProcessOutcome): RunResult {
  if (outcome.aborted) return { ...result, ok: false, summary: "aborted" };
  if (outcome.code !== 0) {
    return {
      ...result,
      ok: false,
      summary: result.summary || short(outcome.stderr) || `exit ${outcome.code}`,
    };
  }
  return result;
}
