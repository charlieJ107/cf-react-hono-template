import { createMiddleware } from "hono/factory";
import type { Auth, AuthSession } from "../auth/auth.js";
import { personalTenantId, type Owner } from "../tenancy/owner.js";
import type { Memberships } from "../tenancy/store.js";
import { AppError } from "./errors.js";

/**
 * Hono env for routes behind requireAuth: `c.var.session` and `c.var.owner` are always present.
 * `owner.ownerId` is `session.user.id`; `owner.tenantId` is the tenant this request acts in.
 */
export type AuthedEnv = { Variables: { session: AuthSession; owner: Owner } };

/**
 * What requireAuth needs: better-auth's API, the membership read (injected as `AppDeps.memberships`)
 * and whether users have personal spaces (`deployment.personalSpaces`).
 */
export type RequestAuth = Pick<Auth, "api"> & { memberships: Memberships; personalSpaces: boolean };

/**
 * Choose the tenant of a request (tenancy/owner "A request resolves to one owner"): the session's
 * active organization when the user is still a member of it; otherwise the user's personal space;
 * with personal spaces off, the user's only membership, otherwise none. The active organization alone
 * is not trusted: the plugin clears it only on the session that removed a member, and the cookie
 * cache serves a session for five minutes.
 */
export function chooseTenant(
  userId: string,
  activeOrganizationId: string | null | undefined,
  tenants: readonly string[],
  personalSpaces: boolean,
): string | null {
  if (activeOrganizationId && tenants.includes(activeOrganizationId)) return activeOrganizationId;
  if (personalSpaces) return personalTenantId(userId);
  return tenants.length === 1 ? tenants[0]! : null;
}

/**
 * Resolve the better-auth session (cookie, bearer token or API key) and the owner it acts for, or
 * reject the request: 401 UNAUTHORIZED without a session, 403 NO_TENANT when no tenant can be chosen
 * (`chooseTenant`; only with personal spaces off). With session.cookieCache on, the session usually
 * costs no database read. The memberships are read (one indexed query) whenever the session names an
 * active organization, so a removed member loses it at the next request; a request in the personal
 * space reads none.
 */
export const requireAuth = (auth: RequestAuth) =>
  createMiddleware<AuthedEnv>(async (c, next) => {
    const session = await auth.api.getSession({ headers: c.req.raw.headers });
    if (!session) throw new AppError(401, "UNAUTHORIZED", "Sign in required");
    const userId = session.user.id;
    const active = (session.session as { activeOrganizationId?: string | null } | undefined)?.activeOrganizationId;
    const tenants = active || !auth.personalSpaces ? await auth.memberships.tenantsOf(userId) : [];
    const tenantId = chooseTenant(userId, active, tenants, auth.personalSpaces);
    if (!tenantId) throw new AppError(403, "NO_TENANT", "No organization to act in");
    c.set("session", session);
    c.set("owner", { tenantId, ownerId: userId });
    await next();
  });
