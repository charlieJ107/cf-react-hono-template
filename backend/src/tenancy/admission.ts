import { getLogger } from "@logtape/logtape";
import type { TenancyStore } from "./store.js";

const log = getLogger(["app", "tenancy", "admission"]);

/**
 * How a signed-in user who is a member of no organization gets a tenant (tenancy/membership "A
 * user without a tenant is admitted by a replaceable strategy"). Called while a session is created
 * for such a user; returns the tenant the user joins and the role, or null to admit nobody. A
 * strategy may create the organization it returns.
 *
 * A deployment chooses one value in its auth options. The provided strategies take what they need
 * by closure (`joinDefaultTenant(store)`); only this function type is the contract.
 */
export type TenantAdmission = (user: { id: string; email: string; name: string }) =>
  Promise<{ tenantId: string; role: "owner" | "member" } | null>;

/** The slug of the organization `joinDefaultTenant` admits users to; created by a seed. */
export const DEFAULT_TENANT_SLUG = "default";

/**
 * Admits every user to the organization with slug `default` as a `member`. When that organization
 * does not exist (the seed has not run), admits nobody and logs a warning naming it: the user is
 * signed in and every API request answers 403 `NO_TENANT`.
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

/**
 * Creates an organization of the user's own, named after the user, and makes the user its
 * `owner`. The slug is `personal-` and the user id unchanged, so different users never share one.
 * It never joins an existing organization: when the slug is taken (the user's own concurrent first
 * session, or an organization someone created with that slug) it throws, and that session is not
 * created; the user's next sign-in finds the membership the other session made.
 */
export const personalTenant = (store: Pick<TenancyStore, "createOrganization">): TenantAdmission =>
  async (user) => {
    const slug = `personal-${user.id}`;
    const tenantId = await store.createOrganization({ name: user.name || user.email, slug });
    if (!tenantId) throw new Error(`The personal organization slug ${slug} is taken; user ${user.id} is not admitted to it.`);
    return { tenantId, role: "owner" };
  };

/** Admits nobody: only users someone added to an organization are members of one. */
export const noAdmission: TenantAdmission = () => Promise.resolve(null);

/**
 * The work of better-auth's `session.create.before` hook for tenancy (tenancy/membership "A new
 * session starts in one of the user's tenants"): admit a user who has no membership, then return
 * the organization the new session starts in, the earliest membership, or null.
 *
 * Runs on every new session, not only a new user's, so accounts that existed before the
 * deployment had tenants are admitted at their next sign-in. The strategy is called at most once
 * per session; two concurrent first sessions both call it, and the unique `(organization, user)`
 * index keeps one membership.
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
