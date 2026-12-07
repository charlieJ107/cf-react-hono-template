import { describe, expect, it } from "vitest";
import { parseEnv } from "./env.js";

const required = {
  DATABASE_URL: "postgres://app:app@localhost:5432/app",
  BETTER_AUTH_URL: "http://localhost:5173",
  BETTER_AUTH_SECRET: "test-only-secret-at-least-32-characters",
};

describe("LOG_LEVEL", () => {
  it("defaults to info when absent or empty", () => {
    expect(parseEnv(required).LOG_LEVEL).toBe("info");
    expect(parseEnv({ ...required, LOG_LEVEL: "" }).LOG_LEVEL).toBe("info");
  });

  it("rejects a name that is not a LogTape level", () => {
    expect(() => parseEnv({ ...required, LOG_LEVEL: "verbose" })).toThrow(/LOG_LEVEL/);
  });
});
