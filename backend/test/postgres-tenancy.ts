import { sql, type Kysely } from "kysely";

/**
 * The tables an on-demand Postgres script needs before its module's migration: minimal `user` and
 * `organization` tables (the owned tables reference both) and their rows. Scripts run their module's
 * migrations in a UUID schema of their own, not the auth baseline.
 */
export async function createOwnerTables(db: Kysely<any>, rows: { users: string[]; tenants: string[] }): Promise<void> {
  await sql`create table "user" (id text primary key)`.execute(db);
  await sql`create table organization (id text primary key)`.execute(db);
  for (const id of rows.users) await sql`insert into "user" (id) values (${id})`.execute(db);
  for (const id of rows.tenants) await sql`insert into organization (id) values (${id})`.execute(db);
}
