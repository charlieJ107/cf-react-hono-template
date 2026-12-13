import { sql, type Kysely } from "kysely";

/**
 * Reads a user's memberships (tenancy/owner "A request resolves to one owner"). `requireAuth`
 * calls it for a request whose session has an active organization, so a member removed from an
 * organization loses access at the next request even while the session cookie is cached.
 */
export interface Memberships {
  /** The ids of the organizations the user is a member of, earliest membership first. */
  tenantsOf: (userId: string) => Promise<string[]>;
}

/** What admission and the session hook read and write in better-auth's organization tables. */
export interface TenancyStore extends Memberships {
  /** The user admission is decided for; null when the row does not exist. */
  user: (userId: string) => Promise<{ id: string; email: string; name: string } | null>;
  /** Adds a membership; adding one that exists changes nothing (unique `(organization, user)`). */
  addMember: (member: { tenantId: string; userId: string; role: string }) => Promise<void>;
  /** The id of the organization with this slug, or null. */
  organizationBySlug: (slug: string) => Promise<string | null>;
}

/**
 * The organization tables through Kysely, on Postgres and on SQLite (Cloudflare D1): every write is
 * one idempotent statement, so neither needs a transaction. Built from the same `db` better-auth is
 * given, so the auth options (shared with the CLI) and the runtime use one implementation.
 * better-auth's columns are camelCase and quoted.
 */
export function createTenancyStore(db: Kysely<any>, dbType: "postgres" | "sqlite" = "postgres"): TenancyStore {
  // better-auth keeps dates as ISO text on SQLite (D1 binds no Date), as timestamps on Postgres.
  const now = () => dbType === "sqlite" ? sql`${new Date().toISOString()}` : sql`now()`;
  return {
    async organizationBySlug(slug) {
      const { rows } = await sql<{ id: string }>`select id from organization where slug = ${slug}`.execute(db);
      return rows[0]?.id ?? null;
    },
    async tenantsOf(userId) {
      const { rows } = await sql<{ organizationId: string }>`
        select "organizationId" from member where "userId" = ${userId} order by "createdAt", id`.execute(db);
      return rows.map((row) => row.organizationId);
    },
    async user(userId) {
      const { rows } = await sql<{ id: string; email: string; name: string }>`
        select id, email, name from "user" where id = ${userId}`.execute(db);
      return rows[0] ?? null;
    },
    async addMember({ tenantId, userId, role }) {
      // The unique index member_organization_user makes two concurrent admissions one membership.
      await sql`
        insert into member (id, "organizationId", "userId", role, "createdAt")
        values (${crypto.randomUUID()}, ${tenantId}, ${userId}, ${role}, ${now()})
        on conflict ("organizationId", "userId") do nothing`.execute(db);
    },
  };
}
