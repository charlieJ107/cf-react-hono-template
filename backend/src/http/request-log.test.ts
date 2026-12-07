import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { beforeEach, describe, expect, it } from "vitest";
import { captureLogs, type CapturedLog } from "../../test/logs.js";
import { AppError, handleError } from "./errors.js";
import { requestLog } from "./request-log.js";

// Mounted the same way as createApp: basePath, then the logger, then onError.
const app = new Hono()
  .basePath("/api")
  .use(requestLog)
  .onError(handleError)
  .get("/health", (c) => c.json({ ok: true }))
  .get("/chats", (c) => c.json([]))
  .get("/boom", () => { throw new TypeError("x is undefined"); })
  .get("/missing", () => { throw new AppError(404, "CHAT_NOT_FOUND", "Chat was not found."); })
  .get("/teapot", () => { throw new HTTPException(418, { message: "teapot" }); });

let logs: CapturedLog[];
beforeEach(async () => { logs = await captureLogs(); });
const http = () => logs.filter((record) => record.category === "app.http");

describe("request log", () => {
  it("writes one info record per request with a query-free path", async () => {
    expect((await app.request("/api/chats?q=secret%20plan")).status).toBe(200);
    expect(http()).toHaveLength(1);
    const [record] = http();
    expect(record).toMatchObject({ level: "info", properties: { method: "GET", path: "/api/chats", status: 200 } });
    expect(typeof record!.properties.durationMs).toBe("number");
    expect(JSON.stringify(record)).not.toContain("secret");
  });

  it("logs the health check at debug only", async () => {
    await app.request("/api/health");
    expect(http().map(({ level }) => level)).toEqual(["debug"]);
  });
});

describe("unexpected errors", () => {
  it("logs one error record with context and keeps the 500 body unchanged", async () => {
    const response = await app.request("/api/boom?token=abc");
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ code: "INTERNAL_ERROR", message: "Internal server error" });
    const errors = http().filter(({ level }) => level === "error");
    expect(errors).toHaveLength(1);
    expect(errors[0]!.properties).toMatchObject({ method: "GET", path: "/api/boom",
      error: { name: "TypeError", message: "x is undefined", stack: expect.stringContaining("x is undefined") } });
    expect(http().find(({ level }) => level === "info")!.properties).toMatchObject({ status: 500 });
    expect(JSON.stringify(logs)).not.toContain("token=abc");
  });

  it.each([["/api/missing", 404], ["/api/teapot", 418]])("does not error-log the expected %s", async (path, status) => {
    expect((await app.request(path)).status).toBe(status);
    expect(http().map(({ level, properties }) => [level, properties.status])).toEqual([["info", status]]);
  });
});
