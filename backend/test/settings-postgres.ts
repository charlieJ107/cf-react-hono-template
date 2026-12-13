import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { sql, type Kysely } from "kysely";
import { down, up } from "../db/migrations/1792362343220_settings.js";
import { createPostgresDb } from "../src/infra/postgres/db.js";
import { createPostgresSettings, type SettingsTables } from "../src/infra/postgres/settings.js";
import { settingsContract } from "./settings-contract.js";

// Real-Postgres acceptance for settings/store. Run with
// node --env-file=.env --import tsx backend/test/settings-postgres.ts [--allow-remote].
// The suite runs in a fresh UUID schema holding only the settings migration (it references no other
// table), reached through the host without the pooler; the schema is dropped at the end.
// Two pools stand for two backend instances, so the concurrent patches are real concurrent statements.
const connection = new URL(process.env.DATABASE_URL!);
if (!["localhost", "127.0.0.1", "[::1]"].includes(connection.hostname) && !process.argv.includes("--allow-remote")) {
  throw new Error("Pass --allow-remote to use a remote database.");
}
connection.hostname = connection.hostname.replace(/-pooler\./, ".");
const schema = "settings_check_" + randomUUID().replaceAll("-", "");
connection.searchParams.set("options", `-c search_path=${schema},public`);
const first = createPostgresDb<SettingsTables>(connection.href);
const second = createPostgresDb<SettingsTables>(connection.href);
const migrate = (step: (db: Kysely<unknown>) => Promise<void>) => first.transaction().execute((tx) => step(tx as unknown as Kysely<unknown>));
let summary = "";
try {
  await first.schema.createSchema(schema).execute();
  try {
    const tenants = ["tenant-1", "tenant-2"] as const;
    await migrate(up);
    // down then up succeeds.
    await migrate(down);
    await migrate(up);

    // Table shape matches settings/store "Stored overrides belong to a scope".
    const columns = await sql<{ column_name: string; data_type: string; is_nullable: string }>`select column_name, data_type, is_nullable
      from information_schema.columns where table_schema = ${schema} and table_name = 'settings' order by ordinal_position`.execute(first);
    assert.deepEqual(columns.rows.map((c) => [c.column_name, c.data_type, c.is_nullable]), [
      ["scope", "text", "NO"], ["tenant_id", "text", "NO"], ["subject_id", "text", "NO"], ["namespace", "text", "NO"], ["value", "jsonb", "NO"],
      ["created_at", "timestamp with time zone", "NO"], ["updated_at", "timestamp with time zone", "NO"], ["deleted_at", "timestamp with time zone", "YES"],
    ]);
    const key = await sql<{ columns: string }>`select string_agg(a.attname, ',' order by k.ordinality) as columns
      from pg_index i join pg_class t on t.oid = i.indrelid join pg_namespace n on n.oid = t.relnamespace
      cross join unnest(i.indkey) with ordinality as k(attnum, ordinality) join pg_attribute a on a.attrelid = t.oid and a.attnum = k.attnum
      where n.nspname = ${schema} and t.relname = 'settings' and i.indisprimary`.execute(first);
    assert.equal(key.rows[0]!.columns, "scope,tenant_id,subject_id,namespace");
    await assert.rejects(sql`insert into settings (scope, tenant_id, subject_id, namespace, value) values ('tenant', 'tenant-1', 't', 'chat', '{}')`.execute(first), { code: "23514" });

    // tenancy/owner "Owned tables carry the tenant in their keys": a personal tenant only on its own
    // user's rows; an organization tenant id is not checked against organization (no foreign key).
    await assert.rejects(sql`insert into settings (scope, tenant_id, subject_id, namespace, value) values ('user', 'personal:v', 'u', 'chat', '{}')`.execute(first), { code: "23514" });
    await sql`insert into settings (scope, tenant_id, subject_id, namespace, value) values ('user', 'personal:u', 'u', 'chat', '{}')`.execute(first);
    await sql`delete from settings where subject_id = 'u'`.execute(first);

    const repository = createPostgresSettings(first);
    const { races } = await settingsContract({ repository, concurrent: createPostgresSettings(second), tenants });
    const deleted = { tenantId: tenants[0], ownerId: "deleted" };

    // A soft-deleted row reads as absent and a later patch revives it without its old members.
    await repository.patch("user", deleted, [{ namespace: "chat", set: { memory: false, defaultModel: "m" }, reset: [] }]);
    await sql`update settings set deleted_at = current_timestamp where subject_id = 'deleted'`.execute(first);
    assert.deepEqual(await repository.read("user", deleted), {});
    assert.deepEqual(await repository.patch("user", deleted, [{ namespace: "chat", set: { memory: true }, reset: [] }]), { chat: { memory: true } });

    summary = `settings/store passed (${races} concurrent patch races on two pools), with the table shape, primary key, personal-tenant CHECK, scope CHECK and down/up checked.`;
  } finally {
    await first.schema.dropSchema(schema).cascade().execute();
  }
} finally {
  await Promise.all([first.destroy(), second.destroy()]);
}
console.log(`Postgres: ${summary} Removed schema ${schema}.`);
