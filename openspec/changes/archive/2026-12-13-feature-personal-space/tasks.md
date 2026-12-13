# Tasks

## 1. Tenancy core

- [x] 1.1 `tenancy/owner.ts`: `PERSONAL_TENANT_PREFIX`, `personalTenantId`, `isPersonalTenant`; doc-comments per tenancy/owner. Verify: unit test of both helpers.
- [x] 1.2 `tenancy/store.ts`: remove `MemberListing`, `MemberEntry`, `createOrganization`. Verify: build.
- [x] 1.3 `tenancy/admission.ts`: remove `personalTenant`; comments per tenancy/membership. Verify: options tests.
- [x] 1.4 `auth/deployment.ts`: `personalSpaces: true`, `allowUserToCreateOrganization: true`, `noAdmission`, empty `disabledPaths`. Verify: organization settings tests.
- [x] 1.5 `auth/options.ts`: session hook starts in the personal space when personal spaces are on. Verify: session hook tests in both modes.
- [x] 1.6 `http/require-auth.ts` and `app.ts`: resolution order with the personal-space fallback. Verify: `require-auth.test.ts` covers every scenario of "A request resolves to one owner".

## 2. Schema

- [x] 2.1 Postgres settings migration and D1 `0003_settings.sql`: drop the organization foreign key, add the personal-tenant CHECK. Verify: SQLite test rejects another user's personal tenant and accepts one's own.
- [x] 2.2 `test/tenancy-postgres.ts` and `test/settings-postgres.ts`: check the CHECK instead of the foreign key; drop the `personalTenant` part. Verify: type-check (on-demand scripts).

## 3. Tests and helpers

- [x] 3.1 `test/tenancy.ts`, `test/app-deps.ts`, `store.sqlite.test.ts`: follow the removed ports. Verify: `npm test`.

## 4. Docs

- [x] 4.1 `docs/tenancy/requirements.md` and `design.md` with zh-CN mirrors; AGENTS.md; README; runbook; root requirements/design wherever they state the old choices.
- [x] 4.2 Doc-comments of every touched public function consistent with the specs.

## 5. Closing checks

- [x] 5.1 `npm run lint` (report every error and warning)
- [x] 5.2 `npm run check` and `npm run build:node`
- [x] 5.3 `npm test`
- [x] 5.4 `npx openspec validate --all --strict --no-interactive`
