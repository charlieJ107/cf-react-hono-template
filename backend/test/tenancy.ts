import type { Owner } from "../src/tenancy/owner.js";
import type { Memberships, TenancyStore } from "../src/tenancy/store.js";

/** The organization tenant every test owner belongs to unless a test names another. */
export const TEST_TENANT = "tenant-1";

/** The owner pair of a test user in the test tenant (or the given one). */
export const ownerOf = (ownerId: string, tenantId = TEST_TENANT): Owner => ({ tenantId, ownerId });

/**
 * Memberships for route tests that do not care about tenancy: nobody is a member of any
 * organization, so `requireAuth` resolves every session to the user's personal space.
 */
export const noMemberships: Memberships = { tenantsOf: () => Promise.resolve([]) };

/**
 * An in-memory organization store with the semantics of the Kysely one: memberships in insertion
 * order, `(organization, user)` unique.
 */
export function memoryTenancyStore(seed: { users?: { id: string; email: string; name: string }[]; organizations?: { id: string; slug: string }[] } = {}) {
  const users = new Map((seed.users ?? []).map((user) => [user.id, user]));
  const organizations = new Map((seed.organizations ?? []).map((org) => [org.slug, org.id]));
  const members: { tenantId: string; userId: string; role: string }[] = [];
  const store: TenancyStore = {
    tenantsOf: (userId) => Promise.resolve(members.filter((m) => m.userId === userId).map((m) => m.tenantId)),
    user: (userId) => Promise.resolve(users.get(userId) ?? null),
    addMember: (member) => {
      if (!members.some((m) => m.tenantId === member.tenantId && m.userId === member.userId)) members.push(member);
      return Promise.resolve();
    },
    organizationBySlug: (slug) => Promise.resolve(organizations.get(slug) ?? null),
  };
  return { store, members, organizations, users };
}
