import { apiKey } from "@better-auth/api-key";
import type { BetterAuthOptions } from "better-auth";
import { admin } from "better-auth/plugins/admin";
import { bearer } from "better-auth/plugins/bearer";
import { genericOAuth } from "better-auth/plugins/generic-oauth";
import { organization } from "better-auth/plugins/organization";
import { sql, type Kysely } from "kysely";
import type { Env } from "../config/env.js";
import { admitAndChooseTenant, type TenantAdmission } from "../tenancy/admission.js";
import { createTenancyStore, type TenancyStore } from "../tenancy/store.js";
import { deployment } from "./deployment.js";
import { authLogger } from "./logger.js";

export const ZHUOLING_SPACE_PROVIDER_ID = "zhuoling.space";

/**
 * Single source of better-auth options, shared by every runtime and by the
 * better-auth CLI (`backend/auth.ts`), so `auth generate` always sees the same
 * plugin set — and therefore the same schema — as production.
 *
 * Pure: reads only the already-validated `env`, constructs no drivers. Callers own the Kysely instance.
 * `tenancy` replaces the organization store, the admission strategy and the personal-space choice
 * (tests); the runtime and the CLI leave it out and get the Kysely store over `db` and this
 * deployment's choices (auth/deployment.ts).
 */
export function createAuthOptions(
  db: Kysely<any>,
  dbType: "postgres" | "sqlite",
  env: Env,
  tenancy: { store?: TenancyStore; admission?: TenantAdmission; personalSpaces?: boolean } = {},
) {
  const oidcClientId = env.ZHUOLING_SPACE_CLIENT_ID;
  const oidcClientSecret = env.ZHUOLING_SPACE_CLIENT_SECRET;
  const adminEmail = env.ADMIN_EMAIL?.toLowerCase();
  // With password sign-up on, anyone can claim an address: ADMIN_EMAIL then promotes only an account
  // whose email is verified (asserted by the OIDC provider, or verified by a flow the project adds).
  const adminNeedsVerifiedEmail = deployment.emailAndPassword;
  const tenancyStore = tenancy.store ?? createTenancyStore(db, dbType);
  const admission = tenancy.admission ?? deployment.admission(tenancyStore);
  const personalSpaces = tenancy.personalSpaces ?? deployment.personalSpaces;

  return {
    baseURL: env.BETTER_AUTH_URL,
    // Legacy single secret; only decrypts pre-envelope payloads once `secrets` is set.
    secret: env.BETTER_AUTH_SECRET,
    secrets: env.BETTER_AUTH_SECRETS,
    // D1 has no interactive transactions (its dialect cannot begin one), so better-auth runs its
    // multi-statement writes without one on SQLite.
    database: { db, type: dbType, ...(dbType === "sqlite" ? { transaction: false } : {}) },
    // Off as shipped: sign-in is the OIDC provider's (auth/deployment.ts).
    emailAndPassword: { enabled: deployment.emailAndPassword },
    // Organization endpoints this deployment switches off (tenancy/membership; auth/deployment.ts).
    disabledPaths: [...deployment.disabledPaths],
    // Better Auth logs as `app.auth` records; inert when logging is unconfigured (e.g. the CLI).
    logger: authLogger,
    session: {
      // Serve getSession from a signed cookie for up to 5 minutes before hitting the session table.
      cookieCache: { enabled: true, maxAge: 5 * 60 },
    },
    // ADMIN_EMAIL: the first admin of a deployment has nobody to promote them. The email is the one the
    // OIDC provider asserts (password sign-up is off), so only that provider's account for it qualifies.
    // The session hook exists whether or not ADMIN_EMAIL is set: it also admits the user to a tenant.
    databaseHooks: {
      user: {
        create: {
          // A new account: the role is in the row before the first session reads it.
          before: (user: { email: string; emailVerified?: boolean }) =>
            Promise.resolve(adminEmail && user.email.toLowerCase() === adminEmail && (!adminNeedsVerifiedEmail || user.emailVerified === true)
              ? { data: { ...user, role: "admin" } } : undefined),
        },
      },
      session: {
        create: {
          // Every new session (tenancy/membership): a user with no membership is admitted by the
          // deployment's strategy first. The session then starts in the personal space (no active
          // organization) while personal spaces are on, otherwise in the user's earliest membership,
          // or in none. requireAuth checks the membership again on every request (tenancy/owner).
          before: async <S extends { userId: string }>(session: S) => {
            // An account that existed before ADMIN_EMAIL was set: promoted when it signs in again. The
            // session cookie caches the user for five minutes, so the role can lag by that much.
            if (adminEmail) {
              await sql`update "user" set role = 'admin' where id = ${session.userId} and lower(email) = ${adminEmail} and role is distinct from 'admin'
                ${adminNeedsVerifiedEmail ? sql`and "emailVerified"` : sql``}`.execute(db);
            }
            const earliest = await admitAndChooseTenant(tenancyStore, admission, session.userId);
            const activeOrganizationId = personalSpaces ? null : earliest;
            return { data: { ...session, activeOrganizationId } };
          },
        },
      },
    },
    plugins: [
      admin(),
      // Organizations are the tenants users share (tenancy/membership); a personal space is no
      // organization. Teams and dynamic access control stay off.
      organization({
        allowUserToCreateOrganization: deployment.allowUserToCreateOrganization,
        // Owned rows are never deleted and their foreign keys to organization restrict.
        disableOrganizationDeletion: true,
        // The plugin reads `membershipLimit || 100`, so 0 or Infinity would not lift its limit of 100.
        membershipLimit: () => Number.MAX_SAFE_INTEGER,
      }),
      apiKey(),
      bearer(),
      // genericOAuth adds no tables, so leaving it out when unconfigured does not change the schema.
      ...(oidcClientId && oidcClientSecret
        ? [
            genericOAuth({
              config: [
                {
                  providerId: ZHUOLING_SPACE_PROVIDER_ID,
                  discoveryUrl: "https://auth.zhuoling.space/.well-known/openid-configuration",
                  // Issuer and JWKS come from discovery; refuse to register the provider without them.
                  requireIdTokenVerification: true,
                  clientId: oidcClientId,
                  clientSecret: oidcClientSecret,
                  // The client is registered at auth.zhuoling.space with HTTP Basic token-endpoint auth.
                  tokenEndpointAuth: { method: "client_secret_basic" },
                  pkce: true,
                  scopes: ["openid", "profile", "email", "offline_access"],
                },
              ],
            }),
          ]
        : []),
    ],
  } satisfies BetterAuthOptions;
}
