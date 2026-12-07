# Requirements — `tenancy` module

> Durable module intent; inherits the root [requirements](../requirements.md) and
> [design](../design.md) §5 and §11.
> Binding contracts: `openspec/specs/tenancy/owner` and `tenancy/membership`.

## Scope

The tenancy module says who owns data. An owner is a tenant together with a user; a tenant is an
organization of the authentication library. The module resolves every signed-in request to one
owner, decides which tenant a signed-in user without one joins, and states the isolation every
module that stores owned data must give.

It is a core-layer folder (`backend/src/tenancy/`) beside `auth/`, not a capability module: every
module that stores owned data imports its `Owner` type, and it imports no module.

## What it must do

- **Partition owned data by tenant and user.** The same user in two tenants is two owners. What a
  user creates while acting in one tenant is absent in another: not listed, not returned, not
  changed, not accepted as a reference.
- **Let the database refuse a cross-tenant reference by itself.** Every owned table carries the
  tenant in its keys, so a row that names another owner's row is rejected even if a query forgot
  its filter.
- **Resolve each request to one owner.** The session's active organization when the user is still
  a member of it, otherwise the user's only membership, otherwise the request is refused. A
  removed member loses access with the next request, not when the session cookie expires.
- **Admit a user without a tenant by a replaceable strategy.** A deployment chooses one value:
  join the default organization, create a personal organization, or admit nobody. A deployment can
  write its own.
- **Keep the deployment's choices in one place.** Whether users may create organizations and which
  admission strategy runs are values in one small file, apart from the generic auth options.
- **Keep work outside a request on the owner that started it.** Work that continues after the
  request that caused it (a background job, a scheduled task) takes the owner from its row,
  never from a session.
- **Give the same isolation on both databases.** Postgres and Cloudflare D1 carry the same
  tenant columns and keys, and the membership store is one implementation for both.

## Out of scope

- Pages for tenants: an organization switcher, member administration, invitations.
- Tenant-level configuration: settings scopes above the user.
- Seats, plans, budgets and payment.
- Mapping identity-provider claims to memberships, and API keys owned by organizations.
- Row-level security in Postgres (D1 has none).

## Constraints

- **The authentication library is the only store of tenants and memberships.** No membership table
  of our own.
- **No environment variable.** Organization settings are values in code.
- **Organizations are not deleted.** Owned rows reference them with `on delete restrict`; nothing
  is ever hard-deleted.
- **One membership read per request.** It is an indexed lookup; caching it is a later choice.

## As shipped

As shipped, users cannot create organizations and every user joins the default organization (id
and slug `default`), which a seed creates. A project started from the template makes its own
choices in `backend/src/auth/deployment.ts`.
