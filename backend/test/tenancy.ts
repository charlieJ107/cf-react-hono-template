import type { Owner } from "../src/tenancy/owner.js";
import type { MemberEntry, MemberListing, Memberships, TenancyStore } from "../src/tenancy/store.js";

/** The tenant every test owner belongs to unless a test names another. */
export const TEST_TENANT = "tenant-1";

/** The owner pair of a test user in the test tenant (or the given one). */
export const ownerOf = (ownerId: string, tenantId = TEST_TENANT): Owner => ({ tenantId, ownerId });

/**
 * Memberships for route tests that do not care about tenancy: every user is a member of exactly
 * `TEST_TENANT`, so `requireAuth` resolves every session to `ownerOf(user.id)`. Lists no member.
 */
export const oneTenant: Memberships & MemberListing = { tenantsOf: () => Promise.resolve([TEST_TENANT]), members: () => Promise.resolve([]) };

/**
 * Memberships from a fixed list (tests of several tenants): `requireAuth` finds a user's tenants in
 * list order, and `members` lists them by tenant id, then user id, like the Kysely store.
 */
export function fixedMembers(entries: Array<Pick<MemberEntry, "tenantId" | "userId"> & Partial<MemberEntry>>): Memberships & MemberListing {
  const full: MemberEntry[] = entries.map((e) => ({ tenantName: e.tenantId, name: e.userId, email: `${e.userId}@example.com`, ...e }));
  return {
    tenantsOf: (userId) => Promise.resolve(full.filter((e) => e.userId === userId).map((e) => e.tenantId)),
    members: () => Promise.resolve([...full].sort((x, y) => x.tenantId.localeCompare(y.tenantId) || x.userId.localeCompare(y.userId))),
  };
}

/**
 * An in-memory organization store with the semantics of the Kysely one: memberships in insertion
 * order, `(organization, user)` unique, organization slugs unique.
 */
export function memoryTenancyStore(seed: { users?: { id: string; email: string; name: string }[]; organizations?: { id: string; slug: string }[] } = {}) {
  const users = new Map((seed.users ?? []).map((user) => [user.id, user]));
  const organizations = new Map((seed.organizations ?? []).map((org) => [org.slug, org.id]));
  const members: { tenantId: string; userId: string; role: string }[] = [];
  let created = 0;
  const store: TenancyStore = {
    members: () => Promise.resolve(members.map((m) => ({ tenantId: m.tenantId, tenantName: m.tenantId, userId: m.userId,
      name: users.get(m.userId)?.name ?? m.userId, email: users.get(m.userId)?.email ?? "" })).sort((x, y) =>
      x.tenantId.localeCompare(y.tenantId) || x.userId.localeCompare(y.userId))),
    tenantsOf: (userId) => Promise.resolve(members.filter((m) => m.userId === userId).map((m) => m.tenantId)),
    user: (userId) => Promise.resolve(users.get(userId) ?? null),
    addMember: (member) => {
      if (!members.some((m) => m.tenantId === member.tenantId && m.userId === member.userId)) members.push(member);
      return Promise.resolve();
    },
    organizationBySlug: (slug) => Promise.resolve(organizations.get(slug) ?? null),
    createOrganization: ({ slug }) => {
      if (organizations.has(slug)) return Promise.resolve(null);
      organizations.set(slug, `org-${++created}`);
      return Promise.resolve(organizations.get(slug)!);
    },
  };
  return { store, members, organizations, users };
}
