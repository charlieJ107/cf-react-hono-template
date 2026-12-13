# Notes

**Outcome:** completed — personal spaces are tenants that are not organizations; users may create organizations; `personalTenant` and its slug lockouts are gone. Postgres acceptance scripts updated and type-checked, not run (no database configured in this checkout).

## 2026-12-13 — Why personal spaces instead of fixing personalTenant

The user asked whether `personalTenant`'s "a taken slug throws" was intended. The refusal to
join an organization one did not create is intended (it stops a user from taking over another's
organization), but finding the personal organization by its slug is a design flaw: the slug is
chosen and changed by users and records no owner, so the strategy cannot tell its own
organization from another's. With users allowed to create organizations and `leave` switched
back on, three reachable cases lock a user out on every sign-in. The user then questioned why a
consumer needs an organization at all; the requirement is only a non-null tenant key. Decided
with the user: a personal space is a tenant that is not an organization; organizations stay as
teams; `personalTenant` is removed.

## 2026-12-13 — Reconciliations during apply

- OpenSpec refuses a MODIFIED requirement that drops a scenario, so the old scenario names of
  tenancy/owner and tenancy/membership are kept with new content; two requirements were renamed.
- `settings/store` pinned the organization foreign key in its table shapes; it gets its own delta.
- `substr(tenant_id, 1, 9)` is case-sensitive on both databases, so `PERSONAL:x` is an
  (unchecked) organization-style id, not a personal one. Intended: the prefix is exact.
- The template's `docs/changelog.md` and `docs/decisions.md` stay empty on purpose (a project
  starts them with its first entry, as both files and AGENTS.md say), so this episode records its
  decisions here and in docs/tenancy/design.md instead of appending to them.
- `backend/test/postgres-tenancy.ts` (minimal user/organization tables) is removed: the settings
  migration no longer references any other table.
