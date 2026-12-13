# Proposal

## Why

The tenancy module equates a tenant with a better-auth organization, so a consumer who never
asked for an organization must still be put into one: the shipped strategy puts every user into
one shared default organization, and the alternative, a personal organization found by its slug
`personal-<user id>`, can lock a user out (two first sign-ins at once, a slug another user
created, or a user who left their own organization; each makes admission throw on every later
sign-in). The real requirement is narrower: every owned row needs a non-null tenant key so the
database can refuse cross-tenant references. A personal space that is a tenant but not an
organization meets it without organizations, slugs or memberships, the way an account and an
organization are both namespaces on GitHub.

Advances docs/goal.md (the base every application needs: sign-in, tenants, settings, secrets,
logging) by making the template fit consumer applications by default while still supporting
organizations. Task tier: Module (coding.md §6); `docs/tenancy/` is rewritten alongside.

## What Changes

- A tenant is either a user's **personal space** (tenant id `personal:<user id>`, no row of its
  own, never shared) or a better-auth organization.
- `requireAuth` resolves a request to the session's active organization while the user is still
  a member of it, otherwise to the user's personal space. `NO_TENANT` remains only for a
  deployment that switches personal spaces off.
- A new session starts in the personal space (no active organization) when personal spaces are
  on; with them off, in the earliest membership as before.
- Owned tables keep `tenant_id text not null` but drop the foreign key to `organization`; a CHECK
  constraint lets a personal tenant id appear only on rows of that same user. Both migration sets
  (Postgres, D1) change; neither is published, so they are revised in place.
- As shipped (`auth/deployment.ts`): personal spaces on, users may create organizations (they
  become the owner), admission strategy `noAdmission`, no endpoint switched off.
- **BREAKING (template API):** the `personalTenant` strategy, `TenancyStore.createOrganization`
  and the unused `MemberListing` port are removed. `joinDefaultTenant` and the default
  organization seed stay, as the choice of a deployment that wants one shared organization.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `tenancy/owner`: the owner's tenant may be a personal space; request resolution falls back to
  it; owned tables carry a CHECK instead of the organization foreign key.
- `settings/store`: the table shapes drop the foreign key to `organization` and gain the
  personal-tenant CHECK.
- `tenancy/membership`: organizations are the tenants users create; the deployment's shipped
  choices change; `personalTenant` is removed; the default organization is optional; the member
  and invitation endpoints are no longer switched off.

## Impact

- Backend: `tenancy/owner.ts`, `tenancy/store.ts`, `tenancy/admission.ts`, `auth/deployment.ts`,
  `auth/options.ts`, `http/require-auth.ts`, `app.ts`, both settings migrations, and the tests and
  test helpers that cover them (`options.test.ts`, `require-auth.test.ts`, `store.sqlite.test.ts`,
  `infra/sqlite/settings.test.ts`, `test/tenancy.ts`, `test/app-deps.ts`, the on-demand
  `tenancy-postgres.ts` and `settings-postgres.ts`).
- A development database that already ran the old settings migration is reset (drop the local D1
  state or the dev Postgres schema) before running the revised one.
- Frontend: none. There is still no page for organizations.
- Docs: `docs/tenancy/` (both languages), AGENTS.md, README, runbook and every other place that
  states the old shipped choices.

## Definition of done

- The delta specs hold, verified by unit tests on the in-memory, SQLite (D1 schema) and
  better-auth memory-adapter paths; the Postgres acceptance scripts are updated to the new rules.
- `npm run lint`, `npm run check`, `npm run build:node`, `npm test` and
  `npx openspec validate --all --strict --no-interactive` pass.
- Durable docs describe the new model in English and Chinese.

## Out of scope

- Organization pages in the frontend (switcher, creation, members, invitations).
- Moving data between a personal space and an organization.
- Invitation e-mail delivery (`sendInvitationEmail`); a project wires it when it needs invitations.
- Tenant-level settings scopes.
