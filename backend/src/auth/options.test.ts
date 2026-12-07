import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import type { Kysely } from "kysely";
import { describe, expect, it } from "vitest";
import { memoryTenancyStore } from "../../test/tenancy.js";
import { parseEnv } from "../config/env.js";
import { joinDefaultTenant, noAdmission, personalTenant } from "../tenancy/admission.js";
import { createAuthOptions } from "./options.js";

const base = {
  DATABASE_URL: "postgres://app:app@localhost:5432/app",
  BETTER_AUTH_URL: "http://localhost:5173",
  BETTER_AUTH_SECRET: "test-only-secret-at-least-32-characters",
  S3_BUCKET: "bucket",
  S3_ACCESS_KEY_ID: "key-id",
  S3_SECRET_ACCESS_KEY: "secret",
};
// The user hook never touches the database; the session hook reads tenancy through the injected store.
const db = {} as Kysely<any>;

describe("ADMIN_EMAIL", () => {
  it("gives the role to a new account with that email, whatever its case, and to nobody else", async () => {
    const options = createAuthOptions(db, "postgres", parseEnv({ ...base, ADMIN_EMAIL: "Owner@Example.com" }));
    const before = options.databaseHooks.user.create.before;
    expect(await before({ email: "owner@example.COM" })).toEqual({ data: { email: "owner@example.COM", role: "admin" } });
    expect(await before({ email: "someone@example.com" })).toBeUndefined();
  });

  it("gives the role to nobody when unset or empty, and refuses a value that is not an email", async () => {
    for (const env of [base, { ...base, ADMIN_EMAIL: "" }]) {
      const before = createAuthOptions(db, "postgres", parseEnv(env)).databaseHooks.user.create.before;
      expect(await before({ email: "owner@example.com" })).toBeUndefined();
    }
    expect(() => parseEnv({ ...base, ADMIN_EMAIL: "owner" })).toThrow(/ADMIN_EMAIL/);
  });
});

const alice = { id: "alice", email: "alice@example.com", name: "Alice" };

describe("session.create.before (tenancy/membership)", () => {
  const hook = (store: ReturnType<typeof memoryTenancyStore>["store"], admission = joinDefaultTenant(store)) =>
    createAuthOptions(db, "postgres", parseEnv(base), { store, admission }).databaseHooks.session.create.before;
  const session = { userId: "alice", token: "t" };

  it("exists without ADMIN_EMAIL, joins a new user to the default organization and starts the session there", async () => {
    const tenancy = memoryTenancyStore({ users: [alice], organizations: [{ id: "default", slug: "default" }] });
    expect(await hook(tenancy.store)(session)).toEqual({ data: { ...session, activeOrganizationId: "default" } });
    expect(tenancy.members).toEqual([{ tenantId: "default", userId: "alice", role: "member" }]);
  });

  it("admits nobody when the default organization is missing: the session is created with no active organization", async () => {
    const tenancy = memoryTenancyStore({ users: [alice] });
    expect(await hook(tenancy.store)(session)).toEqual({ data: { ...session, activeOrganizationId: null } });
    expect(tenancy.members).toEqual([]);
  });

  it("does not call the strategy for a user who already has a tenant, and starts in the earliest membership", async () => {
    const tenancy = memoryTenancyStore({ users: [alice], organizations: [{ id: "default", slug: "default" }] });
    await tenancy.store.addMember({ tenantId: "t1", userId: "alice", role: "member" });
    await tenancy.store.addMember({ tenantId: "t2", userId: "alice", role: "member" });
    let called = 0;
    const counting = (user: typeof alice) => { called++; return joinDefaultTenant(tenancy.store)(user); };
    expect(await hook(tenancy.store, counting)(session)).toEqual({ data: { ...session, activeOrganizationId: "t1" } });
    expect(called).toBe(0);
    expect(tenancy.members.map((m) => m.tenantId)).toEqual(["t1", "t2"]);
  });

  it("keeps one membership when two first sessions are created at once", async () => {
    const tenancy = memoryTenancyStore({ users: [alice], organizations: [{ id: "default", slug: "default" }] });
    const results = await Promise.all([hook(tenancy.store)(session), hook(tenancy.store)({ ...session, token: "u" })]);
    expect(results.map((r) => r.data.activeOrganizationId)).toEqual(["default", "default"]);
    expect(tenancy.members).toHaveLength(1);
  });

  it("personalTenant creates one organization named after the user, as owner; noAdmission admits nobody", async () => {
    const fresh = memoryTenancyStore({ users: [alice] });
    expect(await hook(fresh.store, personalTenant(fresh.store))(session)).toEqual({ data: { ...session, activeOrganizationId: "org-1" } });
    expect(fresh.members).toEqual([{ tenantId: "org-1", userId: "alice", role: "owner" }]);

    // Ids that differ only in case are different users with different organizations.
    const tenancy = memoryTenancyStore({ users: [alice] });
    const upper = { id: "ALICE", email: "upper@example.com", name: "Upper" };
    expect(await personalTenant(tenancy.store)(alice)).toEqual({ tenantId: "org-1", role: "owner" });
    expect(await personalTenant(tenancy.store)(upper)).toEqual({ tenantId: "org-2", role: "owner" });
    expect([...tenancy.organizations.keys()]).toEqual(["personal-alice", "personal-ALICE"]);
    // A taken slug is refused, never joined: the user's own second attempt, or someone else's organization.
    await expect(personalTenant(tenancy.store)(alice)).rejects.toThrow(/taken/);
    const squatted = memoryTenancyStore({ users: [alice], organizations: [{ id: "someone-elses", slug: "personal-alice" }] });
    await expect(hook(squatted.store, personalTenant(squatted.store))(session)).rejects.toThrow(/taken/);
    expect(squatted.members).toEqual([]);
    expect(await noAdmission(alice)).toBeNull();
    const none = memoryTenancyStore({ users: [alice], organizations: [{ id: "default", slug: "default" }] });
    expect((await hook(none.store, noAdmission)(session)).data.activeOrganizationId).toBeNull();
    expect(none.members).toEqual([]);
  });
});

