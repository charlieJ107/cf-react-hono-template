import { describe, expect, it, vi } from "vitest";
import { testSettings } from "../../test/settings.js";
import { testAppDeps } from "../../test/app-deps.js";
import { createApp, type AppDeps } from "../app.js";
import { settingsDefinitions } from "../settings-registry.js";

/**
 * /api/settings over the app's registry and an in-memory repository (settings/http-api), naming no
 * namespace: what holds whatever features are registered. Each feature tests its own namespace
 * (chat-settings.test.ts).
 */
function setup(user: string | null = "u") {
  const { repository, settings } = testSettings();
  const auth = { handler: vi.fn(), api: { getSession: async () => (user ? { user: { id: user } } : null) } } as unknown as AppDeps["auth"];
  const app = createApp({
    ...testAppDeps(),
    auth,
    settings,
  });
  const call = (method: "GET" | "PATCH", body?: unknown) => app.request("/api/settings", {
    method, headers: { "content-type": "application/json" }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
  return { repository, call };
}

describe("GET /api/settings", () => {
  it("answers one entry per registered namespace and writes nothing", async () => {
    const t = setup();
    const res = await t.call("GET");
    expect(res.status).toBe(200);
    const body = (await res.json()) as { settings: Record<string, { overridden: string[] }> };
    // Typed wide, so the test also compiles while no namespace is registered.
    const registered: readonly { namespace: string }[] = settingsDefinitions;
    expect(Object.keys(body.settings)).toEqual(registered.map((definition) => definition.namespace));
    for (const view of Object.values(body.settings)) expect(view.overridden).toEqual([]);
    expect(t.repository.rows.size).toBe(0);
  });
});

describe("PATCH /api/settings", () => {
  it("Rejected bodies: no member, an unknown namespace or not an object is 400 INVALID_REQUEST, and nothing is written", async () => {
    const t = setup();
    for (const body of [{}, { "no-such-namespace": { x: 1 } }, [], "x", null]) {
      const res = await t.call("PATCH", body);
      expect([res.status, ((await res.json()) as { code: string }).code], JSON.stringify(body)).toEqual([400, "INVALID_REQUEST"]);
    }
    expect(t.repository.rows.size).toBe(0);
  });
});

describe("/api/settings without a session", () => {
  it("Signed out: either route answers 401 UNAUTHORIZED and nothing is written", async () => {
    const t = setup(null);
    for (const res of [await t.call("GET"), await t.call("PATCH", { "no-such-namespace": { x: 1 } })])
      expect([res.status, ((await res.json()) as { code: string }).code]).toEqual([401, "UNAUTHORIZED"]);
    expect(t.repository.rows.size).toBe(0);
  });
});
