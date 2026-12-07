import { Kysely, PostgresDialect } from "kysely";
import pg from "pg";

export function createPostgresDb<DB>(connectionString: string): Kysely<DB> {
  // keepAlive lets a half-open connection fail instead of hanging lease renewals indefinitely.
  return new Kysely<DB>({ dialect: new PostgresDialect({ pool: new pg.Pool({ connectionString, keepAlive: true }) }) });
}
