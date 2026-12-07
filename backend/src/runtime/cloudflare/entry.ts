import { Hono } from "hono";
import { Kysely } from "kysely";
import { createApp } from "../../app.js";
import { createAuth } from "../../auth/auth.js";
import { parseEnv } from "../../config/env.js";
import { D1Dialect } from "../../infra/d1/dialect.js";
import { createSqliteSettings } from "../../infra/sqlite/settings.js";
import { createSettings } from "../../modules/settings/index.js";
import { SECRET_SALT } from "../../secrets/deployment.js";
import { createSecrets, secretsOf } from "../../secrets/index.js";
import { settingsDefinitions } from "../../settings-registry.js";
import { createTenancyStore } from "../../tenancy/store.js";
import { configureLogging } from "./logging.js";

/**
 * The Cloudflare Workers runtime: the same platform-neutral app as on Node (app.ts), over the D1
 * binding `DB`. Configuration comes from the Worker's variables and secrets (wrangler.jsonc `vars`,
 * `wrangler secret put`, `.dev.vars` in development), validated by the same `parseEnv`.
 *
 * The app is assembled once per isolate, on the first request: bindings exist only inside a request.
 * Static assets are served by the platform (wrangler.jsonc `assets`); only `/api/*` reaches the Worker
 * first, and anything else that arrives here is handed to the assets binding.
 */
function assemble(bindings: Env) {
  const env = parseEnv(bindings as unknown as Record<string, unknown>);
  const db = new Kysely<any>({ dialect: new D1Dialect({ database: bindings.DB }) });
  const auth = createAuth(db, "sqlite", env);
  // The cipher of stored secrets (secrets/cipher): each consumer obtains its cipher together with the
  // re-encryption of its own rows.
  const secrets = createSecrets({ secrets: secretsOf(env), salt: SECRET_SALT });
  // The users' settings of every registered namespace; overrides in D1, defaults in code.
  const settings = createSettings({ repository: createSqliteSettings(db), definitions: settingsDefinitions });
  // One member per line: removing a feature deletes its lines.
  const app = new Hono<{ Bindings: Env }>().route("/", createApp({
    auth,
    memberships: createTenancyStore(db, "sqlite"),
    secrets,
    settings,
  }));
  app.all("*", (c) => c.env.ASSETS.fetch(c.req.raw));
  return { env, app };
}

let assembled: (ReturnType<typeof assemble> & { bindings: Env }) | undefined;

export default {
  async fetch(request, bindings, context) {
    if (assembled?.bindings !== bindings) assembled = { ...assemble(bindings), bindings };
    await configureLogging(assembled.env);
    return assembled.app.fetch(request, bindings, context);
  },
} satisfies ExportedHandler<Env>;
