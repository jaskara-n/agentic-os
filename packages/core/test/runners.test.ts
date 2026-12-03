import { describe, expect, it } from "vitest";
import { buildClaudeArgs, buildClaudeEnv, parseClaudeLine } from "../src/runners/claude.ts";
import { buildCodexArgs, buildCodexEnv, parseCodexLine } from "../src/runners/codex.ts";
import { emptyResult } from "../src/runners/types.ts";

const env = {
  PATH: "/bin",
  ANTHROPIC_API_KEY: "a",
  ANTHROPIC_AUTH_TOKEN: "b",
  OPENAI_API_KEY: "c",
  AOS_HOME: "/h",
};

function collect() {
  const events: string[] = [];
  return { events, onEvent: (type: string, message: string) => events.push(`${type}:${message}`) };
}

describe("claude runner", () => {
  it("builds args with locked-down settings", () => {
    expect(buildClaudeArgs("do it")).toEqual([
      "-p",
      "do it",
      "--output-format",
      "stream-json",
      "--verbose",
      "--setting-sources",
      "user",
      "--strict-mcp-config",
      "--permission-mode",
      "acceptEdits",
    ]);
    expect(buildClaudeArgs("plan", true).at(-1)).toBe("plan");
  });

  it("passes the task's MCP config only when there is one", () => {
    const args = buildClaudeArgs("go", false, "/wt/abc.mcp.json");
    const at = args.indexOf("--mcp-config");
    expect(args.slice(at, at + 3)).toEqual([
      "--mcp-config",
      "/wt/abc.mcp.json",
      "--strict-mcp-config",
    ]);
    expect(buildClaudeArgs("go", false, null)).not.toContain("--mcp-config");
  });

  it("scrubs API keys and sets the domain config dir", () => {
    const out = buildClaudeEnv("work", env);
    expect(out.ANTHROPIC_API_KEY).toBeUndefined();
    expect(out.ANTHROPIC_AUTH_TOKEN).toBeUndefined();
    expect(out.PATH).toBe("/bin");
    expect(out.CLAUDE_CONFIG_DIR).toMatch(/config\/work\/claude$/);
  });

  it("parses stream-json", () => {
    const result = emptyResult();
    const { events, onEvent } = collect();
    const lines = [
      '{"type":"system","subtype":"init","session_id":"s"}',
      '{"type":"assistant","message":{"content":[{"type":"text","text":"Looking at\\n the code"},{"type":"tool_use","name":"Edit","input":{}}]}}',
      "not json",
      '{"type":"result","subtype":"success","is_error":false,"result":"Fixed it.","total_cost_usd":0.123,"usage":{"input_tokens":10,"cache_read_input_tokens":100,"cache_creation_input_tokens":5,"output_tokens":42}}',
    ];
    for (const line of lines) parseClaudeLine(line, result, onEvent);
    expect(events).toEqual(["agent:Looking at the code", "agent:tool: Edit"]);
    expect(result).toEqual({
      ok: true,
      summary: "Fixed it.",
      costUsd: 0.123,
      tokensIn: 115,
      tokensOut: 42,
    });
  });

  it("marks error results as not ok", () => {
    const result = emptyResult();
    parseClaudeLine(
      '{"type":"result","subtype":"error_max_turns","is_error":true}',
      result,
      () => {},
    );
    expect(result.ok).toBe(false);
    expect(result.summary).toBe("error_max_turns");
  });
});

describe("codex runner", () => {
  it("builds args and env", () => {
    expect(buildCodexArgs("go", "/wt")).toEqual([
      "exec",
      "--json",
      "--sandbox",
      "workspace-write",
      "-C",
      "/wt",
      "go",
    ]);
    expect(buildCodexArgs("go", "/wt", true)).toContain("read-only");
    expect(
      buildCodexArgs("go", "/wt", false, {
        "my-db": { command: "db", args: ["a b"], env: { K: 'v"1' } },
        docs: { type: "http", url: "https://x.dev/mcp", headers: { A: "b" } },
        old: { type: "sse", url: "https://x.dev/sse" },
      }).slice(4, 6),
    ).toEqual([
      "-c",
      'mcp_servers={"my-db" = {"command" = "db", "args" = ["a b"], "env" = {"K" = "v\\"1"}}, "docs" = {"url" = "https://x.dev/mcp", "http_headers" = {"A" = "b"}}}',
    ]);
    const out = buildCodexEnv("personal", env);
    expect(out.OPENAI_API_KEY).toBeUndefined();
    expect(out.CODEX_HOME).toMatch(/config\/personal\/codex$/);
  });

  it("parses JSONL and ignores unknown events", () => {
    const result = emptyResult();
    const { events, onEvent } = collect();
    const lines = [
      '{"type":"thread.started","thread_id":"t"}',
      '{"type":"turn.started"}',
      '{"type":"item.started","item":{"id":"1","type":"command_execution","command":"npm test"}}',
      '{"type":"item.completed","item":{"id":"2","type":"reasoning","text":"hmm"}}',
      '{"type":"item.completed","item":{"id":"3","type":"agent_message","text":"All done."}}',
      '{"type":"something.new","x":1}',
      '{"type":"turn.completed","usage":{"input_tokens":200,"cached_input_tokens":150,"output_tokens":30}}',
    ];
    for (const line of lines) parseCodexLine(line, result, onEvent);
    expect(events).toEqual(["agent:$ npm test", "agent:All done."]);
    expect(result).toEqual({
      ok: true,
      summary: "All done.",
      costUsd: 0,
      tokensIn: 200,
      tokensOut: 30,
    });
  });

  it("reports failed turns", () => {
    const result = emptyResult();
    parseCodexLine('{"type":"turn.failed","error":{"message":"rate limited"}}', result, () => {});
    expect(result).toMatchObject({ ok: false, summary: "rate limited" });
  });
});
