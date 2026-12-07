import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import type { AuthSession } from "../auth/auth.js";
import { handleError } from "./errors.js";
import { requireAdmin } from "./require-admin.js";
import { requireAuth, type RequestAuth } from "./require-auth.js";

// tenancy/owner "A request resolves to one owner" and "Administrator routes need no tenant".

function sessionOf(userId: string, activeOrganizationId: string | null, role: string | null = null) {
  return { user: { id: userId, role }, session: { id: "s", userId, activeOrganizationId } } as unknown as AuthSession;
}

function app(session: AuthSession | null, tenants: Record<string, string[]>) {
  const auth: RequestAuth = {
    api: { getSession: () => Promise.resolve(session) } as unknown as RequestAuth["api"],
    memberships: { tenantsOf: (userId) => Promise.resolve(tenants[userId] ?? []) },
  };
  return new Hono()
    .onError(handleError)
    .get("/owned", requireAuth(auth), (c) => c.json(c.var.owner))
    .put("/admin", requireAdmin(auth), (c) => c.json({ saved: true }));
}

const owner = async (session: AuthSession | null, tenants: Record<string, string[]>) => {
  const res = await app(session, tenants).request("/owned");
  return { status: res.status, body: await res.json() as unknown };
};

describe("requireAuth", () => {
  it("answers 401 UNAUTHORIZED without a session", async () => {
    expect(await owner(null, {})).toMatchObject({ status: 401, body: { code: "UNAUTHORIZED" } });
  });

  it("uses the active organization when the user is a member of it", async () => {
    expect(await owner(sessionOf("u", "t1"), { u: ["t2", "t1"] })).toEqual({ status: 200, body: { tenantId: "t1", ownerId: "u" } });
  });

  it("without an active organization, uses the only membership (for example a request with an API key)", async () => {
    expect(await owner(sessionOf("u", null), { u: ["t1"] })).toEqual({ status: 200, body: { tenantId: "t1", ownerId: "u" } });
  });

  it("without an active organization and with several memberships, answers 403 NO_TENANT", async () => {
    expect(await owner(sessionOf("u", null), { u: ["t1", "t2"] })).toMatchObject({ status: 403, body: { code: "NO_TENANT" } });
  });

  it("after removal from the active organization, falls back to the only remaining membership", async () => {
    expect(await owner(sessionOf("u", "t1"), { u: ["t2"] })).toEqual({ status: 200, body: { tenantId: "t2", ownerId: "u" } });
  });

  it("answers 403 NO_TENANT to a user who is a member of no organization", async () => {
    expect(await owner(sessionOf("u", "t1"), {})).toMatchObject({ status: 403, body: { code: "NO_TENANT" } });
  });
});

describe("requireAdmin", () => {
  it("lets a platform administrator with no membership through", async () => {
    const res = await app(sessionOf("admin", null, "admin"), {}).request("/admin", { method: "PUT" });
    expect(res.status).toBe(200);
  });

  it("refuses an organization's owner without the platform admin role with 403 FORBIDDEN", async () => {
    const res = await app(sessionOf("u", "t1", "user"), { u: ["t1"] }).request("/admin", { method: "PUT" });
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: "FORBIDDEN" });
  });
});
