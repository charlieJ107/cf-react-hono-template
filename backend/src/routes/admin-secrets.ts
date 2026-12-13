import { Hono } from "hono";
import type { Auth } from "../auth/auth.js";
import { requireAdmin } from "../http/require-admin.js";
import type { Secrets } from "../secrets/index.js";

/**
 * `/api/admin/secrets/*` (secrets/cipher). `POST /reencrypt` rewrites every consumer's stale rows
 * under the newest better-auth secret; it takes no body. A consumer's rejection reaches `onError`
 * (500 INTERNAL_ERROR, the cause in the log only).
 */
export const adminSecrets = (auth: Pick<Auth, "api">, secrets: Pick<Secrets, "reencrypt">) =>
  new Hono()
    .use(requireAdmin(auth))
    .post("/reencrypt", async (c) => {
      const consumers = await secrets.reencrypt();
      return c.json({ reencrypted: consumers.reduce((sum, consumer) => sum + consumer.reencrypted, 0), consumers });
    });
