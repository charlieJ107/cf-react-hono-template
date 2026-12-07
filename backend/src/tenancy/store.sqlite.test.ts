import { describe, expect, it } from "vitest";
import { sql } from "kysely";
import { d1SchemaDb } from "../../test/sqlite.js";
import { createTenancyStore } from "./store.js";

describe("tenancy store on SQLite (the D1 schema)", () => {
  it("creates an organization once, adds a membership once and reads memberships in order", async () => {
    const { db, ready } = d1SchemaDb({ organizations: ["default"] });
    await ready;
    const now = new Date().toISOString();
    await sql`insert into "user" (id, name, email, "emailVerified", "createdAt", "updatedAt") values ('u1', 'Ada', 'ada@example.com', 1, ${now}, ${now})`.execute(db);
    const store = createTenancyStore(db, "sqlite");

    expect(await store.organizationBySlug("default")).toBe("default");
    expect(await store.user("u1")).toEqual({ id: "u1", email: "ada@example.com", name: "Ada" });
    const created = await store.createOrganization({ name: "Mine", slug: "mine" });
    expect(created).toEqual(expect.any(String));
    expect(await store.createOrganization({ name: "Again", slug: "mine" })).toBeNull();

    await Promise.all([store.addMember({ tenantId: "default", userId: "u1", role: "member" }), store.addMember({ tenantId: "default", userId: "u1", role: "member" })]);
    // Memberships are ordered by creation time, kept to the millisecond on SQLite.
    await new Promise((resolve) => setTimeout(resolve, 5));
    await store.addMember({ tenantId: created!, userId: "u1", role: "owner" });
    expect(await store.tenantsOf("u1")).toEqual(["default", created]);
    expect((await store.members()).map((m) => [m.tenantId, m.userId, m.email])).toEqual(expect.arrayContaining([["default", "u1", "ada@example.com"]]));
    const { rows } = await sql<{ n: number }>`select count(*) as n from member`.execute(db);
    expect(Number(rows[0]!.n)).toBe(2);
    await db.destroy();
  });
});
