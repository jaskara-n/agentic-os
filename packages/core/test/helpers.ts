import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

/** Point AOS_HOME at a fresh temp dir. */
export function tempHome(): string {
  const home = mkdtempSync(join(tmpdir(), "aos-home-"));
  process.env.AOS_HOME = home;
  return home;
}

/** A temp git repo with one commit containing `files`. */
export function tempRepo(files: Record<string, string> = { "README.md": "hi\n" }): string {
  const dir = mkdtempSync(join(tmpdir(), "aos-repo-"));
  const git = (...args: string[]) => execFileSync("git", args, { cwd: dir, stdio: "ignore" });
  git("init", "-q", "-b", "main");
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), content);
  }
  git("add", ".");
  git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", "init");
  return dir;
}
