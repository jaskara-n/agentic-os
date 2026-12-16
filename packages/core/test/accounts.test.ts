import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { listAccounts, resolveAccount } from "../src/accounts.ts";
import { addProject, initHome } from "../src/memory/init.ts";
import { paths } from "../src/paths.ts";
import { tempHome, tempRepo } from "./helpers.ts";

beforeEach(() => {
  tempHome();
  initHome();
  addProject("work", "api", tempRepo());
});

describe("accounts", () => {
  const t = { domain: "work", project: "api", agent: "claude" as const };

  it("narrowest setting wins: task, then project, then area, then main", () => {
    expect(resolveAccount(t)).toEqual({ name: "main", from: "default" });
    writeFileSync(join(paths.domain("work"), "area.yaml"), "accounts:\n  claude: company\n");
    expect(resolveAccount(t)).toEqual({ name: "company", from: "area" });
    expect(resolveAccount({ ...t, agent: "codex" })).toEqual({ name: "main", from: "default" });
    const yaml = join(paths.project("work", "api"), "project.yaml");
    writeFileSync(yaml, `repo: /r\naccounts: { claude: second }\n`);
    expect(resolveAccount(t)).toEqual({ name: "second", from: "project" });
    expect(resolveAccount({ ...t, account: "spare" })).toEqual({ name: "spare", from: "task" });
  });

  it("lists logins that have a folder, main first", () => {
    mkdirSync(paths.account("claude", "zeta"), { recursive: true });
    mkdirSync(paths.account("claude", "alpha"), { recursive: true });
    expect(listAccounts("claude")).toEqual(["main", "alpha", "zeta"]);
  });
});
