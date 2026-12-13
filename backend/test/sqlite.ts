import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { Kysely, sql } from "kysely";
import { nodeSqliteDialect } from "./node-sqlite.js";

/**
 * An in-memory SQLite database holding the D1 schema (every file of db/d1, in order), for the tests
 * of what runs on Cloudflare D1. D1 is SQLite; what it adds (no interactive transactions, statements
 * over HTTP) is not reproduced here, so code under test must not rely on a transaction.
 */
export function d1SchemaDb(options: { organizations?: string[] } = {}) {
  const database = new DatabaseSync(":memory:");
  const folder = new URL("../db/d1/", import.meta.url);
  for (const file of readdirSync(folder).filter((name) => /^\d+_.*\.sql$/.test(name)).sort()) database.exec(readFileSync(new URL(file, folder), "utf8"));
  const db = new Kysely<any>({ dialect: nodeSqliteDialect(database) });
  const ready = (async () => {
    for (const id of options.organizations ?? []) {
      await sql`insert into organization (id, name, slug, "createdAt") values (${id}, ${id}, ${id}, ${new Date().toISOString()})`.execute(db);
    }
  })();
  return { db, ready };
}
