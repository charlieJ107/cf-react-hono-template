import { Hono } from "hono";
import type { Auth } from "./auth/auth.js";
import { handleError, handleNotFound } from "./http/errors.js";
import { assignRequestId, logContext } from "./http/log-context.js";
import { requestLog } from "./http/request-log.js";
import { health } from "./routes/health.js";
import { me } from "./routes/me.js";
import { adminSecrets } from "./routes/admin-secrets.js";
import type { Secrets } from "./secrets/index.js";
import { settings } from "./routes/settings.js";
import type { Settings } from "./modules/settings/index.js";
import type { SettingsDefinitions } from "./settings-registry.js";
import { deployment } from "./auth/deployment.js";
import type { Memberships } from "./tenancy/store.js";

/**
 * Dependencies assembled by runtime/<platform>/ and injected into the platform-neutral app. A feature's
 * member is a line of its own, so removing the feature deletes it.
 */
export interface AppDeps {
  /** better-auth. `$context` (trusted origins, adapters) is passed through for a route that needs it; none does yet. */
  auth: Pick<Auth, "handler" | "api" | "$context">;
  /**
   * The users' memberships in organizations (tenancy; `createTenancyStore` over the auth database of
   * each runtime). `requireAuth` reads them to check a session's active organization.
   */
  memberships: Memberships;
  /**
   * The cipher of stored secrets (secrets/cipher): `POST /api/admin/secrets/reencrypt` re-encrypts
   * every consumer's stale rows. Route tests that need no consumer pass one that rewrites nothing.
   */
  secrets: Pick<Secrets, "reencrypt">;
  /**
   * The users' settings of every registered namespace (modules/settings over infra/postgres/settings.ts
   * on Node): `/api/settings`.
   */
  settings: Settings<SettingsDefinitions>;
}

/**
 * Platform-neutral API app. Runtimes (runtime/<platform>/) assemble dependencies and
 * mount it; nothing reachable from here may import infra/ or runtime/.
 * Every non-2xx response is an ErrorBody (see http/errors.ts).
 *
 * The request id and its logging context come first, before `requestLog` and before `onError`
 * writes its record, so both records of a failed request carry the same `requestId`
 * (http/log-context.ts).
 */
export const createApp = (deps: AppDeps) => {
  // What requireAuth needs: the session from better-auth, the tenant from the memberships and the
  // deployment's personal-space choice.
  const auth = { api: deps.auth.api, $context: deps.auth.$context, memberships: deps.memberships, personalSpaces: deployment.personalSpaces };
  return new Hono()
    .basePath("/api")
    .use(assignRequestId)
    .use(logContext)
    .use(requestLog)
    .onError(handleError)
    .on(["GET", "POST"], "/auth/*", (c) => deps.auth.handler(c.req.raw))
    .route("/health", health)
    .route("/me", me(auth))
    .route("/admin/secrets", adminSecrets(deps.auth, deps.secrets))
    .route("/settings", settings(auth, deps.settings))
    .all("*", handleNotFound);
};

/** Hono RPC type for the frontend: `hc<AppType>()` from "hono/client". */
export type AppType = ReturnType<typeof createApp>;

export type { ErrorBody } from "./http/errors.js";
export type { SettingsResponse } from "./routes/settings.js";
