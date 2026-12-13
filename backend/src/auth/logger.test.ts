import { describe, expect, it } from "vitest";
import { captureLogs } from "../../test/logs.js";
import { writeAuthLog } from "./logger.js";

describe("Better Auth log bridge", () => {
  it.each([
    ["debug", "debug"], ["info", "info"], ["success", "info"], ["warn", "warning"], ["error", "error"],
  ] as const)("maps %s to %s under app.auth", async (from, to) => {
    const logs = await captureLogs();
    writeAuthLog(from, "Something {literal} happened");
    expect(logs).toEqual([{ category: "app.auth", level: to, message: "Something {literal} happened", properties: {} }]);
  });

  it("does not throw on an unknown level and reduces Error arguments", async () => {
    const logs = await captureLogs();
    const error = Object.assign(new Error("db down"), { responseBody: "secret" });
    expect(() => writeAuthLog("verbose" as never, "x", error, { userId: "u1" })).not.toThrow();
    expect(logs[0]).toMatchObject({ level: "info", properties: { args: [{ name: "Error", message: "db down" }, { userId: "u1" }] } });
    expect(JSON.stringify(logs)).not.toContain("secret");
  });
});
