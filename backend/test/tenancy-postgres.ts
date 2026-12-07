import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { sql, type Kysely } from "kysely";
import { Migrator, type Migration } from "kysely/migration";
import { seed } from "../db/seeds/1792362343212_default_organization.js";
import { createPostgresDb } from "../src/infra/postgres/db.js";
import { admitAndChooseTenant, joinDefaultTenant, personalTenant } from "../src/tenancy/admission.js";
import { createTenancyStore } from "../src/tenancy/store.js";

// Real-Postgres acceptance for tenancy. Run with
// node --env-file=.env --import tsx backend/test/tenancy-postgres.ts [--allow-remote].
// Runs the whole migration timeline in a fresh UUID schema (through the host without the pooler),
// checks the tenant column and keys of every table against tenancy/owner "Owned tables carry the
// tenant in their keys", the auth baseline's member index, the default-organization seed run twice,
// and the Kysely tenancy store under concurrent admissions; the schema is dropped at the end.
const connection = new URL(process.env.DATABASE_URL!);
if (!["localhost", "127.0.0.1", "[::1]"].includes(connection.hostname) && !process.argv.includes("--allow-remote")) {
  throw new Error("Pass --allow-remote to use a remote database.");
}
connection.hostname = connection.hostname.replace(/-pooler\./, ".");
const schema = "tenancy_check_" + randomUUID().replaceAll("-", "");
connection.searchParams.set("options", `-c search_path=${schema},public`);
const db = createPostgresDb<any>(connection.href);
const migrationFolder = fileURLToPath(new URL("../db/migrations", import.meta.url));

// tenancy/owner "Owned tables carry the tenant in their keys" (Shape).
const tenantNotNull = ["settings"];
const platformWide = ["user", "session", "account", "verification", "apikey", "organization", "member", "invitation", "kysely_migration", "kysely_migration_lock"];

