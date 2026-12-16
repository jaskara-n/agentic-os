import { spawn } from "node:child_process";

export interface CheckResult {
  ok: boolean;
  /** Tail of combined stdout/stderr. */
  output: string;
}

/** Credentials and alert tokens: never handed to the done-check. */
const SECRET =
  /^(ANTHROPIC_|OPENAI_|CODEX_|AOS_TELEGRAM_|AWS_|GH_|GITHUB_)|(KEY|TOKEN|SECRET|PASSWORD|CREDENTIALS?)$/i;

/** The worker's environment minus anything that looks like a secret. */
export function checkEnv(env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  return Object.fromEntries(
    Object.entries(env).filter(([key]) => !SECRET.test(key)),
  ) as NodeJS.ProcessEnv;
}

/**
 * Run the done-check with `sh -c` in `cwd`. Exit 0 within the timeout means pass.
 * The command is yours, but it executes code the agent wrote (e.g. `npm test` runs its tests),
 * so it gets a scrubbed environment: no provider keys, tokens or alert credentials.
 */
export function runCheck(cmd: string, cwd: string, timeoutMs: number): Promise<CheckResult> {
  return new Promise((resolve) => {
    const child = spawn("sh", ["-c", cmd], {
      cwd,
      env: checkEnv(),
      timeout: timeoutMs,
      killSignal: "SIGKILL",
    });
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
