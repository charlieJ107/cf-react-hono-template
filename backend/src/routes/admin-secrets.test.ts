import { describe, expect, it, vi } from "vitest";
import { captureLogs } from "../../test/logs.js";
import { testAppDeps } from "../../test/app-deps.js";
import { createApp, type AppDeps, type ErrorBody } from "../app.js";

function app(user: { id: string; role?: string } | null, secrets: AppDeps["secrets"]) {
  const auth = { handler: vi.fn(), api: { getSession: async () => (user ? { user, session: {} } : null) } } as unknown as AppDeps["auth"];
  return createApp({
    ...testAppDeps(),
    auth,
    secrets,
  });
}
const post = (api: ReturnType<typeof app>, path: string) => api.request(path, { method: "POST" });

describe("An administrator re-encrypts every consumer's secrets", () => {
  it("answers the total and each consumer's count", async () => {
    const reencrypt = vi.fn(async () => [{ purpose: "a/v1", reencrypted: 2 }, { purpose: "b/v1", reencrypted: 1 }]);
    const res = await post(app({ id: "admin", role: "admin" }, { reencrypt }), "/api/admin/secrets/reencrypt");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ reencrypted: 3, consumers: [{ purpose: "a/v1", reencrypted: 2 }, { purpose: "b/v1", reencrypted: 1 }] });
    expect(reencrypt).toHaveBeenCalledTimes(1);
  });

  it("answers 401 without a session and 403 without the admin role, calling no consumer", async () => {
    const reencrypt = vi.fn(async () => []);
    const anonymous = await post(app(null, { reencrypt }), "/api/admin/secrets/reencrypt");
    expect([anonymous.status, ((await anonymous.json()) as ErrorBody).code]).toEqual([401, "UNAUTHORIZED"]);
    const user = await post(app({ id: "u", role: "user" }, { reencrypt }), "/api/admin/secrets/reencrypt");
    expect([user.status, ((await user.json()) as ErrorBody).code]).toEqual([403, "FORBIDDEN"]);
    expect(reencrypt).not.toHaveBeenCalled();
  });

  it("answers 500 INTERNAL_ERROR when a consumer rejects, with the cause in the log only", async () => {
    const logs = await captureLogs();
    const reencrypt = vi.fn(() => Promise.reject(new Error("consumer table unavailable")));
    const res = await post(app({ id: "admin", role: "admin" }, { reencrypt }), "/api/admin/secrets/reencrypt");
    expect(res.status).toBe(500);
    const body = await res.text();
    expect((JSON.parse(body) as ErrorBody).code).toBe("INTERNAL_ERROR");
    expect(body).not.toContain("consumer table unavailable");
    expect(JSON.stringify(logs)).toContain("consumer table unavailable");
  });

  it("no longer serves the former credentials route", async () => {
    const reencrypt = vi.fn(async () => []);
    const res = await post(app({ id: "admin", role: "admin" }, { reencrypt }), "/api/admin/credentials/reencrypt");
    expect([res.status, ((await res.json()) as ErrorBody).code]).toEqual([404, "NOT_FOUND"]);
    expect(reencrypt).not.toHaveBeenCalled();
  });
});
