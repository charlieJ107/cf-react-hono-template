import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import type { Kysely } from "kysely";
import { createApp } from "../../app.js";
import { createAuth } from "../../auth/auth.js";
import { createTenancyStore } from "../../tenancy/store.js";
import { parseEnv } from "../../config/env.js";
import { createPostgresDb } from "../../infra/postgres/db.js";
import { closeLogging, configureLogging } from "./logging.js";
import { getLogger } from "@logtape/logtape";
import { serializeError } from "../../http/log-error.js";
import { createSecrets, secretsOf } from "../../secrets/index.js";
import { SECRET_SALT } from "../../secrets/deployment.js";
import { startNodeServer } from "./server.js";
import { createSettings } from "../../modules/settings/index.js";
import { createPostgresSettings, type SettingsTables } from "../../infra/postgres/settings.js";
import { settingsDefinitions } from "../../settings-registry.js";

const env = parseEnv(process.env);
await configureLogging(env);
const log = getLogger(["app", "server"]);
if (!env.DATABASE_URL) throw new Error("Invalid environment variables:\nDATABASE_URL is required by the Node runtime.");
const db = createPostgresDb<unknown>(env.DATABASE_URL);
const auth = createAuth(db, "postgres", env);

// The cipher of stored secrets (secrets/cipher): each consumer obtains its cipher together with the
// re-encryption of its own rows.
const secrets = createSecrets({ secrets: secretsOf(env), salt: SECRET_SALT });

// The users' settings of every registered namespace; overrides in Postgres, defaults in code.
const settings = createSettings({ repository: createPostgresSettings(db as unknown as Kysely<SettingsTables>), definitions: settingsDefinitions });
// One member per line: removing a feature deletes its lines.
const app = new Hono().route("/", createApp({
  auth,
  // The membership read of requireAuth: better-auth's member table, through the same pool.
  memberships: createTenancyStore(db as unknown as Kysely<any>, "postgres"),
  secrets,
  settings,
}));

// Production: serve the built SPA from the same origin, falling back to index.html for client routes.
if (env.STATIC_ROOT) {
  app.use("*", serveStatic({ root: env.STATIC_ROOT }));
  app.get("*", serveStatic({ root: env.STATIC_ROOT, path: "index.html" }));
}

const server = startNodeServer({
  fetch: app.fetch,
  port: env.PORT,
  onListening: (info) => {
    log.info("Server is running on http://localhost:{port}", { port: info.port });
  },
});

let stopping = false;
for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.on(signal, () => {
    if (stopping) return;
    stopping = true;
    const httpClosed = server.close();
    void Promise.all([httpClosed]).then(async () => {
      await db.destroy();
    })
      .catch(error => {
        log.fatal("Shutdown failed.", { error: serializeError(error) });
        process.exitCode = 1;
      })
      .finally(closeLogging);
  });
}
