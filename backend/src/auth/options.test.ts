import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import type { Kysely } from "kysely";
import { describe, expect, it } from "vitest";
import { memoryTenancyStore } from "../../test/tenancy.js";
import { parseEnv } from "../config/env.js";
import { joinDefaultTenant, noAdmission, type TenantAdmission } from "../tenancy/admission.js";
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
  type Store = ReturnType<typeof memoryTenancyStore>["store"];
  const hook = (store: Store, tenancy: { admission?: TenantAdmission; personalSpaces?: boolean } = {}) =>
    createAuthOptions(db, "postgres", parseEnv(base), { store, ...tenancy }).databaseHooks.session.create.before;
  const session = { userId: "alice", token: "t" };
  const withDefault = () => memoryTenancyStore({ users: [alice], organizations: [{ id: "default", slug: "default" }] });

  it("as shipped, admits nobody and starts the session in the personal space", async () => {
    const tenancy = withDefault();
    expect(await hook(tenancy.store)(session)).toEqual({ data: { ...session, activeOrganizationId: null } });
    expect(tenancy.members).toEqual([]);
    expect(await noAdmission(alice)).toBeNull();
  });

  it("joinDefaultTenant joins a new user to the default organization; the session starts in the personal space, or there with personal spaces off", async () => {
    const on = withDefault();
    expect(await hook(on.store, { admission: joinDefaultTenant(on.store) })(session)).toEqual({ data: { ...session, activeOrganizationId: null } });
    expect(on.members).toEqual([{ tenantId: "default", userId: "alice", role: "member" }]);
    const off = withDefault();
    expect(await hook(off.store, { admission: joinDefaultTenant(off.store), personalSpaces: false })(session))
      .toEqual({ data: { ...session, activeOrganizationId: "default" } });
  });

  it("joinDefaultTenant admits nobody when the default organization is missing", async () => {
    const tenancy = memoryTenancyStore({ users: [alice] });
    expect(await hook(tenancy.store, { admission: joinDefaultTenant(tenancy.store), personalSpaces: false })(session))
      .toEqual({ data: { ...session, activeOrganizationId: null } });
    expect(tenancy.members).toEqual([]);
  });

  it("does not call the strategy for a user who already has a tenant; with personal spaces off, starts in the earliest membership", async () => {
    const tenancy = withDefault();
    await tenancy.store.addMember({ tenantId: "t1", userId: "alice", role: "member" });
    await tenancy.store.addMember({ tenantId: "t2", userId: "alice", role: "member" });
    let called = 0;
    const counting: TenantAdmission = (user) => { called++; return joinDefaultTenant(tenancy.store)(user); };
    expect(await hook(tenancy.store, { admission: counting })(session)).toEqual({ data: { ...session, activeOrganizationId: null } });
    expect(await hook(tenancy.store, { admission: counting, personalSpaces: false })(session)).toEqual({ data: { ...session, activeOrganizationId: "t1" } });
    expect(called).toBe(0);
    expect(tenancy.members.map((m) => m.tenantId)).toEqual(["t1", "t2"]);
  });

  it("keeps one membership when two first sessions are created at once", async () => {
    const tenancy = withDefault();
    const first = hook(tenancy.store, { admission: joinDefaultTenant(tenancy.store), personalSpaces: false });
    const results = await Promise.all([first(session), first({ ...session, token: "u" })]);
    expect(results.map((r) => r.data.activeOrganizationId)).toEqual(["default", "default"]);
    expect(tenancy.members).toHaveLength(1);
  });
});

describe("organization settings (tenancy/membership)", () => {
  // A real better-auth instance over the memory adapter, with this deployment's plugin options.
  async function signedIn() {
    const tenancy = memoryTenancyStore({ users: [alice] });
    const tables = { user: [], session: [], account: [], verification: [], apikey: [], organization: [], member: [], invitation: [] };
    const auth = betterAuth({ ...createAuthOptions(db, "postgres", parseEnv(base), { store: tenancy.store }), database: memoryAdapter(tables) });
    const context = await auth.$context;
    const user = await context.internalAdapter.createUser({ email: "bob@example.com", name: "Bob", emailVerified: true }, { method: "admin" });
    const session = await context.internalAdapter.createSession(user.id);
    // Through the HTTP handler, as the browser calls it (disabledPaths applies to requests, not to auth.api).
    const call = (method: "GET" | "POST", path: string, body?: unknown) => auth.handler(new Request(`http://localhost:5173/api/auth${path}`, {
      method, headers: { authorization: `Bearer ${session.token}`, origin: "http://localhost:5173", "content-type": "application/json" },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}) }));
    return { auth, user, tables, call, headers: new Headers({ authorization: `Bearer ${session.token}` }) };
  }

  it("lets a signed-in user create an organization, as its only member and owner, and makes it active", async () => {
    const { call, user, tables } = await signedIn();
    const response = await call("POST", "/organization/create", { name: "Mine", slug: "mine" });
    expect(response.status).toBe(200);
    const created = await response.json() as { id: string };
    expect(tables.member).toEqual([expect.objectContaining({ organizationId: created.id, userId: user.id, role: "owner" })]);
    expect(tables.session).toEqual([expect.objectContaining({ userId: user.id, activeOrganizationId: created.id })]);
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

  it("lists an organization's members to its members, and set-active switches to it and back to the personal space", async () => {
    const { auth, call, user, tables } = await signedIn();
    const other = await (await auth.$context).internalAdapter.createUser({ email: "carol@example.com", name: "Carol", emailVerified: true }, { method: "admin" });
    const now = new Date();
    (tables.organization as unknown[]).push({ id: "team", name: "Team", slug: "team", createdAt: now });
    (tables.member as unknown[]).push({ id: "m1", organizationId: "team", userId: user.id, role: "member", createdAt: now },
      { id: "m2", organizationId: "team", userId: other.id, role: "member", createdAt: now });

    const members = await call("GET", "/organization/list-members?organizationId=team");
    expect(members.status).toBe(200);
    expect(await members.text()).toMatch(/carol@example\.com/);

    const active = await call("POST", "/organization/set-active", { organizationId: "team" });
    expect(active.status).toBe(200);
    expect(await active.json()).toMatchObject({ id: "team" });
    expect((await call("POST", "/organization/set-active", { organizationId: null })).status).toBe(200);
    expect(tables.session).toEqual([expect.objectContaining({ activeOrganizationId: null })]);

    expect((await call("POST", "/organization/leave", { organizationId: "team" })).status).toBe(200);
    expect(tables.member).toHaveLength(1);
  });
});
