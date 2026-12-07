/**
 * The owner of every owned row (tenancy/owner): a tenant and a user together. The same user in two
 * tenants is two owners, and nothing of one is visible to the other.
 *
 * - `tenantId` is the id of a better-auth organization (tenancy/membership).
 * - `ownerId` is the better-auth user id; it keeps the name every row type, reference and log
 *   record already uses.
 *
 * It lives outside `modules/` and imports nothing, so every module (including `settings`,
 * `retrieval` and `memory`, which may import no other module) can name the type.
 */
export type Owner = { tenantId: string; ownerId: string };

/** Whether two owners are the same pair. */
export const sameOwner = (a: Owner, b: Owner): boolean => a.tenantId === b.tenantId && a.ownerId === b.ownerId;
