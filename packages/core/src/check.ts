import { spawn } from "node:child_process";

export interface CheckResult {
  ok: boolean;
  /** Tail of combined stdout/stderr. */
  output: string;
}

/** Run the done-check with `sh -c` in `cwd`. Exit 0 within the timeout means pass. */
export function runCheck(cmd: string, cwd: string, timeoutMs: number): Promise<CheckResult> {
  return new Promise((resolve) => {
    const child = spawn("sh", ["-c", cmd], { cwd, timeout: timeoutMs, killSignal: "SIGKILL" });
    let output = "";
    const collect = (chunk: Buffer) => {
      output = (output + chunk.toString()).slice(-8000);
    };
    child.stdout.on("data", collect);
    child.stderr.on("data", collect);
    child.on("error", (err) => resolve({ ok: false, output: String(err) }));
    child.on("close", (code, signal) => {
      const note = signal
        ? `\n[killed by ${signal}${signal === "SIGKILL" ? ": timeout?" : ""}]`
        : "";
      resolve({ ok: code === 0, output: output + note });
    });
  });
}

export function tail(text: string, lines = 30): string {
  return text.trimEnd().split("\n").slice(-lines).join("\n");
}
