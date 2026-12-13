# Requirements — `settings` module

> Durable module intent; inherits the root [requirements](../requirements.md) ("Settings") and
> [design](../design.md) §4, §11 and §12.
> Binding contracts: `openspec/specs/settings/store`, `settings/http-api` and `settings/console`.

## Scope

The settings module holds the choices a user makes about how the app behaves for them. A
feature declares its settings; this module stores what the user changed, resolves every value,
and serves the routes and the page through which the user sees and changes them.

It is a capability module (root design §12.1). It knows no feature and names no setting of its
own. The template registers no namespace: the mechanism is there for the first feature a project
adds. The examples in these documents use a namespace `notifications` with the members `email`
and `digestDay`.

## What it must do

- **Let a feature declare its settings with defaults in code.** A feature declares one
  namespace of typed members, each with a default. Adding or removing a setting, or changing a
  default, needs no migration and no route.
- **Keep a user's choices per tenant.** A user who is a member of several tenants has separate
  choices in each; a change in one tenant does not appear in another.
- **Store only what the user changed.** A user who never changed a setting has the default,
  including a default that changes in a later version. A value the user chose is kept even when
  it equals the default, so a later change of the default does not override their choice.
- **Never fail a read because of what is stored.** A stored value that no longer fits its
  setting's type reads as the default; a stored key no definition knows is ignored and kept,
  so rolling a deployment back does not lose what a newer version stored.
- **Change any subset at once.** One request changes or resets any members of any namespaces.
  The whole request is validated before anything is stored. Two changes of different members
  made at the same time both take effect, on both databases. On Postgres the request applies all
  or nothing; on Cloudflare D1, which has no transactions, a request that names several
  namespaces can be left partly applied by a storage failure (design §4).
- **Reset to the default.** A user can drop their choice of a setting, which then follows the
  default again.
- **Show every setting in one place.** A Settings page lists one section per feature that has
  one. A control saves when it changes. Every place in the app that shows a setting shows the
  same value.
- **Leave room for scopes above the user.** One settings mechanism is meant to serve platform, tenant
  and user scopes. Only `user` exists now; storage names the scope, so another scope
  is an addition, not a migration of every row.

## Out of scope

- The platform and tenant scopes and an admin page for them.
- Limits an administrator sets for a user. They are not the user's choices; they stay with the
  module that enforces them.
- Device preferences such as the theme, which stay in the browser.
- A page generated from schemas. Each feature writes its own section.

## Constraints

- **Stateless processes.** Values are read from the database on each request; nothing is cached
  in a process or an isolate.
- **One writer.** The `settings` table is written only through this module (root design §12.1).
- **Soft delete.** Rows are soft-deleted; no operation of this module deletes one.
- **A feature is removed as a unit.** A feature's settings go with its definition file, its page
  section and one registration line on the backend and the frontend.
