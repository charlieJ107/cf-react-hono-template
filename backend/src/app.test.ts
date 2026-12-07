import { describe, expect, it, vi } from "vitest";
import { captureLogs } from "../test/logs.js";
import { type AppDeps, createApp, type ErrorBody } from "./app.js";
import type { AuthSession } from "./auth/auth.js";
import { testAppDeps } from "../test/app-deps.js";

function setup(session: AuthSession | null | Error = null) {
  const getSession = vi.fn(async () => {
    if (session instanceof Error) throw session;
    return session;
  });
  const handler = vi.fn(async () => new Response("from better-auth"));
  const auth = { handler, api: { getSession } } as unknown as AppDeps["auth"];
  return { app: createApp({
    ...testAppDeps(),
    auth,
  }), handler, getSession };
}

const signedIn = {
  user: {
    id: "u1",
    name: "Ada Lovelace",
    email: "ada@example.com",
    emailVerified: true,
    image: null,
    role: null,
    createdAt: new Date("2026-01-02T03:04:05.000Z"),
    updatedAt: new Date("2026-01-02T03:04:05.000Z"),
  },
  session: { id: "s1", userId: "u1", token: "t", expiresAt: new Date("2030-01-01T00:00:00.000Z") },
} as unknown as AuthSession;

describe("error envelope", () => {
  it("returns NOT_FOUND as JSON for unknown /api routes", async () => {
    const res = await setup().app.request("/api/does-not-exist");
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({
      code: "NOT_FOUND",
      message: "No route for GET /api/does-not-exist",
    } satisfies ErrorBody);
  });

  it("hides unexpected errors behind INTERNAL_ERROR", async () => {
    const logs = await captureLogs();
    const res = await setup(new Error("database exploded")).app.request("/api/me");
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ code: "INTERNAL_ERROR", message: "Internal server error" });
    expect(logs).toContainEqual(expect.objectContaining({ category: "app.http", level: "error",
      properties: expect.objectContaining({ path: "/api/me", error: expect.objectContaining({ message: "database exploded" }) }) }));
  });
});

describe("request id (observability/logging)", () => {
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  const httpRecords = (logs: Awaited<ReturnType<typeof captureLogs>>) => logs.filter((record) => record.category === "app.http");

  it("generates a UUID, returns it in X-Request-Id and puts it on the app.http record", async () => {
    const logs = await captureLogs();
    const res = await setup(signedIn).app.request("/api/me", { headers: { cookie: "better-auth.session_token=t" } });
    expect(res.status).toBe(200);
    const id = res.headers.get("X-Request-Id");
    expect(id).toMatch(UUID);
    expect(httpRecords(logs)).toEqual([expect.objectContaining({ level: "info", properties: expect.objectContaining({ requestId: id }) })]);
    expect(httpRecords(logs)[0]!.properties).not.toHaveProperty("runId");
  });

  it("gives a 500 response and both of its records one id", async () => {
    const logs = await captureLogs();
    const res = await setup(new Error("database exploded")).app.request("/api/me");
    expect(res.status).toBe(500);
    const id = res.headers.get("X-Request-Id");
    expect(id).toMatch(UUID);
    const records = httpRecords(logs);
    expect(records.map((record) => record.level).sort()).toEqual(["error", "info"]);
    for (const record of records) expect(record.properties.requestId).toBe(id);
  });

  it("uses a supplied id of allowed characters", async () => {
    const logs = await captureLogs();
    const res = await setup().app.request("/api/me", { headers: { "X-Request-Id": "7f3c-edge-42" } });
    expect(res.headers.get("X-Request-Id")).toBe("7f3c-edge-42");
    expect(httpRecords(logs).map((record) => record.properties.requestId)).toEqual(["7f3c-edge-42"]);
  });

  it.each([
    ["too long", "a".repeat(256)],
    ["a space", "edge 42"],
    ["a quote", "edge\"42"],
    ["a line break", "edge\n42"],
  ])("replaces a supplied id with %s by a generated UUID", async (_case, supplied) => {
    const logs = await captureLogs();
    // A Headers object rejects a raw line break, so the request is built without validation.
    const request = new Request("http://localhost/api/me");
    Object.defineProperty(request, "headers", { value: { get: (name: string) => (name.toLowerCase() === "x-request-id" ? supplied : null),
      has: () => false, forEach: () => {}, entries: () => [][Symbol.iterator](), [Symbol.iterator]: () => [][Symbol.iterator]() } });
    const res = await setup().app.fetch(request);
    const id = res.headers.get("X-Request-Id");
    expect(id).toMatch(UUID);
    expect(JSON.stringify(logs)).not.toContain(JSON.stringify(supplied).slice(1, -1));
    expect(httpRecords(logs).map((record) => record.properties.requestId)).toEqual([id]);
  });

  it("returns the id on a response a route builds itself, such as a stream or Better Auth's", async () => {
    const logs = await captureLogs();
    const res = await setup().app.request("/api/auth/get-session", { headers: { "X-Request-Id": "edge-7" } });
    expect(await res.text()).toBe("from better-auth");
    expect(res.headers.get("X-Request-Id")).toBe("edge-7");
    expect(httpRecords(logs).map((record) => record.properties.requestId)).toEqual(["edge-7"]);
  });

  it("allows the longest id the rule allows", async () => {
    const res = await setup().app.request("/api/me", { headers: { "X-Request-Id": "a".repeat(255) } });
    expect(res.headers.get("X-Request-Id")).toBe("a".repeat(255));
  });
});

describe("/api/auth/*", () => {
  it("is handled by better-auth", async () => {
    const { app, handler } = setup();
    const res = await app.request("/api/auth/get-session");
    expect(await res.text()).toBe("from better-auth");
    expect(handler).toHaveBeenCalledOnce();
  });
});

describe("GET /api/me", () => {
  it("rejects anonymous requests with UNAUTHORIZED", async () => {
    const res = await setup(null).app.request("/api/me");
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ code: "UNAUTHORIZED", message: "Sign in required" });
  });

  it("returns the signed-in user's profile", async () => {
    const { app, getSession } = setup(signedIn);
    const res = await app.request("/api/me", { headers: { cookie: "better-auth.session_token=t" } });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      id: "u1",
      name: "Ada Lovelace",
      email: "ada@example.com",
      emailVerified: true,
      image: null,
      role: "user",
      createdAt: "2026-01-02T03:04:05.000Z",
    });
    // The session is resolved from the incoming request headers (cookie or bearer token).
    const [{ headers }] = getSession.mock.calls[0] as unknown as [{ headers: Headers }];
    expect(headers.get("cookie")).toBe("better-auth.session_token=t");
  });
});
