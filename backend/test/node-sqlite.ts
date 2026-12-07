import { DatabaseSync } from "node:sqlite";
import { CompiledQuery, SqliteAdapter, SqliteIntrospector, SqliteQueryCompiler, type DatabaseConnection, type Dialect, type QueryResult } from "kysely";

/**
 * A Kysely dialect over Node's built-in SQLite (`node:sqlite`), for tests and for the better-auth CLI
 * config of the D1 schema (auth.d1.ts). It stands in for Cloudflare D1, which is SQLite, without a
 * native dependency. One connection; statements run synchronously. Transactions work here, but code
 * meant for D1 must not use them (infra/d1/dialect.ts refuses them).
 */
export function nodeSqliteDialect(database: DatabaseSync): Dialect {
  const connection: DatabaseConnection = {
    executeQuery<R>(query: CompiledQuery): Promise<QueryResult<R>> {
      const statement = database.prepare(query.sql);
      const parameters = query.parameters as (string | number | bigint | null | Uint8Array)[];
      if (statement.columns().length > 0) return Promise.resolve({ rows: statement.all(...parameters) as R[] });
      const { changes, lastInsertRowid } = statement.run(...parameters);
      return Promise.resolve({ rows: [], numAffectedRows: BigInt(changes), insertId: BigInt(lastInsertRowid) });
    },
    // eslint-disable-next-line require-yield -- nothing here streams.
    async *streamQuery() {
      throw new Error("Streaming is not supported by the node:sqlite test dialect.");
    },
  };
  const run = (statement: string) => connection.executeQuery(CompiledQuery.raw(statement)).then(() => undefined);
  return {
    createAdapter: () => new SqliteAdapter(),
    createDriver: () => ({
      init: () => Promise.resolve(),
      acquireConnection: () => Promise.resolve(connection),
      beginTransaction: () => run("begin"),
      commitTransaction: () => run("commit"),
      rollbackTransaction: () => run("rollback"),
      releaseConnection: () => Promise.resolve(),
      destroy: () => Promise.resolve(database.close()),
    }),
    createIntrospector: (db) => new SqliteIntrospector(db),
    createQueryCompiler: () => new SqliteQueryCompiler(),
  };
}
