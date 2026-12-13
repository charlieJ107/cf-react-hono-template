/**
 * The owner of every owned row (tenancy/owner): a tenant and a user together. The same user in two
 * tenants is two owners, and nothing of one is visible to the other.
 *
 * - `tenantId` is either the id of a better-auth organization (tenancy/membership) or the user's
 *   personal space, `personalTenantId(ownerId)`.
 * - `ownerId` is the better-auth user id; it keeps the name every row type, reference and log
 *   record already uses.
 *
 * It lives outside `modules/` and imports nothing, so every module (including `settings`, which may
 * import no other module) can name the type.
 */
export type Owner = { tenantId: string; ownerId: string };

/**
 * The tenant id prefix of a personal space (tenancy/owner "Every user has a personal space"). No
 * organization id starts with it: better-auth generates alphanumeric ids and the default
 * organization's id is `default`. A deployment that replaces better-auth's id generation keeps `:`
 * out of its ids.
 */
export const PERSONAL_TENANT_PREFIX = "personal:";

/** The tenant id of a user's personal space: a tenant with no row, slug or membership of its own. */
export const personalTenantId = (userId: string): string => `${PERSONAL_TENANT_PREFIX}${userId}`;

/** Whether a tenant id names a personal space rather than an organization. */
export const isPersonalTenant = (tenantId: string): boolean => tenantId.startsWith(PERSONAL_TENANT_PREFIX);

/** Whether two owners are the same pair. */
export const sameOwner = (a: Owner, b: Owner): boolean => a.tenantId === b.tenantId && a.ownerId === b.ownerId;
