import { joinDefaultTenant, type TenantAdmission } from "../tenancy/admission.js";
import type { TenancyStore } from "../tenancy/store.js";

/**
 * This deployment's tenancy choices (tenancy/membership "A deployment fixes its organization
 * settings in code"), kept apart from the generic auth options so that a deployment built from
 * the template changes this file and nothing else.
 *
 * As shipped: users cannot create organizations, and every user joins the default organization,
 * which a seed creates.
 */
export const deployment = {
  /**
   * Email and password sign-in and sign-up, for an application without an identity provider. Off as
   * shipped: sign-in is the OIDC provider's. Turning it on needs no schema change; set
   * `emailAndPassword` in frontend/src/features/auth/deployment.ts to the same value.
   */
  emailAndPassword: false as boolean,
  /** better-auth's `allowUserToCreateOrganization`; the plugin's default is `true`. */
  allowUserToCreateOrganization: false,
  /** The admission strategy for a signed-in user who is a member of no organization. */
  admission: (store: TenancyStore): TenantAdmission => joinDefaultTenant(store),
  /**
   * better-auth paths this deployment switches off (answered 404 by the auth handler). Every user is a
   * member of one shared default organization, so the plugin's member and invitation listings would
   * be a directory of every user's name and email, readable by any member; and leaving it would
   * leave the user with no tenant (403 `NO_TENANT` until the next sign-in). `set-active`, `list`,
   * `get-organization` (the organization only) and the invitee's own invitation reads stay.
   */
  disabledPaths: [
    "/organization/list-members",
    "/organization/get-full-organization",
    "/organization/get-active-member-role",
    "/organization/get-active-member",
    "/organization/leave",
    "/organization/list-invitations",
  ],
} as const;
