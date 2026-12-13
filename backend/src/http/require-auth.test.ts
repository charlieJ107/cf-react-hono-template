import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import type { AuthSession } from "../auth/auth.js";
import { isPersonalTenant, personalTenantId } from "../tenancy/owner.js";
import { handleError } from "./errors.js";
import { requireAdmin } from "./require-admin.js";
import { requireAuth, type RequestAuth } from "./require-auth.js";

// tenancy/owner "A request resolves to one owner", "Every user has a personal space" and
// "Administrator routes need no tenant".

function sessionOf(userId: string, activeOrganizationId: string | null, role: string | null = null) {
  return { user: { id: userId, role }, session: { id: "s", userId, activeOrganizationId } } as unknown as AuthSession;
}

function app(session: AuthSession | null, tenants: Record<string, string[]>, personalSpaces = true, reads: string[] = []) {
  const auth: RequestAuth = {
    api: { getSession: () => Promise.resolve(session) } as unknown as RequestAuth["api"],
    memberships: { tenantsOf: (userId) => { reads.push(userId); return Promise.resolve(tenants[userId] ?? []); } },
    personalSpaces,
  };
  return new Hono()
    .onError(handleError)
    .get("/owned", requireAuth(auth), (c) => c.json(c.var.owner))
    .put("/admin", requireAdmin(auth), (c) => c.json({ saved: true }));
}

const owner = async (session: AuthSession | null, tenants: Record<string, string[]>, personalSpaces = true) => {
  const res = await app(session, tenants, personalSpaces).request("/owned");
  return { status: res.status, body: await res.json() as unknown };
};
const personal = (userId: string) => ({ status: 200, body: { tenantId: `personal:${userId}`, ownerId: userId } });

describe("personal space ids", () => {
  it("prefix the user id and are told apart from organization ids", () => {
    expect(personalTenantId("u")).toBe("personal:u");
    expect(isPersonalTenant(personalTenantId("u"))).toBe(true);
    expect(isPersonalTenant("t1")).toBe(false);
    expect(isPersonalTenant("default")).toBe(false);
  });
});

describe("requireAuth", () => {
  it("answers 401 UNAUTHORIZED without a session", async () => {
    expect(await owner(null, {})).toMatchObject({ status: 401, body: { code: "UNAUTHORIZED" } });
  });

  it("uses the active organization when the user is a member of it", async () => {
    expect(await owner(sessionOf("u", "t1"), { u: ["t2", "t1"] })).toEqual({ status: 200, body: { tenantId: "t1", ownerId: "u" } });
  });

  it("without an active organization, acts in the personal space and reads no membership", async () => {
    const reads: string[] = [];
    const res = await app(sessionOf("u", null), { u: ["t1"] }, true, reads).request("/owned");
    expect({ status: res.status, body: await res.json() as unknown }).toEqual(personal("u"));
    expect(reads).toEqual([]);
    expect(await owner(sessionOf("u", null), { u: ["t1", "t2"] })).toEqual(personal("u"));
  });

  it("acts in the personal space for a user who is a member of no organization", async () => {
    expect(await owner(sessionOf("u", null), {})).toEqual(personal("u"));
  });

  it("after removal from the active organization, falls back to the personal space", async () => {
    expect(await owner(sessionOf("u", "t1"), { u: ["t2"] })).toEqual(personal("u"));
  });

  it("never acts in another user's personal space, whatever the session names", async () => {
    expect(await owner(sessionOf("u", "personal:v"), { u: [] })).toEqual(personal("u"));
  });

  describe("with personal spaces off", () => {
    it("uses the only membership without an active organization (for example a request with an API key)", async () => {
      expect(await owner(sessionOf("u", null), { u: ["t1"] }, false)).toEqual({ status: 200, body: { tenantId: "t1", ownerId: "u" } });
    });

    it("answers 403 NO_TENANT with several memberships and no active organization", async () => {
      expect(await owner(sessionOf("u", null), { u: ["t1", "t2"] }, false)).toMatchObject({ status: 403, body: { code: "NO_TENANT" } });
    });

    it("falls back to the only remaining membership after removal from the active organization", async () => {
      expect(await owner(sessionOf("u", "t1"), { u: ["t2"] }, false)).toEqual({ status: 200, body: { tenantId: "t2", ownerId: "u" } });
    });

    it("answers 403 NO_TENANT to a user who is a member of no organization", async () => {
      expect(await owner(sessionOf("u", "t1"), {}, false)).toMatchObject({ status: 403, body: { code: "NO_TENANT" } });
    });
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
