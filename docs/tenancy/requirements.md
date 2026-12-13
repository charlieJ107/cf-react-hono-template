# Requirements — `tenancy` module

> Durable module intent; inherits the root [requirements](../requirements.md) and
> [design](../design.md) §5 and §11.
> Binding contracts: `openspec/specs/tenancy/owner` and `tenancy/membership`.

## Scope

The tenancy module says who owns data. An owner is a tenant together with a user. A tenant is
either the user's **personal space**, which every user has and which is not an organization, or
an **organization** of the authentication library, which users create and share. The module
resolves every signed-in request to one owner, decides which organization a user without a
membership joins, and states the isolation every module that stores owned data must give.

It is a core-layer folder (`backend/src/tenancy/`) beside `auth/`, not a capability module: every
module that stores owned data imports its `Owner` type, and it imports no module.

## What it must do

- **Give every user a personal space.** A consumer never needs an organization: a signed-in user
  with no membership acts in a tenant of their own, which nobody else can enter and which has no
  row, slug or membership that could be taken, left or lost.
- **Let users share work in organizations.** A user can create an organization, becomes its
  owner and can add others; the same user's data in the personal space and in each organization
  stays apart.
- **Partition owned data by tenant and user.** The same user in two tenants is two owners. What a
  user creates while acting in one tenant is absent in another: not listed, not returned, not
  changed, not accepted as a reference.
- **Let the database refuse a cross-tenant reference by itself.** Every owned table carries the
  tenant in its keys, so a row that names another owner's row is rejected even if a query forgot
  its filter, and a personal tenant can only appear on its own user's rows.
- **Resolve each request to one owner.** The session's active organization when the user is still
  a member of it, otherwise the user's personal space. A removed member loses the organization
  with the next request, not when the session cookie expires.
- **Admit a user without a membership by a replaceable strategy.** A deployment chooses one value:
  admit nobody (the user stays in the personal space) or join the default organization. A
  deployment can write its own.
- **Keep the deployment's choices in one place.** Whether personal spaces exist, whether users may
  create organizations, which admission strategy runs and which endpoints are off are values in
  one small file, apart from the generic auth options.
- **Keep work outside a request on the owner that started it.** Work that continues after the
  request that caused it (a background job, a scheduled task) takes the owner from its row,
  never from a session.
- **Give the same isolation on both databases.** Postgres and Cloudflare D1 carry the same
  tenant columns, keys and checks, and the membership store is one implementation for both.

## Out of scope

- Pages for tenants: an organization switcher, creation, member administration, invitations.
- Moving data between a personal space and an organization.
- Tenant-level configuration: settings scopes above the user.
- Seats, plans, budgets and payment.
- Mapping identity-provider claims to memberships, and API keys owned by organizations.
- Row-level security in Postgres (D1 has none).

## Constraints

- **The authentication library is the only store of organizations and memberships.** No
  membership table of our own, and no table of tenants: a personal space has no row.
- **No environment variable.** Tenancy settings are values in code.
- **Organizations are not deleted.** Nothing is ever hard-deleted.
- **At most one membership read per request,** and none for a request in the personal space. It
  is an indexed lookup; caching it is a later choice.

## As shipped

As shipped, the template is a consumer application that also supports organizations: personal
spaces are on, users may create organizations, nobody is admitted to an organization
automatically, and no organization endpoint is switched off. A project started from the template
makes its own choices in `backend/src/auth/deployment.ts`.
