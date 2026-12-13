# Design

## Context

Before this change `tenantId` was always an `organization.id`: owned tables had a foreign key
to `organization`, `requireAuth` refused a request without a membership (403 `NO_TENANT`), and
the session hook admitted every new user into an organization (the shared default one as
shipped). docs/tenancy/design.md describes the result; this file records what changes in it.

## Goals / Non-Goals

**Goals:**
- A consumer never needs an organization; organizations remain available as teams.
- Keep the database-level isolation: non-null `tenant_id` in every owned key.
- Keep the switch back to the old behaviour a value in `auth/deployment.ts`.

**Non-Goals:**
- Frontend pages for organizations; moving data between tenants; invitation e-mail.

## Decisions

- **Personal tenant id `personal:<user id>`.** A prefix, not the bare user id, so that a tenant
  id says what it is without a lookup and cannot collide with an organization id. better-auth
  generates alphanumeric ids and the seed uses `default`; neither contains `:`. Considered: a
  `tenant` table that both kinds are registered in (keeps a foreign key, but adds a second store
  of tenants that has to follow organization creation, with no transaction on D1); a nullable
  `tenant_id` (NULLs are distinct in unique keys and skip composite foreign keys on both
  databases, which breaks the isolation the keys give); a hidden personal organization (what the
  user rejected: it brings slugs, memberships, leave and removal back).
- **CHECK instead of the organization foreign key.** `substr(tenant_id, 1, 9) <> 'personal:' or
  tenant_id = 'personal:' || <owner>` works the same on Postgres and SQLite (`substr` and `||`
  exist on both; `left` does not exist on SQLite, and SQLite's `LIKE` is case-insensitive). The
  database still refuses cross-tenant references through the composite keys; what it no longer
  checks is that an organization tenant id names an existing organization, which only
  `requireAuth` produces, from a membership it has just read.
- **Resolution order.** Active organization if still a member, else personal space. With
  personal spaces on, a request with no active organization reads no membership at all.
- **Sessions start in the personal space** (`activeOrganizationId: null`) when personal spaces are
  on, even after admission joined an organization: one predictable starting point; the client
  switches with set-active. With them off, the earliest membership, as before.
- **`personalTenant` is removed, not fixed.** Its purpose is covered by personal spaces, and its
  failure (a slug decides ownership) is gone with it. `TenancyStore.createOrganization` had no
  other caller. `MemberListing` had no caller at all.
- **Nothing switched off.** In organizations people create or are invited to, the member and
  invitation listings are the point of the organization, and leaving one returns the user to
  the personal space. The `disabledPaths` value stays in `deployment.ts` for a deployment that
  goes back to one shared organization.
- **Migrations revised in place.** Neither settings migration nor its D1 counterpart has been
  published (the template is unreleased), which AGENTS.md allows; development databases are reset.

## Risks / Trade-offs

- A bug that writes an organization tenant id that does not exist is no longer rejected by the
  database. Mitigated by the single producer (`requireAuth`) and its tests.
- A deployment that overrides better-auth's id generation with ids containing `:` and starting
  with `personal` would collide; documented beside the constant.

## Pitfalls

- OpenSpec refuses a MODIFIED requirement that drops a scenario: old scenario names are kept with
  new content.
- `disabledPaths` declared `as const` with an empty array has type `readonly []`; give the field
  an explicit `readonly string[]` type so a deployment can add paths.
- better-auth's create-organization sets the new organization active unless
  `keepCurrentActiveOrganization` is passed; set-active with `organizationId: null` clears it.
