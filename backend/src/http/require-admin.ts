import { createMiddleware } from "hono/factory";
import type { Auth } from "../auth/auth.js";
import { AppError } from "./errors.js";
import type { AuthSession } from "../auth/auth.js";

/** Whether a better-auth admin-plugin role value (comma-separated) includes `admin`. */
export function isAdminRole(role: unknown): boolean {
  return typeof role === "string" && role.split(",").map((item) => item.trim()).includes("admin");
}

/**
 * Resolve the session and require the better-auth `admin` role (models/admin-api): 401
 * UNAUTHORIZED without a session, 403 FORBIDDEN without the role. Placed before any validator,
 * so authorization precedes request validation.
 *
 * It resolves no owner (tenancy/owner "Administrator routes need no tenant"): the routes behind it act
 * on platform-wide data, so a platform administrator who is a member of no organization can use them,
 * and a tenant's `owner` or `admin` role is not the platform `admin` role.
 */
/** Hono env for routes behind requireAdmin: `c.var.session` only, no owner. */
export type AdminEnv = { Variables: { session: AuthSession } };

export const requireAdmin = (auth: Pick<Auth, "api">) =>
  createMiddleware<AdminEnv>(async (c, next) => {
    const session = await auth.api.getSession({ headers: c.req.raw.headers });
    if (!session) throw new AppError(401, "UNAUTHORIZED", "Sign in required");
    if (!isAdminRole((session.user as { role?: unknown }).role)) throw new AppError(403, "FORBIDDEN", "Administrator access required");
    c.set("session", session);
    await next();
  });