let summary = "";
try {
  await db.schema.createSchema(schema).execute();
  try {
    // Kysely's FileMigrationProvider imports absolute paths, which Node refuses on Windows; file URLs work everywhere.
    const provider = { async getMigrations() {
      const migrations: Record<string, Migration> = {};
      for (const file of (await fs.readdir(migrationFolder)).filter((name) => name.endsWith(".ts")).sort()) {
        migrations[file.slice(0, -3)] = await import(pathToFileURL(path.join(migrationFolder, file)).href) as Migration;
      }
      return migrations;
    } };
    const migrator = new Migrator({ db: db as Kysely<unknown>, provider, migrationTableSchema: schema });
    const { error, results } = await migrator.migrateToLatest();
    if (error) throw error;
    const failed = results?.find((r) => r.status !== "Success");
    assert.equal(failed, undefined, `migration ${failed?.migrationName} did not succeed`);

    // Every table, and whether its tenant_id is nullable.
    const columns = await sql<{ table_name: string; tenant: string | null; owner: boolean }>`
      select t.table_name,
        (select c.is_nullable from information_schema.columns c where c.table_schema = t.table_schema and c.table_name = t.table_name and c.column_name = 'tenant_id') as tenant,
        exists (select 1 from information_schema.columns c where c.table_schema = t.table_schema and c.table_name = t.table_name and c.column_name in ('owner_id', 'user_id')) as owner
      from information_schema.tables t where t.table_schema = ${schema} and t.table_type = 'BASE TABLE' order by t.table_name`.execute(db);
    const byName = new Map(columns.rows.map((row) => [row.table_name, row]));
    for (const name of [...tenantNotNull]) assert.equal(byName.get(name)?.tenant, "NO", `${name}.tenant_id is not null`);
    for (const name of platformWide) assert.equal(byName.get(name)?.tenant ?? null, null, `${name} has no tenant column`);
    const unclassified = columns.rows.filter((row) => ![...tenantNotNull, ...platformWide].includes(row.table_name));
    assert.deepEqual(unclassified.map((row) => row.table_name), [], "every table is classified");
    for (const row of columns.rows) {
      if (row.owner) assert.notEqual(row.tenant, null, `${row.table_name} has an owner column and a tenant column`);
    }

    // Every tenant_id references organization (id) with ON DELETE RESTRICT.
    const foreign = await sql<{ table_name: string; delete_rule: string }>`
      select tc.table_name, rc.delete_rule from information_schema.table_constraints tc
      join information_schema.referential_constraints rc on rc.constraint_schema = tc.constraint_schema and rc.constraint_name = tc.constraint_name
      join information_schema.key_column_usage k on k.constraint_schema = tc.constraint_schema and k.constraint_name = tc.constraint_name
      join information_schema.constraint_column_usage u on u.constraint_schema = tc.constraint_schema and u.constraint_name = tc.constraint_name
      where tc.table_schema = ${schema} and tc.constraint_type = 'FOREIGN KEY' and k.column_name = 'tenant_id' and u.table_name = 'organization'
        and (select count(*) from information_schema.key_column_usage k2 where k2.constraint_schema = tc.constraint_schema and k2.constraint_name = tc.constraint_name) = 1`.execute(db);
    const restricted = new Map(foreign.rows.map((row) => [row.table_name, row.delete_rule]));
    for (const name of [...tenantNotNull]) {
      assert.equal(restricted.get(name), "RESTRICT", `${name}.tenant_id references organization on delete restrict`);
    }

    // Every unique index or primary key that contains an owner column has tenant_id before it.
    const keys = await sql<{ table_name: string; index_name: string; columns: string[] }>`
      select t.relname as table_name, ci.relname as index_name, array_agg(a.attname::text order by k.ordinality) as columns
      from pg_index i join pg_class t on t.oid = i.indrelid join pg_class ci on ci.oid = i.indexrelid join pg_namespace n on n.oid = t.relnamespace
      cross join unnest(i.indkey) with ordinality as k(attnum, ordinality) join pg_attribute a on a.attrelid = t.oid and a.attnum = k.attnum
      where n.nspname = ${schema} and i.indisunique group by t.relname, ci.relname`.execute(db);
    for (const key of keys.rows) {
      const owner = key.columns.findIndex((c) => c === "owner_id" || c === "user_id");
      if (owner < 0 || platformWide.includes(key.table_name)) continue;
      assert.ok(key.columns.indexOf("tenant_id") >= 0 && key.columns.indexOf("tenant_id") < owner,
        `${key.table_name}.${key.index_name} (${key.columns.join(", ")}) has tenant_id before the owner`);
    }
    // Composite foreign keys that contain an owner column carry the tenant too.
    const composite = await sql<{ table_name: string; constraint_name: string; columns: string[] }>`
      select tc.table_name, tc.constraint_name, array_agg(k.column_name::text order by k.ordinal_position) as columns
      from information_schema.table_constraints tc join information_schema.key_column_usage k
        on k.constraint_schema = tc.constraint_schema and k.constraint_name = tc.constraint_name
      where tc.table_schema = ${schema} and tc.constraint_type = 'FOREIGN KEY' group by tc.table_name, tc.constraint_name`.execute(db);
    for (const fk of composite.rows) {
      if (fk.columns.length < 2 || !fk.columns.some((c) => c === "owner_id" || c === "user_id")) continue;
      assert.ok(fk.columns.includes("tenant_id"), `${fk.table_name}.${fk.constraint_name} (${fk.columns.join(", ")}) carries tenant_id`);
    }

    // tenancy/membership: the member index, the seed twice, and admissions.
    const memberIndex = keys.rows.find((key) => key.index_name === "member_organization_user");
    assert.deepEqual(memberIndex?.columns, ["organizationId", "userId"]);
    await seed(db);
    await sql`update organization set name = 'Consumers' where id = 'default'`.execute(db);
    await seed(db);
    const orgs = await sql<{ id: string; slug: string; name: string }>`select id, slug, name from organization`.execute(db);
    assert.deepEqual(orgs.rows, [{ id: "default", slug: "default", name: "Consumers" }]);

    for (const id of ["u1", "u2"]) {
      await sql`insert into "user" (id, name, email, "emailVerified") values (${id}, ${id}, ${`${id}@example.com`}, true)`.execute(db);
    }
    const store = createTenancyStore(db);
    // Two concurrent first sessions: one membership.
    const chosen = await Promise.all([1, 2, 3].map(() => admitAndChooseTenant(store, joinDefaultTenant(store), "u1")));
    assert.deepEqual(chosen, ["default", "default", "default"]);
    assert.deepEqual(await store.tenantsOf("u1"), ["default"]);
    // A personal organization: under concurrency one attempt creates it and the other is refused
    // (a taken slug is never joined); the earliest membership stays first.
    const attempts = await Promise.allSettled([1, 2].map(() => personalTenant(store)({ id: "u2", email: "u2@example.com", name: "U2" })));
    const personal = attempts.flatMap((a) => (a.status === "fulfilled" ? [a.value] : []));
    assert.equal(personal.length, 1, "one personal organization is created, the other attempt is refused");
    assert.match(String((attempts.find((a) => a.status === "rejected") as PromiseRejectedResult).reason), /taken/);
    await store.addMember({ tenantId: personal[0]!.tenantId, userId: "u2", role: "owner" });
    await store.addMember({ tenantId: "default", userId: "u2", role: "member" });
    await store.addMember({ tenantId: personal[0]!.tenantId, userId: "u2", role: "owner" });
    assert.deepEqual(await store.tenantsOf("u2"), [personal[0]!.tenantId, "default"]);
    // The database refuses a second membership of the same user in the same organization.
    await assert.rejects(sql`insert into member (id, "organizationId", "userId", role, "createdAt") values ('m', 'default', 'u1', 'member', now())`.execute(db), { code: "23505" });

    summary = `tenancy passed: ${results?.length} migrations on an empty schema, ${columns.rows.length} tables classified, `
      + `${keys.rows.length} unique keys and ${composite.rows.length} foreign keys checked, seed twice, concurrent admissions.`;
  } finally {
    await db.schema.dropSchema(schema).cascade().execute();
  }
} finally {
  await db.destroy();
}
console.log(`Postgres: ${summary} Removed schema ${schema}.`);
