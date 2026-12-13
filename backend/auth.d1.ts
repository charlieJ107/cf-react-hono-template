// better-auth CLI entry for the D1 (SQLite) schema only: `npm run auth:generate:d1 -w backend` writes
// the SQL better-auth wants for SQLite, from the same options as every runtime (auth/options.ts).
// It uses a throw-away local SQLite file, because the Worker's D1 binding does not exist outside a
// request. Never imported by the app.
import { DatabaseSync } from "node:sqlite";
import { Kysely } from "kysely";
import { createAuth } from "./src/auth/auth.js";
import { parseEnv } from "./src/config/env.js";
import { nodeSqliteDialect } from "./test/node-sqlite.js";

const env = parseEnv({ BETTER_AUTH_URL: "http://localhost:5173", BETTER_AUTH_SECRET: "cli-placeholder-for-schema-generation-only" });
const db = new Kysely<any>({ dialect: nodeSqliteDialect(new DatabaseSync(process.env.AUTH_D1_SCHEMA_DB ?? ".auth-schema.sqlite")) });

export const auth = createAuth(db, "sqlite", env);
