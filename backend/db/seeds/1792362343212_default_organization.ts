import { sql, type Kysely } from 'kysely'

// The deployment's default organization (tenancy/membership "The default organization comes from a
// seed"): id and slug `default`, needed only by a deployment whose admission strategy is
// `joinDefaultTenant`, which makes every new user a member of it (not the shipped choice; see
// src/auth/deployment.ts). A seed, not a migration: it is data a deployment may rename, and the template must
// not force an organization into every database. Running it again changes nothing, also after an
// administrator renamed the organization.
//
// Its name sorts before every other seed, so `npm run db:seed` runs it first; in production it runs
// alone, before the first sign-in:
//   npm exec -w backend -- kysely seed:run --specific 1792362343212_default_organization

// `any` is what kysely-ctl passes.
export async function seed(db: Kysely<any>): Promise<void> {
	const { rows } = await sql<{ id: string }>`
		insert into organization (id, name, slug, "createdAt")
		values ('default', 'Default', 'default', now())
		on conflict (id) do nothing
		returning id`.execute(db)
	console.log(rows.length ? 'Created the default organization.' : 'The default organization exists; the seed changes nothing.')
}
