import { describe, expect, it } from "vitest";
import { sql } from "kysely";
import { d1SchemaDb } from "../../../test/sqlite.js";
import { settingsContract } from "../../../test/settings-contract.js";
import { createSqliteSettings } from "./settings.js";

describe("settings/store on SQLite (the D1 schema)", () => {
  it("passes the settings contract, concurrent patches included", async () => {
    const { db, ready } = d1SchemaDb({ organizations: ["tenant-1", "tenant-2"] });
    await ready;
    const summary = await settingsContract({ repository: createSqliteSettings(db), concurrent: createSqliteSettings(db), tenants: ["tenant-1", "tenant-2"] });
    expect(summary).toBeTruthy();
    await db.destroy();
  });

  it("revives a soft-deleted row empty", async () => {
    const { db, ready } = d1SchemaDb({ organizations: ["t"] });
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
