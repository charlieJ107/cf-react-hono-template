import { Hono } from "hono";
import type { AppDeps } from "../app.js";
import { requireAuth, type RequestAuth } from "../http/require-auth.js";
import { validate } from "../http/validate.js";
import { patchSchema, type SettingsView } from "../modules/settings/index.js";
import type { SettingsDefinitions } from "../settings-registry.js";

/** settings/http-api `SettingsResponse`: every registered namespace, resolved for the request's owner. */
export type SettingsResponse = { settings: SettingsView<SettingsDefinitions> };

/**
 * /api/settings: the settings of the request's owner, its user in its tenant (settings/http-api).
 * `GET` reads every registered namespace and writes nothing; `PATCH` applies a body that is strict at
 * every level and names at least one member, `null` resetting a member, and answers like `GET`
 * after the change. The body schema comes from the registry with its per-namespace type stated
 * (`patchSchema`), so the web client's `api.settings.$patch` is typed member by member.
 */
export const settings = (auth: RequestAuth, module: AppDeps["settings"]) => new Hono()
  .use("*", requireAuth(auth))
  .get("/", async (c) => c.json({ settings: await module.view(c.var.owner) } satisfies SettingsResponse))
  .patch("/", validate("json", patchSchema(module.definitions, { nonEmpty: true })), async (c) =>
    c.json({ settings: await module.patch(c.var.owner, c.req.valid("json")) } satisfies SettingsResponse));
