import { describe, expect, it } from "vitest";
import { sql } from "kysely";
import { d1SchemaDb } from "../../../test/sqlite.js";
import { settingsContract } from "../../../test/settings-contract.js";
import { createSqliteSettings } from "./settings.js";

describe("settings/store on SQLite (the D1 schema)", () => {
  it("passes the settings contract, concurrent patches included", async () => {
    const { db, ready } = d1SchemaDb();
    await ready;
    const summary = await settingsContract({ repository: createSqliteSettings(db), concurrent: createSqliteSettings(db), tenants: ["tenant-1", "tenant-2"] });
    expect(summary).toBeTruthy();
    await db.destroy();
  });

  // tenancy/owner "Owned tables carry the tenant in their keys" on the D1 schema.
  it("accepts a personal tenant only on its own user's rows, and needs no organization row", async () => {
    const { db, ready } = d1SchemaDb();
    await ready;
    const insert = (tenantId: string, subjectId: string) => sql`insert into settings (scope, tenant_id, subject_id, namespace, value, created_at, updated_at)
      values ('user', ${tenantId}, ${subjectId}, 'n', '{}', '', '')`.execute(db);
    await expect(insert("personal:v", "u")).rejects.toThrow(/CHECK constraint/);
    await insert("personal:u", "u");
    await insert("org-without-row", "u");
    const repository = createSqliteSettings(db);
    const own = { tenantId: "personal:w", ownerId: "w" };
    expect(await repository.patch("user", own, [{ namespace: "n", set: { a: 1 }, reset: [] }])).toEqual({ n: { a: 1 } });
    await db.destroy();
  });

  it("revives a soft-deleted row empty", async () => {
    const { db, ready } = d1SchemaDb();
    await ready;
    const repository = createSqliteSettings(db);
    const owner = { tenantId: "t", ownerId: "u" };
    await repository.patch("user", owner, [{ namespace: "n", set: { a: 1 }, reset: [] }]);
    await sql`update settings set deleted_at = ${new Date().toISOString()}`.execute(db);
    expect(await repository.read("user", owner)).toEqual({});
    expect(await repository.patch("user", owner, [{ namespace: "n", set: { b: 2 }, reset: [] }])).toEqual({ n: { b: 2 } });
    await db.destroy();
  });
});