describe("organization settings (tenancy/membership)", () => {
  // A real better-auth instance over the memory adapter, with this deployment's plugin options.
  async function signedIn() {
    const tenancy = memoryTenancyStore({ users: [alice], organizations: [{ id: "default", slug: "default" }] });
    const tables = { user: [], session: [], account: [], verification: [], apikey: [], organization: [], member: [], invitation: [] };
    const auth = betterAuth({ ...createAuthOptions(db, "postgres", parseEnv(base), { store: tenancy.store }), database: memoryAdapter(tables) });
    const context = await auth.$context;
    const user = await context.internalAdapter.createUser({ email: "bob@example.com", name: "Bob", emailVerified: true }, { method: "admin" });
    const session = await context.internalAdapter.createSession(user.id);
    return { auth, user, tables, headers: new Headers({ authorization: `Bearer ${session.token}` }) };
  }

  it("refuses a signed-in user's create-organization call with 403 YOU_ARE_NOT_ALLOWED_TO_CREATE_A_NEW_ORGANIZATION", async () => {
    const { auth, headers, tables } = await signedIn();
    const response = await auth.api.createOrganization({ body: { name: "Mine", slug: "mine" }, headers, asResponse: true });
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: "YOU_ARE_NOT_ALLOWED_TO_CREATE_A_NEW_ORGANIZATION" });
    expect(tables.organization).toEqual([]);
  });

  it("refuses deleting an organization, even its owner's, with ORGANIZATION_DELETION_DISABLED", async () => {
    const { auth, headers, user, tables } = await signedIn();
    // A server-side call without headers is a system action, which the setting does not refuse.
    const created = await auth.api.createOrganization({ body: { name: "Owned", slug: "owned", userId: user.id } });
    const response = await auth.api.deleteOrganization({ body: { organizationId: created!.id }, headers, asResponse: true });
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ code: "ORGANIZATION_DELETION_DISABLED" });
    expect(tables.organization).toHaveLength(1);
  });

  // tenancy/membership "A member cannot read other members in this deployment", through the HTTP
  // handler (disabledPaths applies to requests, not to server-side auth.api calls).
  it("answers 404 for the member and invitation listings and for leave; set-active still works", async () => {
    const { auth, headers, user, tables } = await signedIn();
    const other = await (await auth.$context).internalAdapter.createUser({ email: "carol@example.com", name: "Carol", emailVerified: true }, { method: "admin" });
    const now = new Date();
    (tables.organization as unknown[]).push({ id: "default", name: "Default", slug: "default", createdAt: now });
    (tables.member as unknown[]).push({ id: "m1", organizationId: "default", userId: user.id, role: "member", createdAt: now },
      { id: "m2", organizationId: "default", userId: other.id, role: "member", createdAt: now });
    const call = (method: "GET" | "POST", path: string, body?: unknown) => auth.handler(new Request(`http://localhost:5173/api/auth${path}`, {
      method, headers: { authorization: headers.get("authorization")!, origin: "http://localhost:5173", "content-type": "application/json" },
      ...(body ? { body: JSON.stringify(body) } : {}) }));

    for (const path of ["/organization/list-members?organizationId=default", "/organization/get-full-organization?organizationId=default",
      `/organization/get-active-member-role?userId=${other.id}&organizationId=default`, "/organization/get-active-member",
      "/organization/list-invitations?organizationId=default"]) {
      const response = await call("GET", path);
      expect([path, response.status]).toEqual([path, 404]);
      expect(await response.text()).not.toMatch(/carol/);
    }
    expect((await call("POST", "/organization/leave", { organizationId: "default" })).status).toBe(404);
    expect(tables.member).toHaveLength(2);

    const active = await call("POST", "/organization/set-active", { organizationId: "default" });
    expect(active.status).toBe(200);
    expect(await active.json()).toMatchObject({ id: "default" });
  });
});
