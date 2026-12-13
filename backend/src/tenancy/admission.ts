import { getLogger } from "@logtape/logtape";
import type { TenancyStore } from "./store.js";

const log = getLogger(["app", "tenancy", "admission"]);

/**
 * Which organization a signed-in user who is a member of none joins (tenancy/membership "A user
 * without a membership is admitted by a replaceable strategy"). Called while a session is created
 * for such a user; returns the organization the user joins and the role, or null to admit nobody,
 * in which case the user acts in their personal space (or, with personal spaces off, gets 403
 * `NO_TENANT`). A strategy only joins an organization that exists; it never creates one.
 *
 * A deployment chooses one value in auth/deployment.ts. The provided strategies take what they need
 * by closure (`joinDefaultTenant(store)`); only this function type is the contract.
 */
export type TenantAdmission = (user: { id: string; email: string; name: string }) =>
  Promise<{ tenantId: string; role: "owner" | "member" } | null>;

/** The slug of the organization `joinDefaultTenant` admits users to; created by a seed. */
export const DEFAULT_TENANT_SLUG = "default";

/**
 * Admits every user to the organization with slug `default` as a `member`, for a deployment whose
 * users share one organization. When that organization does not exist (the seed has not run),
 * admits nobody and logs a warning naming it.
 */
export const joinDefaultTenant = (store: Pick<TenancyStore, "organizationBySlug">): TenantAdmission =>
  async (user) => {
    const tenantId = await store.organizationBySlug(DEFAULT_TENANT_SLUG);
    if (!tenantId) {
      log.warn("The default organization (slug {slug}) does not exist; user {userId} is admitted to no tenant. Run its seed.", {
        slug: DEFAULT_TENANT_SLUG,
        userId: user.id,
      });
      return null;
    }
    return { tenantId, role: "member" };
  };

/** Admits nobody: only users someone added to an organization are members of one. As shipped. */
export const noAdmission: TenantAdmission = () => Promise.resolve(null);

/**
 * The tenancy work of better-auth's `session.create.before` hook (tenancy/membership): admit a user
 * who has no membership, then return the user's earliest membership, or null. The hook decides
 * whether the session starts there ("A new session starts in one of the user's tenants").
 *
 * Runs on every new session, not only a new user's, so accounts that existed before the
 * deployment chose its strategy are admitted at their next sign-in. The strategy is called at most
 * once per session; two concurrent first sessions both call it, and the unique
 * `(organization, user)` index keeps one membership.
 */
export async function admitAndChooseTenant(store: TenancyStore, admission: TenantAdmission, userId: string): Promise<string | null> {
  const tenants = await store.tenantsOf(userId);
  if (tenants.length > 0) return tenants[0]!;
  const user = await store.user(userId);
  if (!user) return null;
  const admitted = await admission(user);
  if (!admitted) return null;
  await store.addMember({ tenantId: admitted.tenantId, userId, role: admitted.role });
  return (await store.tenantsOf(userId))[0] ?? null;
}
