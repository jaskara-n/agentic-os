import { describe, expect, it } from "vitest";
import { checkEnv, runCheck } from "../src/check.ts";

describe("done-check", () => {
  it("drops secrets from the environment and keeps the rest", () => {
    const env = checkEnv({
      PATH: "/bin",
      HOME: "/h",
      ANTHROPIC_API_KEY: "a",
      OPENAI_API_KEY: "b",
      AOS_TELEGRAM_TOKEN: "c",
      GITHUB_TOKEN: "d",
      STRIPE_SECRET: "e",
      DB_PASSWORD: "f",
    });
    expect(env).toEqual({ PATH: "/bin", HOME: "/h" });
  });

  it("does not expose secrets to the command it runs", async () => {
    process.env.AOS_TEST_SECRET = "hunter2";
    const result = await runCheck('printf "%s" "$AOS_TEST_SECRET"', ".", 5000);
    delete process.env.AOS_TEST_SECRET;
    expect(result).toEqual({ ok: true, output: "" });
  });
});
